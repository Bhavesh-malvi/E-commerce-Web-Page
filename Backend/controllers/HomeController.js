import Product from "../models/ProductModel.js";
import Deal from "../models/DealModel.js";
import MegaDeal from "../models/MegaDealModel.js";
import Banner from "../models/BannerModel.js";
import { getCache, setCache } from "../utils/cache.js";

export const homeData = async (req, res) => {
  try {
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");

    // ================= CACHE =================
    const cacheKey = "home_data";
    const cached = getCache(cacheKey);

    if (cached) {
      return res.json({
        success: true,
        fromCache: true,
        ...cached
      });
    }

    const now = new Date();
    const productSelect =
      "name price discountPrice activeDeal mainImages ratings badges stock category subCategory gender isActive seller sold numOfReviews isNew createdAt listedAt";

    // Run all storefront queries in parallel
    const [products, activeDeals, activeMegaDeal, activeBanners, navAgg] = await Promise.all([
      Product.find({ isActive: true, status: "active" })
        .select(productSelect)
        .populate("seller", "shopName")
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),

      Deal.find({
        isActive: true,
        startDate: { $lte: now },
        endDate: { $gte: now }
      })
        .populate("products", "name price discountPrice activeDeal mainImages slug category stock sold")
        .lean(),

      MegaDeal.findOne({
        isActive: true,
        startDate: { $lte: now },
        endDate: { $gte: now }
      })
        .populate("products", "name price discountPrice activeDeal mainImages slug category gender stock sold ratings numOfReviews")
        .lean(),

      Banner.find({ isActive: true }).sort({ order: 1 }).lean(),

      Product.aggregate([
        { $match: { isActive: true, status: "active" } },
        {
          $group: {
            _id: {
              gender: "$gender",
              category: "$category",
              subCategory: "$subCategory"
            },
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
        }
      ])
    ]);

    // Build nav categories + subcategories without N+1 queries
    const genderMap = new Map();
    const categoryMap = new Map();

    for (const row of navAgg) {
      const { gender, category, subCategory } = row._id || {};
      const rowStock = (row.baseStock || 0) + (row.variantStock || 0);

      if (gender && gender.trim() !== "") {
        const gKey = gender.trim();
        if (!genderMap.has(gKey)) {
          genderMap.set(gKey, {
            name: gKey === "male" ? "Men's" : gKey === "female" ? "Women's" : gKey,
            value: gKey,
            type: "gender",
            priority: gKey === "male" ? 1 : gKey === "female" ? 2 : 3,
            productCount: 0,
            image: row.image,
            totalStock: 0,
            subMap: new Map()
          });
        }
        const gEntry = genderMap.get(gKey);
        gEntry.productCount += row.productCount;
        gEntry.totalStock += rowStock;
        if (!gEntry.image && row.image) gEntry.image = row.image;
        if (subCategory) {
          const prevSub = gEntry.subMap.get(subCategory) || { title: subCategory, productCount: 0, stock: 0 };
          prevSub.productCount += row.productCount;
          prevSub.stock += rowStock;
          gEntry.subMap.set(subCategory, prevSub);
        }
      }

      if (category && category.trim() !== "") {
        const cKey = category.trim();
        if (!categoryMap.has(cKey)) {
          categoryMap.set(cKey, {
            name: cKey,
            value: cKey,
            type: "category",
            priority: 10,
            productCount: 0,
            image: row.image,
            totalStock: 0,
            subMap: new Map()
          });
        }
        const cEntry = categoryMap.get(cKey);
        cEntry.productCount += row.productCount;
        cEntry.totalStock += rowStock;
        if (!cEntry.image && row.image) cEntry.image = row.image;
        if (subCategory) {
          const prevSub = cEntry.subMap.get(subCategory) || { title: subCategory, productCount: 0, stock: 0 };
          prevSub.productCount += row.productCount;
          prevSub.stock += rowStock;
          cEntry.subMap.set(subCategory, prevSub);
        }
      }
    }

    const finalizeNav = (entry) => ({
      name: entry.name,
      value: entry.value,
      type: entry.type,
      priority: entry.priority,
      productCount: entry.productCount,
      image: entry.image,
      totalStock: entry.totalStock,
      subCategories: Array.from(entry.subMap.values()).sort((a, b) => a.title.localeCompare(b.title))
    });

    const genders = Array.from(genderMap.values())
      .map(finalizeNav)
      .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

    const genderNames = new Set(genders.map((g) => g.name.toLowerCase()));
    const filteredCategories = Array.from(categoryMap.values())
      .filter((c) => !genderNames.has(c.name.toLowerCase()))
      .map(finalizeNav)
      .sort((a, b) => a.name.localeCompare(b.name));

    const categories = [...genders, ...filteredCategories];

    const trending = [...products].sort((a, b) => (b.sold || 0) - (a.sold || 0)).slice(0, 8);
    const newArrivals = products.slice(0, 8);
    const deals = activeDeals.flatMap((d) => d.products || []).filter(Boolean).slice(0, 8);

    const payload = {
      products,
      activeDeals,
      activeMegaDeal: activeMegaDeal || null,
      activeBanners,
      categories,
      sections: { trending, newArrivals, deals }
    };

    setCache(cacheKey, payload, 120);

    res.json({
      success: true,
      ...payload
    });
  } catch (err) {
    console.error("HOME DATA ERROR:", err);
    res.status(500).json({
      success: false,
      message: "Failed to load home data"
    });
  }
};

