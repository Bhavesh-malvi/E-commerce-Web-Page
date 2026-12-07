import Cart from "../models/CartModel.js";
import Product from "../models/ProductModel.js";
import { updateInterest } from "../utils/updateInterest.js";



// ================= ADD TO CART =================
export const addToCart = async (req, res) => {
  try {

    const { productId, variant } = req.body;
    const quantity = Number(req.body.quantity ?? 1);

    // Validate
    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid product or quantity"
      });
    }

    // Get product
    const product = await Product.findById(productId);

    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not available"
      });
    }

    // Stock & effective price check (respecting activeDeal & variant price)
    const now = new Date();
    const hasActiveDeal =
      product.activeDeal &&
      product.activeDeal.dealDiscount != null &&
      product.activeDeal.expiresAt &&
      new Date(product.activeDeal.expiresAt) > now;

    let targetStock = product.stock;
    let variantPrice = hasActiveDeal
      ? product.activeDeal.dealDiscount
      : (product.discountPrice ?? product.price);

    if (variant && (variant.color || variant.size)) {
       const v = product.variants.find(v => {
          const colorMatch = !variant.color || v.color === variant.color;
          const sizeMatch = !variant.size || v.sizes?.includes(variant.size);
          return colorMatch && sizeMatch;
       });
       
       if (v) {
          targetStock = v.stock;
          if (!hasActiveDeal && v.price != null && v.price > 0) {
            variantPrice = v.price;
          }
       }
    }

    if (quantity > targetStock) {
      return res.status(400).json({
        success: false,
        message: "Not enough stock"
      });
    }

    // Get cart
    let cart = await Cart.findOne({ user: req.user._id });

    if (!cart) {
      cart = await Cart.create({
        user: req.user._id,
        items: [],
        totalItems: 0,
        totalPrice: 0
      });
    }

    // Track interest (non-blocking)
    updateInterest(req.user._id, productId, "cart")
      .catch(() => {});


    // Check item exists with same variant
    const index = cart.items.findIndex(
      i => i.product.toString() === productId && 
           (i.variant?.color || "") === (variant?.color || "") && 
           (i.variant?.size || "") === (variant?.size || "")
    );


    if (index > -1) {

      // Update quantity
      const newQty =
        Number(cart.items[index].quantity) + quantity;

      if (newQty > targetStock) {
        return res.status(400).json({
          success: false,
          message: "Stock limit exceeded"
        });
      }

      cart.items[index].quantity = newQty;
      cart.items[index].finalPrice = variantPrice;

    } else {

      // Add new item
      cart.items.push({
        product: productId,
        variant: variant ? { color: variant.color, size: variant.size } : undefined,
        quantity,
        unitPrice: product.price,
        finalPrice: variantPrice
      });

    }


    // Save (pre-save hook will recalculate totals)
    await cart.save();
    await cart.populate(
      "items.product",
      "name price discountPrice activeDeal mainImages stock variants"
    );


    res.json({
      success: true,
      message: "Added to cart",
      cart
    });

  } catch (error) {

    console.error("ADD CART ERROR:", error);

    res.status(500).json({
      success: false,
      message: "Add to cart failed"
    });
  }
};




// ================= GET CART =================
export const getCart = async (req, res) => {
  try {

    const cart = await Cart.findOne({
      user: req.user._id
    }).populate(
      "items.product",
      "name price discountPrice activeDeal mainImages stock variants"
    );


    if (!cart) {
      return res.json({
        success: true,
        cart: null
      });
    }


    res.json({
      success: true,
      cart
    });

  } catch (error) {

    console.error("GET CART ERROR:", error);

    res.status(500).json({
      success: false,
      message: "Fetch cart failed"
    });
  }
};




// ================= UPDATE QUANTITY =================
export const updateQuantity = async (req, res) => {
  try {

    const { productId, variant } = req.body;
    const quantity = Number(req.body.quantity);

    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid data"
      });
    }


    const cart = await Cart.findOne({
      user: req.user._id
    }).populate(
      "items.product",
      "name price discountPrice activeDeal mainImages stock variants"
    );


    if (!cart) {
      return res.status(404).json({
        success: false,
        message: "Cart not found"
      });
    }


    const item = cart.items.find(i => {
      if (!i.product) return false;
      const itemProductId = i.product._id ? i.product._id.toString() : i.product.toString();
      const colorMatch = (i.variant?.color || "") === (variant?.color || "");
      const sizeMatch = (i.variant?.size || "") === (variant?.size || "");
      return itemProductId === productId && colorMatch && sizeMatch;
    });


    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Item not found"
      });
    }


    // Check stock (respect variant stock when applicable)
    const product = await Product.findById(productId);
    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not available"
      });
    }

    let availableStock = product.stock;
    if (variant && (variant.color || variant.size)) {
      const matchedVariant = product.variants.find(v => {
        const colorMatch = !variant.color || v.color === variant.color;
        const sizeMatch = !variant.size || v.sizes?.includes(variant.size);
        return colorMatch && sizeMatch;
      });
      if (matchedVariant) availableStock = matchedVariant.stock;
    }

    if (quantity > availableStock) {
      return res.status(400).json({
        success: false,
        message: "Not enough stock"
      });
    }


    // Update qty
    item.quantity = quantity;

    // Save (pre-save hook will recalculate totals)
    await cart.save();


    res.json({
      success: true,
      message: "Quantity updated",
      cart
    });

  } catch (error) {

    console.error("UPDATE QTY ERROR:", error);

    res.status(500).json({
      success: false,
      message: "Update failed"
    });
  }
};




// ================= REMOVE ITEM =================
export const removeFromCart = async (req, res) => {
  try {

    const productId = req.params.productId;
    const { color, size } = req.query; // Pass variant as query params for DELETE

    const cart = await Cart.findOne({
      user: req.user._id
    }).populate(
      "items.product",
      "name price discountPrice activeDeal mainImages stock variants"
    );

    if (!cart) {
      return res.json({
        success: true,
        cart: null
      });
    }

    cart.items = cart.items.filter(i => {
      if (!i.product) return false;
      const itemProductId = i.product._id ? i.product._id.toString() : i.product.toString();
      const colorMatch = (i.variant?.color || "") === (color || "");
      const sizeMatch = (i.variant?.size || "") === (size || "");
      return !(itemProductId === productId && colorMatch && sizeMatch);
    });

    // Save (pre-save hook will recalculate totals)
    await cart.save();

    res.json({
      success: true,
      message: "Removed from cart",
      cart
    });

  } catch (err) {

    console.error("REMOVE CART ERROR:", err);

    res.status(500).json({
      success: false,
      message: "Failed to remove item"
    });
  }
};





// ================= CLEAR CART =================
export const clearCart = async (req, res) => {
  try {

    await Cart.findOneAndDelete({
      user: req.user._id
    });


    res.json({
      success: true,
      message: "Cart cleared"
    });

  } catch (error) {

    console.error("CLEAR CART ERROR:", error);

    res.status(500).json({
      success: false,
      message: "Clear failed"
    });
  }
};
