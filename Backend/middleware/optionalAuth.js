import jwt from "jsonwebtoken";
import User from "../models/UserModel.js";

const optionalAuth = async (req, res, next) => {
  try {
    let token;
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer ")
    ) {
      token = req.headers.authorization.split(" ")[1];
    } else if (req.cookies?.token) {
      token = req.cookies.token;
    }

    if (token && process.env.JWT_SECRET) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select("-password").lean();
      if (user && !user.isBlocked) {
        req.user = user;
      }
    }
  } catch (err) {
    // ignore invalid/expired optional token
  }

  next();
};

export default optionalAuth;
