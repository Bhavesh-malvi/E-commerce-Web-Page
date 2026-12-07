
import User from "../models/UserModel.js";
import crypto from "crypto";

// ================= GET WALLET =================
export const getWallet = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("wallet");

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.json({
      success: true,
      wallet: user.wallet
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ================= WITHDRAW REQUEST =================
export const withdrawRequest = async (req, res) => {
  try {
    const { amount, upiId } = req.body;
    const withdrawAmount = Number(amount);

    if (!Number.isFinite(withdrawAmount) || withdrawAmount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid withdrawal amount" });
    }

    // Atomic conditional debit prevents negative exploit & concurrent double-withdrawals
    const updatedUser = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        "wallet.balance": { $gte: withdrawAmount }
      },
      {
        $inc: { "wallet.balance": -withdrawAmount },
        $push: {
          "wallet.transactions": {
            amount: withdrawAmount,
            type: "debit",
            description: `Withdrawal request to ${upiId || "Bank Account"}`,
            date: new Date()
          }
        }
      },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(400).json({ success: false, message: "Insufficient balance" });
    }

    res.json({
      success: true,
      message: "Withdrawal request submitted successfully",
      balance: updatedUser.wallet.balance
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
};
