import express from "express";
import { productUpload } from "../config/multer.js";

import {
  addProduct,
  getProduct,
  getSingleProduct,
  updateProduct,
  deleteProduct,
  toggleProductStatus,
  getUniqueCategories,
  getUniqueSubCategories,
  getNavCategories,
  getSellerProducts,
  subscribeToRestock
} from "../controllers/ProductController.js";

import AuthUser from "../middleware/AuthUser.js";
import optionalAuth from "../middleware/optionalAuth.js";


const router = express.Router();


// ================= SELLER & ADMIN =================

// Add product (Controller verifies Seller)
router.post(
  "/add",
  AuthUser,
  productUpload.any(),
  addProduct
);


// Update product (Controller verifies Ownership/Admin)
router.put(
  "/update/:id",
  AuthUser,
  productUpload.any(),
  updateProduct
);


// Toggle product active status (Controller verifies Ownership/Admin)
router.put(
  "/:id/toggle",
  AuthUser,
  toggleProductStatus
);


// Delete product (Controller verifies Ownership/Admin)
router.delete(
  "/delete/:id",
  AuthUser,
  deleteProduct
);


// Get all seller products
router.get(
  "/seller-all",
  AuthUser,
  getSellerProducts
);


// ================= PUBLIC =================

// Get all products
router.get("/", getProduct);

// Get single product (optionalAuth tracks user interest when logged in)
router.get("/single/:id", optionalAuth, getSingleProduct);


// Get unique categories
router.get("/categories", getUniqueCategories);

// Get unique subcategories
router.get("/subcategories", getUniqueSubCategories);

// Get nav categories (hierarchical)
router.get("/nav-categories", getNavCategories);

// Notify Restock
router.post("/notify-restock", optionalAuth, subscribeToRestock);


export default router;
