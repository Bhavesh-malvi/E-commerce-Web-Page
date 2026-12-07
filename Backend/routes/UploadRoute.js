import express from "express";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import AuthUser from "../middleware/AuthUser.js";

const router = express.Router();

// Cloudinary Config (Should be already configured in env if used elsewhere, but ensuring it)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const ALLOWED_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: "returns", // Upload folder in Cloudinary
    allowed_formats: ["jpg", "png", "jpeg", "webp"],
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error("Only image uploads are allowed"), false);
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

// Upload Endpoint (Authenticated)
router.post("/", AuthUser, upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "No image uploaded" });
    }

    res.json({
      success: true,
      url: req.file.path, // Cloudinary URL
      public_id: req.file.filename
    });
  } catch (error) {
    console.error("Upload Error:", error);
    res.status(500).json({ success: false, message: "Upload failed" });
  }
});

export default router;
