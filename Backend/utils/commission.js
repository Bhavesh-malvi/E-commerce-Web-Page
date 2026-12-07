import Seller from "../models/SellerModel.js";

export const calculateCommission = async (order, session = null) => {
  let adminTotal = 0;
  let sellerTotal = 0;

  // Group earnings per seller to avoid duplicate fetches/ParallelSaveError
  const sellerEarningsMap = new Map();

  for (const item of order.items) {
    const commission = Number(item.commission) || 0;
    const earning = Number(item.sellerEarning) || 0;

    adminTotal += commission;
    sellerTotal += earning;

    if (!item.seller || earning <= 0) continue;

    const sellerId = item.seller.toString();
    const prev = sellerEarningsMap.get(sellerId) || 0;
    sellerEarningsMap.set(sellerId, prev + earning);
  }

  for (const [sellerId, earning] of sellerEarningsMap.entries()) {
    const seller = await Seller.findById(sellerId).session(session);
    if (!seller) continue;

    // Idempotency guard: avoid double-crediting the same order
    const alreadyCredited = seller.wallet?.history?.some(
      (h) => h.order?.toString() === order._id.toString() && h.type === "credit"
    );
    if (alreadyCredited) continue;

    seller.wallet.balance = (seller.wallet.balance || 0) + earning;
    seller.wallet.history.push({
      order: order._id,
      amount: earning,
      type: "credit",
      balanceAfter: seller.wallet.balance,
      date: new Date()
    });

    seller.totalSales = (seller.totalSales || 0) + earning;
    seller.totalOrders = (seller.totalOrders || 0) + 1;

    await seller.save({ session });
  }

  return {
    admin: adminTotal,
    seller: sellerTotal
  };
};
