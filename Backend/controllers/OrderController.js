import User from "../models/UserModel.js";
import Product from "../models/ProductModel.js";
import Order from "../models/OrderModel.js";
import Cart from "../models/CartModel.js";
import Coupon from "../models/CouponModel.js";
import Seller from "../models/SellerModel.js";
import mongoose from "mongoose";
import crypto from "crypto";
import QRCode from "qrcode";
import { updateInterest } from "../utils/updateInterest.js";
import Stripe from 'stripe';
import { generateInvoice } from "../utils/invoiceGenerator.js";
import { io } from "../index.js";
import { sendEmailApi } from "../config/emailApi.js";
import { calculateCommission } from "../utils/commission.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const getEffectiveProductPrice = (product, matchedVariant = null) => {
  const now = new Date();
  const hasActiveDeal =
    product.activeDeal &&
    product.activeDeal.dealDiscount != null &&
    product.activeDeal.expiresAt &&
    new Date(product.activeDeal.expiresAt) > now;

  if (hasActiveDeal) {
    return product.activeDeal.dealDiscount;
  }

  if (matchedVariant?.price != null && matchedVariant.price > 0) {
    return matchedVariant.price;
  }

  return product.discountPrice ?? product.price;
};

const findMatchingVariant = (product, variant) => {
  if (!variant || (!variant.color && !variant.size) || !Array.isArray(product.variants)) {
    return null;
  }
  const itemColor = (variant.color || "").toLowerCase().trim();
  const itemSize = (variant.size || "").toLowerCase().trim();

  return product.variants.find((v) => {
    const variantColor = (v.color || "").toLowerCase().trim();
    if (itemColor && variantColor !== itemColor) return false;
    if (!itemSize && (!v.sizes || v.sizes.length === 0)) return true;
    if (!itemSize) return true;
    return (v.sizes || []).some((s) => s.toLowerCase().trim() === itemSize);
  });
};



// ================= PLACE ORDER =================
export const placeOrder = async (req, res) => {

  const session = await mongoose.startSession();
  session.startTransaction();

  try {

    const { shippingAddress, paymentMethod, couponCode } = req.body;

    if (!shippingAddress || !paymentMethod) {
      await session.abortTransaction();
      return res.status(400).json({
        success: false,
        message: "Missing fields"
      });
    }


    // Get cart
    const cart = await Cart.findOne({
      user: req.user._id
    }).populate("items.product").session(session);


    if (!cart || !cart.items.length) {
      await session.abortTransaction();
      return res.status(400).json({
        success: false,
        message: "Cart is empty"
      });
    }


    // Tracking ID
    const trackingId = crypto.randomBytes(6).toString("hex");


    let orderItems = [];
    let itemsPrice = 0;



    // ================= PROCESS CART =================
    for (const item of cart.items) {

      const product = item.product;

      if (!product || !product.isActive) {
        throw new Error("Invalid or unavailable product in cart");
      }

      const matchedVariant = findMatchingVariant(product, item.variant);

      // Stock check (variant stock if variant matched, else main product stock)
      const availableStock = matchedVariant ? matchedVariant.stock : product.stock;
      if (item.quantity > availableStock) {
        throw new Error(`${product.name} out of stock`);
      }

      const price = getEffectiveProductPrice(product, matchedVariant);

      // Commission
      const commission =
        (price * item.quantity) *
        ((product.commissionPercent || 10) / 100);

      const sellerEarning =
        (price * item.quantity) - commission;

      let finalImage = product.mainImages?.[0]?.url;
      if (matchedVariant?.images?.length > 0) {
        finalImage = matchedVariant.images[0].url;
      }

      orderItems.push({
        product: product._id,
        seller: product.seller,
        name: product.name,
        image: finalImage,
        variant: item.variant,
        quantity: item.quantity,
        price,
        commission,
        sellerEarning
      });

      // UPDATE STOCK (ATOMICALLY WITH >= GUARD TO PREVENT OVERSELLING)
      if (matchedVariant) {
        const stockRes = await Product.updateOne(
          {
            _id: product._id,
            variants: {
              $elemMatch: {
                _id: matchedVariant._id,
                stock: { $gte: item.quantity }
              }
            }
          },
          {
            $inc: {
              sold: item.quantity,
              "variants.$.stock": -item.quantity,
              "variants.$.sold": item.quantity
            }
          }
        ).session(session);

        if (stockRes.modifiedCount === 0) {
          throw new Error(`${product.name} (${item.variant?.color || ""} ${item.variant?.size || ""}) out of stock`);
        }
      } else {
        const stockRes = await Product.updateOne(
          { _id: product._id, stock: { $gte: item.quantity } },
          {
            $inc: {
              stock: -item.quantity,
              sold: item.quantity
            }
          }
        ).session(session);

        if (stockRes.modifiedCount === 0) {
          throw new Error(`${product.name} out of stock`);
        }
      }

      itemsPrice += price * item.quantity;
    }



    // ================= PRICE =================
    const taxPrice = itemsPrice * 0.05;

    const shippingPrice =
      itemsPrice > 1000 ? 0 : 50;


    let totalPrice = itemsPrice + taxPrice + shippingPrice;
    
    // ================= COUPON =================
    let couponDiscount = 0;
    let appliedCoupon = null;

    if (couponCode) {
      const normalizedCode = couponCode.toUpperCase().trim();
      const coupon = await Coupon.findOneAndUpdate(
        {
          code: normalizedCode,
          isActive: true,
          isDeleted: { $ne: true },
          expiry: { $gte: new Date() },
          minAmount: { $lte: totalPrice },
          usedBy: { $ne: req.user._id },
          $or: [
            { usageLimit: 0 },
            { $expr: { $lt: ["$usedCount", "$usageLimit"] } }
          ]
        },
        {
          $inc: { usedCount: 1 },
          $addToSet: { usedBy: req.user._id }
        },
        { new: false, session }
      );

      if (!coupon) {
        throw new Error("Invalid, expired, or ineligible coupon code");
      }

      if (coupon.type === "flat") {
        couponDiscount = coupon.value;
      } else {
        couponDiscount = (totalPrice * coupon.value) / 100;
        if (coupon.maxDiscount) {
          couponDiscount = Math.min(couponDiscount, coupon.maxDiscount);
        }
      }

      couponDiscount = Math.min(couponDiscount, totalPrice);
      totalPrice -= couponDiscount;

      appliedCoupon = {
        code: coupon.code,
        discount: couponDiscount
      };
    }

    // ================= CREATE ORDER =================
    const order = await Order.create([{
      user: req.user._id,
      trackingId,
      items: orderItems,
      shippingAddress,
      coupon: appliedCoupon,
      paymentInfo: {
        method: paymentMethod,
        status: "pending"
      },
      itemsPrice,
      taxPrice,
      shippingPrice,
      totalPrice,
      orderStatus: "Processing"
    }], { session });

    // Clear cart
    await Cart.deleteOne({
      user: req.user._id
    }).session(session);

    // STRIPE INTEGRATION (Create checkout session BEFORE committing DB transaction)
    let stripeSession = null;
    if (paymentMethod === "stripe") {
      const frontendBase = process.env.FRONTEND_URL || "http://localhost:5173";
      stripeSession = await stripe.checkout.sessions.create({
        line_items: [
          {
            price_data: {
              currency: "inr",
              product_data: {
                name: "E-commerce Order Payment",
                description: `Order #${order[0]._id} - ${orderItems.length} items`,
              },
              unit_amount: Math.round(totalPrice * 100),
            },
            quantity: 1,
          },
        ],
        mode: "payment",
        success_url: `${frontendBase}/verify?success=true&orderId=${order[0]._id}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendBase}/verify?success=false&orderId=${order[0]._id}`,
        metadata: {
          orderId: order[0]._id.toString(),
          userId: req.user._id.toString(),
        }
      });
    }

    await session.commitTransaction();

    // ================= UPDATE INTEREST =================
    orderItems.forEach(item => {
      updateInterest(req.user._id, item.product, "order")
        .catch(() => { });
    });

    if (stripeSession) {
      return res.status(201).json({
        success: true,
        message: "Order placed, redirecting to payment",
        order: order[0],
        session_url: stripeSession.url
      });
    }

    res.status(201).json({
      success: true,
      message: "Order placed successfully",
      order: order[0]
    });

  } catch (err) {

    if (session.inTransaction()) {
      await session.abortTransaction();
    }

    console.error("ORDER ERROR:", err);

    res.status(400).json({
      success: false,
      message: err.message || "Order placement failed"
    });

  } finally {

    session.endSession();
  }
};





// ================= MY ORDERS =================
export const myOrders = async (req, res) => {

  try {

    const orders = await Order
      .find({ user: req.user._id })
      .populate({
        path: "items.product",
        select: "name mainImages category"
      })
      .sort({ createdAt: -1 });


    res.json({
      success: true,
      orders
    });


  } catch (err) {

    res.status(500).json({
      success: false,
      message: "Failed to load orders"
    });
  }
};





// ================= SINGLE ORDER =================
export const getOrder = async (req, res) => {

  try {

    const order = await Order
      .findById(req.params.id)
      .populate("user", "name email");


    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }


    // Security
    if (
      order.user?._id?.toString() !== req.user._id.toString() &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized"
      });
    }


    res.json({
      success: true,
      order
    });


  } catch (err) {

    res.status(500).json({
      success: false
    });
  }
};





// ================= GENERATE QR =================
export const generateQRCode = async (req, res) => {

  try {

    const order = await Order.findById(req.params.id);


    if (!order) {
      return res.status(404).json({
        success: false
      });
    }


    const url =
      `${process.env.FRONTEND_URL || "http://localhost:5173"}/track-order?id=${order.trackingId}`;


    const qr = await QRCode.toDataURL(url);


    order.tracking.qrCode = qr;

    await order.save();


    res.json({
      success: true,
      qr
    });


  } catch (err) {

    res.status(500).json({
      success: false
    });
  }
};





// ================= UPDATE LOCATION =================
export const updateLocation = async (req, res) => {

  try {

    const { lat, lng, status } = req.body;


    const order = await Order.findById(req.params.id);


    if (!order) {
      return res.status(404).json({
        success: false
      });
    }


    // Only admin / delivery
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Unauthorized"
      });
    }


    order.tracking.currentLocation = {
      lat,
      lng,
      updatedAt: new Date()
    };


    if (status) {
      order.tracking.deliveryStatus = status;
    }


    await order.save();


    res.json({
      success: true,
      message: "Location updated"
    });


  } catch (err) {

    res.status(500).json({
      success: false
    });
  }
};





// ================= TRACK BY EMAIL =================
export const trackByIdAndEmail = async (req, res) => {

  try {

    const { trackingId, email } = req.body;


    const order = await Order
      .findOne({ trackingId })
      .populate("user", "email");


    if (!order) {
      return res.status(404).json({
        success: false
      });
    }


    if (!order.user?.email || order.user.email.toLowerCase() !== String(email || "").toLowerCase().trim()) {
      return res.status(403).json({
        success: false
      });
    }


    res.json({
      success: true,
      tracking: order.tracking,
      status: order.orderStatus
    });


  } catch (err) {

    res.status(500).json({
      success: false
    });
  }
};





// ================= REQUEST RETURN =================
// ================= GET SELLER ORDERS =================
export const getSellerOrders = async (req, res) => {
  try {
    const seller = await Seller.findOne({ user: req.user._id });
    if (!seller) {
      return res.status(403).json({ success: false, message: "Not a seller" });
    }

    const orders = await Order.find({
      "items.seller": seller._id
    })
    .populate("user", "name email")
    .sort({ createdAt: -1 });

    res.json({
      success: true,
      orders
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to fetch orders" });
  }
};


// ================= UPDATE ORDER STATUS =================
const VALID_ORDER_STATUSES = ["Processing", "Packed", "Shipped", "Out for Delivery", "Delivered", "Cancelled"];

export const updateOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!VALID_ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid order status" });
    }

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (["Cancelled", "Delivered"].includes(order.orderStatus)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change status of a ${order.orderStatus} order`
      });
    }

    // Authorize Admin or Seller owning an item in the order
    if (req.user.role !== 'admin') {
      const seller = await Seller.findOne({ user: req.user._id });
      if (!seller) {
        return res.status(403).json({ success: false, message: "Unauthorized" });
      }

      const isSellerOrder = order.items.some(
        item => item.seller?.toString() === seller._id.toString()
      );

      if (!isSellerOrder) {
        return res.status(403).json({ success: false, message: "Unauthorized" });
      }
    }

    // If status is being changed to Cancelled, restore stock (for both Admin and Seller)
    if (status === "Cancelled" && order.orderStatus !== "Cancelled") {
      for (const item of order.items) {
        const product = await Product.findById(item.product);
        if (!product) continue;

        const matchedVariant = findMatchingVariant(product, item.variant);

        if (matchedVariant) {
          await Product.updateOne(
            { _id: product._id, "variants._id": matchedVariant._id },
            {
              $inc: {
                sold: -item.quantity,
                "variants.$.stock": item.quantity,
                "variants.$.sold": -item.quantity
              }
            }
          );
        } else {
          await Product.updateOne(
            { _id: product._id },
            {
              $inc: {
                stock: item.quantity,
                sold: -item.quantity
              }
            }
          );
        }
      }
      order.cancelledAt = new Date();
    }

    order.orderStatus = status;
    await order.save();

    // Emit real-time update to the user
    io.to(order.user.toString()).emit("orderStatusUpdated", {
      orderId: order._id,
      status: order.orderStatus,
      message: `Your order status has been updated to ${order.orderStatus}`
    });

    res.json({
      success: true,
      message: "Order status updated",
      order
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to update status" });
  }
};


    export const requestReturn = async (req, res) => {
  try {
    const { items } = req.body; // Array of { itemId, reason, images, description }
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Unauthorized" });
    }

    if (order.orderStatus !== "Delivered") {
        return res.status(400).json({ success: false, message: "Order must be delivered first" });
    }

    // Update specific items
    let updatedCount = 0;
    
    // items from body might be array or single object if not handled safely, ensuring array
    const returnItems = Array.isArray(items) ? items : [items];

    for (const returnItem of returnItems) {
        const orderItem = order.items.id(returnItem.itemId);
        if (orderItem) {
            orderItem.returnStatus = "requested";
            orderItem.returnReason = returnItem.reason;
            orderItem.returnImages = returnItem.images || [];
            orderItem.returnDescription = returnItem.description;
            updatedCount++;
        }
    }

    if (updatedCount === 0) {
        return res.status(400).json({ success: false, message: "No valid items found to return" });
    }

    // Also update global status for legacy support/easier filtering
    order.returnRequest = {
      status: "requested",
      reason: "Partial/Full Return Requested"
    };

    await order.save();

    res.json({
      success: true,
      message: "Return requested successfully"
    });

  } catch (err) {
    res.status(500).json({ success: false, message: "Server Error" });
  }
};


// ================= UPDATE RETURN STATUS =================
const VALID_RETURN_STATUSES = ["none", "requested", "approved", "rejected", "picked", "returned", "refunded"];

export const updateReturnStatus = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { itemId, status } = req.body;
        if (!VALID_RETURN_STATUSES.includes(status)) {
            await session.abortTransaction();
            return res.status(400).json({ success: false, message: "Invalid return status" });
        }

        const order = await Order.findById(req.params.id).session(session);
        if (!order) {
            await session.abortTransaction();
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        const item = order.items.id(itemId);
        if (!item) {
            await session.abortTransaction();
            return res.status(404).json({ success: false, message: "Item not found" });
        }

        if (req.user.role !== "admin") {
            const seller = await Seller.findOne({ user: req.user._id }).session(session);
            if (!seller || item.seller?.toString() !== seller._id.toString()) {
                await session.abortTransaction();
                return res.status(403).json({ success: false, message: "Unauthorized" });
            }
        }

        const oldStatus = item.returnStatus;
        if (oldStatus === "refunded") {
            await session.abortTransaction();
            return res.status(400).json({ success: false, message: "Item already refunded" });
        }

        item.returnStatus = status;

        // IF REFUNDED => CREDIT WALLET & RESTORE STOCK ATOMICALLY
        if (status === "refunded") {
            const refundAmount = item.price * item.quantity;

            const user = await User.findById(order.user).session(session);
            if (user) {
                user.wallet.balance = (user.wallet.balance || 0) + refundAmount;
                user.wallet.transactions.push({
                    amount: refundAmount,
                    type: "credit",
                    description: `Refund for Order #${order._id.toString().slice(-6)}`,
                    date: new Date()
                });
                await user.save({ session });
            }

            const product = await Product.findById(item.product).session(session);
            if (product) {
                const matchedVariant = findMatchingVariant(product, item.variant);
                if (matchedVariant) {
                    await Product.updateOne(
                        { _id: product._id, "variants._id": matchedVariant._id },
                        {
                            $inc: {
                                sold: -item.quantity,
                                "variants.$.stock": item.quantity,
                                "variants.$.sold": -item.quantity
                            }
                        }
                    ).session(session);
                } else {
                    await Product.updateOne(
                        { _id: product._id },
                        {
                            $inc: {
                                stock: item.quantity,
                                sold: -item.quantity
                            }
                        }
                    ).session(session);
                }
            }
        }

        await order.save({ session });
        await session.commitTransaction();

        res.json({ success: true, message: `Return status updated to ${status}` });

    } catch (error) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        console.error(error);
        res.status(500).json({ success: false, message: "Server Error" });
    } finally {
        session.endSession();
    }
};




// ================= GET INVOICE =================
export const getInvoice = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate({
        path: 'items.seller',
        select: 'shopName address phone user'
      });
    
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    // Ownership check: buyer, admin, or seller with an item in this order
    const isBuyer = order.user?.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    let isOrderSeller = false;
    if (!isBuyer && !isAdmin && req.user.role === "seller") {
      const seller = await Seller.findOne({ user: req.user._id }).select("_id");
      if (seller) {
        isOrderSeller = order.items.some(i => i.seller?._id?.toString() === seller._id.toString());
      }
    }

    if (!isBuyer && !isAdmin && !isOrderSeller) {
      return res.status(403).json({ success: false, message: "Unauthorized" });
    }

    // Get seller info from the first item (most orders are single-seller)
    let sellerInfo = null;
    if (order.items?.length > 0 && order.items[0].seller) {
      sellerInfo = order.items[0].seller;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=invoice-${order._id}.pdf`);

    await generateInvoice(order, res, sellerInfo);

  } catch (error) {
    console.error("INVOICE ERROR:", error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: "Could not generate invoice" });
    }
  }
};


// ================= UPDATE LOCATION (QR SCAN - TRACKING ID) =================
export const updateLocationByTracking = async (req, res) => {
  try {
    const { trackingId, lat, lng } = req.body;
    
    const order = await Order.findOne({ trackingId });
    if (!order) return res.status(404).json({ success: false, message: "Tracking ID not found" });

    order.tracking.currentLocation = {
      lat,
      lng,
      updatedAt: new Date()
    };
    
    // Auto update removed as per user request
    // Status must be manually updated by seller/delivery partner

    await order.save();

    // Emit real-time location update to all clients watching this tracking ID
    io.emit("locationUpdated", {
      trackingId,
      location: {
        lat,
        lng,
        updatedAt: new Date()
      }
    });

    res.json({ success: true, message: "Location updated" });

  } catch (error) {
    res.status(500).json({ success: false, message: "Update failed" });
  }
};



// ================= DELIVERY OTP CHECK =================

export const sendDeliveryOTP = async (req, res) => {
  try {
    const { id } = req.params;
    const order = await Order.findById(id).populate('user', 'email name');
    
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    if (req.user.role !== "admin") {
      const seller = await Seller.findOne({ user: req.user._id }).select("_id");
      const ownsItem = seller && order.items.some(i => i.seller?.toString() === seller._id.toString());
      if (!ownsItem) {
        return res.status(403).json({ success: false, message: "Unauthorized" });
      }
    }

    // Generate 4 digit OTP
    const otp = Math.floor(1000 + Math.random() * 9000).toString();
    order.deliveryOTP = otp;
    await order.save();

    // Send Email
    const html = `
      <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #eee; max-width: 500px;">
        <h2 style="color: #6d28d9;">Delivery Verification</h2>
        <p>Hello ${order.user?.name || "Customer"},</p>
        <p>Your order is out for delivery. Please share this OTP with the delivery partner only when you receive your package.</p>
        <h1 style="background: #f3f4f6; padding: 10px; text-align: center; letter-spacing: 5px; color: #333;">${otp}</h1>
        <p style="font-size: 12px; color: #888;">If you didn't request this, please ignore.</p>
      </div>
    `;

    // Attempt to send email
    const emailRes = await sendEmailApi({
      email: order.user?.email,
      subject: "Your Delivery OTP 📦",
      html: html
    });

    if (emailRes.success) {
        res.json({ success: true, message: "OTP sent to registered email!" });
    } else {
        const responsePayload = { success: true, message: "OTP generated (email delivery unavailable)" };
        if (process.env.NODE_ENV !== "production") {
          responsePayload.dev_otp = otp;
        }
        res.json(responsePayload);
    }

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to send OTP" });
  }
};



// ================= VERIFY DELIVERY =================
export const verifyDelivery = async (req, res) => {
  try {
    const { otp } = req.body;
    const order = await Order.findById(req.params.id);
    
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    if (req.user.role !== "admin") {
      const seller = await Seller.findOne({ user: req.user._id }).select("_id");
      const ownsItem = seller && order.items.some(i => i.seller?.toString() === seller._id.toString());
      if (!ownsItem) {
        return res.status(403).json({ success: false, message: "Unauthorized" });
      }
    }

    const receivedOTP = otp ? otp.toString().trim() : '';
    const storedOTP = order.deliveryOTP ? order.deliveryOTP.toString().trim() : '';

    if (!storedOTP || receivedOTP !== storedOTP) {
      return res.status(400).json({ 
          success: false, 
          message: "Invalid OTP" 
      });
    }

    const wasPaid = order.isPaid;

    order.orderStatus = 'Delivered';
    order.tracking.deliveryStatus = 'Delivered';
    order.deliveredAt = new Date();
    order.isPaid = true;
    if (!order.paidAt) order.paidAt = new Date();
    
    if (order.paymentInfo.method === 'cod') {
        order.paymentInfo.status = 'succeeded';
        order.paymentInfo.transactionId = 'COD-' + Date.now();
    }
    
    // Clear OTP
    order.deliveryOTP = null; 

    // Credit seller commission for COD / newly paid orders
    if (!wasPaid) {
      const commData = await calculateCommission(order);
      order.adminCommission = commData.admin;
      order.sellerEarning = commData.seller;
    }

    await order.save();
    
    // Emit real-time update to the user
    io.to(order.user.toString()).emit("orderStatusUpdated", {
        orderId: order._id,
        status: 'Delivered',
        message: 'Your order has been delivered successfully! 🎉'
    });

    res.json({ success: true, message: "Order Delivered Successfully!" });

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Verification failed" });
  }
};


// ================= GET PUBLIC TRACKING INFO =================
export const getPublicTrackingInfo = async (req, res) => {
  try {
    const { trackingId } = req.params;
    const order = await Order.findOne({ trackingId }).select('tracking trackingId orderStatus createdAt deliveredAt items');
    
    if (!order) return res.status(404).json({ success: false, message: "Invalid Tracking ID" });

    res.json({
      success: true,
      order: {
        trackingId: order.trackingId,
        status: order.orderStatus,
        location: order.tracking.currentLocation,
        history: {
            processing: order.createdAt,
            delivered: order.deliveredAt
        }
      }
    });

  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error" });
  }
};


// ================= GET ALL ORDERS (ADMIN) =================
export const getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find({})
      .populate('user', 'name email')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      orders
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to fetch orders" });
  }
};
