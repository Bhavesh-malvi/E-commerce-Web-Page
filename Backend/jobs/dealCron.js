import cron from "node-cron";
import Deal from "../models/DealModel.js";
import MegaDeal from "../models/MegaDealModel.js";
import Product from "../models/ProductModel.js";
import { clearProductCache } from "../utils/cache.js";



// ================= DEAL EXPIRY JOB =================

export const runDealExpiryCleanup = async () => {
  try {
    const now = new Date();

    // 1. Deactivate expired regular deals
    const dealResult = await Deal.updateMany(
      {
        isActive: true,
        endDate: { $lt: now }
      },
      {
        isActive: false
      }
    );

    // 2. Deactivate expired mega deals
    const megaDealResult = await MegaDeal.updateMany(
      {
        isActive: true,
        endDate: { $lt: now }
      },
      {
        isActive: false
      }
    );

    // 3. Restore original pricing for products with expired deals
    const expiredProducts = await Product.find({
      'activeDeal.expiresAt': { $lt: now }
    });

    if (expiredProducts.length > 0) {
      await Promise.all(
        expiredProducts.map((product) => {
          const updateData = {
            $unset: { activeDeal: "", originalDiscountPrice: "" },
            $pull: { badges: { $in: ["sale", "mega-sale"] } }
          };

          if (product.originalDiscountPrice !== undefined && product.originalDiscountPrice !== null) {
            updateData.$set = { discountPrice: product.originalDiscountPrice };
          } else {
            updateData.$set = { discountPrice: null };
          }

          return Product.findByIdAndUpdate(product._id, updateData);
        })
      );
      clearProductCache();
    } else if (dealResult.modifiedCount > 0 || megaDealResult.modifiedCount > 0) {
      clearProductCache();
    }
  } catch (error) {
    console.error("❌ Deal Cron Error:", error.message);
  }
};

// Runs every hour in persistent Node servers (skipped on Vercel serverless)
if (!process.env.VERCEL) {
  cron.schedule("0 * * * *", runDealExpiryCleanup);
}
