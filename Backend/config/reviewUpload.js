import multer from "multer";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import cloudinary from "./cloudinary.js";



const storage = new CloudinaryStorage({

  cloudinary,

  params: {

    folder: "reviews",

    resource_type: "auto", // image + video

    allowed_formats: [
      "jpg",
      "jpeg",
      "png",
      "webp",
      "mp4",
      "mov",
      "webm"
    ]

  }

});



const ALLOWED_REVIEW_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/quicktime",
  "video/webm"
]);

const upload = multer({

  storage,

  fileFilter: (req, file, cb) => {
    if (ALLOWED_REVIEW_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported review media format"), false);
    }
  },

  limits: {
    fileSize: 20 * 1024 * 1024 // 20MB (videos)
  }

});

export default upload;
