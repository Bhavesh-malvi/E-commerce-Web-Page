import Product from "../models/ProductModel.js";
import Seller from "../models/SellerModel.js";
import cloudinary from "../config/cloudinary.js";
import { updateInterest } from "../utils/updateInterest.js";
import fs from "fs";
import { sendEmailApi } from "../config/emailApi.js";

import {
  clearProductCache,
  clearHomeCache
} from "../utils/cache.js";



// ================= SAFE JSON =================
const safeParse = (val, def = []) => {
  if (val === undefined || val === null || val === "") return def;
  if (typeof val !== "string") return val;
  try {
    return JSON.parse(val);
  } catch {
    return def;
  }
};

const escapeRegex = (str = "") =>
  String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const resolveUploadedImage = async (file) => {
  if (file.path && file.path.startsWith("http")) {
    return { public_id: file.filename, url: file.path };
  }
  const result = await cloudinary.uploader.upload(file.path, { folder: "products" });
  try {
    fs.unlinkSync(file.path);
  } catch (e) {
    // ignore local cleanup error
  }
  return { public_id: result.public_id, url: result.secure_url };
};




// ================= ADD PRODUCT =================
export const addProduct = async (req, res) => {
  try {

    const {
      name,
      category,
      subCategory,
      gender,
      brand,
      price,
      discountPrice,
      stock,
      tags,
      badges,
      sizes,
      descriptionBlocks,
      specifications,
      variants,
      avgDeliveryTime,
      warranty,
      returnable,
      minOrderQty,
      metaTitle,
      metaDescription,
      shortDescription
    } = req.body;


    if (!name || !category || !price) {
      return res.status(400).json({
        success: false,
        message: "Required fields missing"
      });
    }


    // Seller verify
    const seller = await Seller.findOne({
      user: req.user._id,
      isVerified: true
    });


    if (!seller) {
      return res.status(403).json({
        success: false,
        message: "Seller not verified"
      });
    }


    // Upload images
    let mainImages = [];
    let variantsData = safeParse(variants, []);
    let descriptionBlocksData = safeParse(descriptionBlocks, []);

    if (req.files?.length) {

      for (const file of req.files) {
        const imgObj = await resolveUploadedImage(file);

        // Check if main image, variant image, or description image
        if (file.fieldname === 'images') {
           mainImages.push(imgObj);
        } else if (file.fieldname.startsWith('variant_image_')) {
           const index = parseInt(file.fieldname.split('_').pop());
           if (variantsData[index]) {
              if (!variantsData[index].images) variantsData[index].images = [];
              variantsData[index].images.push(imgObj);
           }
        } else if (file.fieldname.startsWith('description_block_image_')) {
           const index = parseInt(file.fieldname.split('_').pop());
           if (descriptionBlocksData[index]) {
              descriptionBlocksData[index].content = imgObj.url;
           }
        }
      }
    }


    const parsedAvgDelivery = Number(avgDeliveryTime);

    const product = await Product.create({

      name,
      category,

      price: Number(price),
      discountPrice: discountPrice !== undefined && discountPrice !== "" && discountPrice !== null
        ? Number(discountPrice)
        : null,

      stock: Number(stock) || 0,

      tags: safeParse(tags),
      badges: safeParse(badges),
      sizes: safeParse(sizes),

      descriptionBlocks: descriptionBlocksData,
      specifications: safeParse(specifications),
      variants: variantsData,

      mainImages: mainImages,

      subCategory,
      gender,
      brand,
      avgDeliveryTime: Number.isFinite(parsedAvgDelivery) ? parsedAvgDelivery : 3,
      warranty,
      returnable: returnable === 'true' || returnable === true,
      minOrderQty: Number(minOrderQty) || 1,
      metaTitle,
      metaDescription,
      shortDescription,

      seller: seller._id
    });


    // ✅ CLEAR CACHE
    clearProductCache();
    clearHomeCache();


    res.status(201).json({
      success: true,
      message: "Product added",
      product
    });


  } catch (err) {

    console.error("ADD PRODUCT:", err);

    res.status(500).json({ success: false });
  }
};





// ================= GET PRODUCTS =================
export const getProduct = async (req, res) => {
  try {

    const {
      keyword,
      category,
      minPrice,
      maxPrice,
      sort,
      page = 1,
      limit = 12
    } = req.query;


    let query = { isActive: true, status: "active" };


    if (keyword) {
      const safeKeyword = escapeRegex(keyword);
      const searchRegex = { $regex: safeKeyword, $options: "i" };
      query.$or = [
        { name: searchRegex },
        { tags: searchRegex },
        { category: searchRegex },
        { subCategory: searchRegex },
        { brand: searchRegex }
      ];
    }


    if (category) query.category = category;


    if (minPrice || maxPrice) {

      query.price = {};

      if (minPrice) query.price.$gte = Number(minPrice);
      if (maxPrice) query.price.$lte = Number(maxPrice);
    }


    let sortBy = { createdAt: -1 };

    if (sort === "price-asc") sortBy = { price: 1, createdAt: -1 };
    if (sort === "price-desc") sortBy = { price: -1, createdAt: -1 };
    if (sort === "popular") sortBy = { sold: -1, createdAt: -1 };


    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 12));
    const skip = (safePage - 1) * safeLimit;


    const products = await Product.find(query)
      .select("name price discountPrice activeDeal mainImages ratings badges stock category subCategory gender isActive seller sold numOfReviews isNew createdAt")
      .populate("seller", "shopName")
      .sort(sortBy)
      .skip(skip)
      .limit(safeLimit)
      .lean();


    const total = await Product.countDocuments(query);


    res.json({
      success: true,
      total,
      page: safePage,
      pages: Math.ceil(total / safeLimit),
      products
    });


  } catch (err) {

    console.error("GET PRODUCT:", err);

    res.status(500).json({ success: false });
  }
};





// ================= SINGLE PRODUCT =================
export const getSingleProduct = async (req, res) => {
  try {

    const product = await Product.findOne({
      _id: req.params.id,
      isActive: true,
      status: "active"
    })
      .populate("seller", "shopName")
      .populate("reviews.user", "name avatar");


    if (!product) {
      return res.status(404).json({ success: false });
    }


    if (req.user?._id) {
      updateInterest(req.user._id, product._id)
        .catch(() => {});
    }


    res.json({
      success: true,
      product
    });


  } catch (err) {

    res.status(500).json({ success: false });
  }
};





// ================= UPDATE PRODUCT =================
export const updateProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    // Allow Admin override
    if (req.user.role !== 'admin') {
      const seller = await Seller.findOne({ user: req.user._id });
      
      // Check ownership
      if (!seller || product.seller.toString() !== seller._id.toString()) {
        return res.status(403).json({ success: false, message: "Unauthorized action" });
      }
    }


    const oldStock = product.stock; // Capture old stock


    Object.assign(product, {
      name: req.body.name !== undefined ? req.body.name : product.name,
      category: req.body.category !== undefined ? req.body.category : product.category,
      subCategory: req.body.subCategory !== undefined ? req.body.subCategory : product.subCategory,
      gender: req.body.gender !== undefined ? req.body.gender : product.gender,
      brand: req.body.brand !== undefined ? req.body.brand : product.brand,
      price: req.body.price !== undefined && req.body.price !== "" ? Number(req.body.price) : product.price,
      stock: req.body.stock !== undefined && req.body.stock !== "" ? Number(req.body.stock) : product.stock,
      discountPrice: req.body.discountPrice !== undefined
        ? (req.body.discountPrice === "" || req.body.discountPrice === null ? null : Number(req.body.discountPrice))
        : product.discountPrice,
      avgDeliveryTime: req.body.avgDeliveryTime !== undefined && req.body.avgDeliveryTime !== "" ? Number(req.body.avgDeliveryTime) : product.avgDeliveryTime,
      warranty: req.body.warranty !== undefined ? req.body.warranty : product.warranty,
      returnable: req.body.returnable !== undefined ? (req.body.returnable === 'true' || req.body.returnable === true) : product.returnable,
      minOrderQty: req.body.minOrderQty !== undefined && req.body.minOrderQty !== "" ? Number(req.body.minOrderQty) : product.minOrderQty,
      metaTitle: req.body.metaTitle !== undefined ? req.body.metaTitle : product.metaTitle,
      metaDescription: req.body.metaDescription !== undefined ? req.body.metaDescription : product.metaDescription,
      shortDescription: req.body.shortDescription !== undefined ? req.body.shortDescription : product.shortDescription
    });


    if (req.body.tags) product.tags = safeParse(req.body.tags);
    if (req.body.badges) product.badges = safeParse(req.body.badges);
    if (req.body.sizes) product.sizes = safeParse(req.body.sizes);
    if (req.body.specifications) product.specifications = safeParse(req.body.specifications);
    
    // Handle Variants, Description Blocks & Images
    let variantsData = req.body.variants ? safeParse(req.body.variants, []) : product.variants;
    let descriptionBlocksData = req.body.descriptionBlocks ? safeParse(req.body.descriptionBlocks, []) : product.descriptionBlocks;
    let newMainImages = [];
    
    // Process all uploaded files
    if (req.files?.length) {
       for (const file of req.files) {
         const imgObj = await resolveUploadedImage(file);

         if (file.fieldname === 'images') {
            newMainImages.push(imgObj);
         } else if (file.fieldname.startsWith('variant_image_')) {
            const index = parseInt(file.fieldname.split('_').pop());
            if (variantsData[index]) {
               if (!variantsData[index].images) variantsData[index].images = [];
               variantsData[index].images.push(imgObj);
            }
         } else if (file.fieldname.startsWith('description_block_image_')) {
            const index = parseInt(file.fieldname.split('_').pop());
            if (descriptionBlocksData[index]) {
               descriptionBlocksData[index].content = imgObj.url;
            }
         }
       }
    }

    // Preserve kept existing mainImages if provided, plus newly uploaded ones
    if (req.body.existingMainImages !== undefined) {
       const kept = safeParse(req.body.existingMainImages, []);
       product.mainImages = [...kept, ...newMainImages];
    } else if (newMainImages.length > 0) {
       product.mainImages = newMainImages;
    }

    // Update Variants & Description Blocks
    product.variants = variantsData;
    product.descriptionBlocks = descriptionBlocksData;

    await product.save();


    // ✅ CLEAR CACHE
    clearProductCache();
    clearHomeCache();


    // 🔔 CHECK RESTOCK & NOTIFY
    if (oldStock === 0 && product.stock > 0 && product.restockSubscribers?.length > 0) {
      const subject = `Back in Stock: ${product.name} is available now!`;
      const message = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #333;">Good News!</h2>
          <p>The product you were waiting for, <strong>${product.name}</strong>, is back in stock.</p>
          <p>Don't miss out – grab it before it's gone again!</p>
          <div style="text-align: center; margin: 30px 0;">
            <img src="${product.mainImages[0]?.url}" alt="${product.name}" style="width: 200px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
          </div>
          <div style="text-align: center;">
            <a href="${process.env.FRONTEND_URL || "http://localhost:5173"}/productDetails/${product._id}/${product.category}" style="background-color: #FF8F9C; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold;">Buy Now</a>
          </div>
          <p style="margin-top: 30px; font-size: 12px; color: #888;">You received this email because you requested to be notified when this product is back in stock.</p>
        </div>
      `;

      Promise.all(product.restockSubscribers.map(sub => 
        sendEmailApi({ email: sub.email, subject, html: message }).catch(e => console.error(`Failed to notify ${sub.email}`, e))
      )).then(async () => {
        await Product.updateOne({ _id: product._id }, { $set: { restockSubscribers: [] } });
      }).catch(err => console.error("Restock notify cleanup error:", err));
    }


    res.json({
      success: true,
      message: "Updated successfully",
      product
    });


  } catch (err) {
    console.error("UPDATE PRODUCT ERROR:", err);
    res.status(500).json({ success: false, message: "Failed to update product" });
  }
};





// ================= SUBSCRIBE TO RESTOCK =================
export const subscribeToRestock = async (req, res) => {
  try {
    const { productId, email } = req.body;
    
    // If authenticated, prefer user email
    const userEmail = req.user ? req.user.email : email;
    const userId = req.user ? req.user._id : undefined;

    if (!userEmail) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    // Check if duplicate
    const alreadySubscribed = product.restockSubscribers.some(
      sub => sub.email === userEmail
    );

    if (alreadySubscribed) {
      return res.status(400).json({ success: false, message: "You are already subscribed!" });
    }

    product.restockSubscribers.push({
      user: userId,
      email: userEmail
    });

    await product.save();

    res.json({
      success: true,
      message: "You will be notified when this product is back in stock!"
    });

  } catch (error) {
    console.error("SUBSCRIBE ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to subscribe" });
  }
};
export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }
    
    // Allow Admin or Owner
    if (req.user.role !== 'admin') {
       const seller = await Seller.findOne({ user: req.user._id });
       if (!seller || product.seller.toString() !== seller._id.toString()) {
         return res.status(403).json({ success: false, message: "Unauthorized action" });
       }
    }


    product.isActive = false;

    await product.save();


    // ✅ CLEAR CACHE
    clearProductCache();
    clearHomeCache();


    res.json({
      success: true,
      message: "Product deleted successfully"
    });


  } catch (err) {
    console.error("DELETE PRODUCT ERROR:", err);
    res.status(500).json({ success: false, message: "Failed to delete product" });
  }
};


// ================= GET UNIQUE CATEGORIES =================
export const getUniqueCategories = async (req, res) => {
  try {
    const categories = await Product.aggregate([
      { $match: { isActive: true, status: "active" } },
      {
        $project: {
          category: 1,
          mainImages: 1,
          variants: 1,
          stock: 1
        }
      },
      {
        $group: {
          _id: "$category",
          productCount: { $sum: 1 },
          image: { $first: { $arrayElemAt: ["$mainImages.url", 0] } },
          baseStock: { $sum: "$stock" },
          variantStock: { 
            $sum: { 
              $reduce: {
                input: "$variants",
                initialValue: 0,
                in: { $add: ["$$value", { $ifNull: ["$$this.stock", 0] }] }
              }
            } 
          }
        }
      },
      {
        $project: {
          _id: 0,
          name: "$_id",
          productCount: 1,
          image: 1,
          totalStock: { $add: ["$baseStock", "$variantStock"] }
        }
      },
      { $sort: { name: 1 } }
    ]);

    res.json({ success: true, categories });
  } catch (error) {
    console.error("GET CATEGORIES ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to fetch categories" });
  }
};

// ================= GET NAV CATEGORIES (Genders + Special Categories) =================
export const getNavCategories = async (req, res) => {
  try {
    // 1. Get Genders
    const genders = await Product.aggregate([
      { $match: { isActive: true, status: "active", gender: { $exists: true, $ne: "" } } },
      {
        $group: {
          _id: { $toLower: "$gender" },
          productCount: { $sum: 1 },
          image: { $first: { $arrayElemAt: ["$mainImages.url", 0] } },
          baseStock: { $sum: "$stock" },
          variantStock: { 
            $sum: { 
              $reduce: {
                input: "$variants",
                initialValue: 0,
                in: { $add: ["$$value", { $ifNull: ["$$this.stock", 0] }] }
              }
            } 
          }
        }
      },
      {
        $project: {
          _id: 0,
          name: {
             $cond: [
                { $eq: ["$_id", "male"] }, "Men's",
                { $cond: [{ $eq: ["$_id", "female"] }, "Women's", "$_id"] }
             ]
          },
          value: "$_id",
          type: "gender",
          priority: {
             $cond: [
                { $eq: ["$_id", "male"] }, 1,
                { $cond: [{ $eq: ["$_id", "female"] }, 2, 3] }
             ]
          },
          productCount: 1,
          image: 1,
          totalStock: { $add: ["$baseStock", "$variantStock"] }
        }
      },
      { $sort: { priority: 1, name: 1 } }
    ]);

    // 2. Get Top Categories
    const categories = await Product.aggregate([
      { $match: { isActive: true, status: "active" } },
      {
        $group: {
          _id: "$category",
          productCount: { $sum: 1 },
          image: { $first: { $arrayElemAt: ["$mainImages.url", 0] } },
          baseStock: { $sum: "$stock" },
          variantStock: { 
            $sum: { 
              $reduce: {
                input: "$variants",
                initialValue: 0,
                in: { $add: ["$$value", { $ifNull: ["$$this.stock", 0] }] }
              }
            } 
          }
        }
      },
      {
        $project: {
          _id: 0,
          name: "$_id",
          value: "$_id",
          type: "category",
          priority: { $literal: 10 },
          productCount: 1,
          image: 1,
          totalStock: { $add: ["$baseStock", "$variantStock"] }
        }
      },
      { $sort: { name: 1 } }
    ]);

    // We can prioritize genders and then add unique categories
    const genderNames = genders.map(g => g.name.toLowerCase());
    const filteredCategories = categories.filter(c => !genderNames.includes(c.name.toLowerCase()));

    res.json({ success: true, navCategories: [...genders, ...filteredCategories] });
  } catch (error) {
    console.error("GET NAV CATEGORIES ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to fetch nav categories" });
  }
};

// ================= GET UNIQUE SUBCATEGORIES =================
export const getUniqueSubCategories = async (req, res) => {
  try {
    const { category, gender } = req.query;
    const match = { isActive: true, status: "active" };
    if (category) match.category = category;
    if (gender) match.gender = gender;

    const subCategories = await Product.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$subCategory",
          productCount: { $sum: 1 },
          baseStock: { $sum: "$stock" },
          variantStock: { 
            $sum: { 
              $reduce: {
                input: "$variants",
                initialValue: 0,
                in: { $add: ["$$value", { $ifNull: ["$$this.stock", 0] }] }
              }
            } 
          }
        }
      },
      {
        $project: {
          _id: 0,
          title: "$_id",
          productCount: 1,
          stock: { $add: ["$baseStock", "$variantStock"] }
        }
      },
      { $sort: { title: 1 } }
    ]);

    res.json({ success: true, subCategories: subCategories.filter(s => s.title) });
  } catch (error) {
    console.error("GET SUBCATEGORIES ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to fetch subcategories" });
  }
};
// ================= GET SELLER PRODUCTS =================
export const getSellerProducts = async (req, res) => {
  try {
    const seller = await Seller.findOne({ user: req.user._id });
    
    if (!seller) {
      return res.status(404).json({ success: false, message: "Seller profile not found" });
    }

    const { page = 1, limit = 100 } = req.query;
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));
    const skip = (safePage - 1) * safeLimit;

    const products = await Product.find({ seller: seller._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit);

    const total = await Product.countDocuments({ seller: seller._id });

    res.json({
      success: true,
      products,
      total,
      page: safePage,
      pages: Math.ceil(total / safeLimit)
    });

  } catch (error) {
    console.error("GET SELLER PRODUCTS ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to fetch seller products" });
  }
};

// ================= TOGGLE PRODUCT STATUS =================
export const toggleProductStatus = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    if (req.user.role !== "admin") {
      const seller = await Seller.findOne({ user: req.user._id });
      if (!seller || product.seller.toString() !== seller._id.toString()) {
        return res.status(403).json({ success: false, message: "Unauthorized" });
      }
    }

    product.isActive = !product.isActive;
    await product.save();

    clearProductCache();
    clearHomeCache();

    res.json({
      success: true,
      message: `Product ${product.isActive ? "activated" : "deactivated"}`,
      product
    });
  } catch (error) {
    console.error("TOGGLE PRODUCT STATUS ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to toggle product status" });
  }
};
