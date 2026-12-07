const errorHandler = (err, req, res, next) => {
  console.error("🔥 SERVER ERROR:", err.stack || err.message);

  if (res.headersSent) {
    return next(err);
  }

  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal Server Error";

  if (err.name === "CastError") {
    statusCode = 400;
    message = "Invalid identifier format";
  } else if (err.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(err.errors || {}).map((e) => e.message).join(", ") || "Validation failed";
  } else if (err.code === 11000) {
    statusCode = 409;
    message = "Duplicate value error";
  } else if (err.name === "MulterError") {
    statusCode = 400;
    message = err.message || "File upload error";
  } else if (message === "Not allowed by CORS") {
    statusCode = 403;
  } else if (statusCode === 500 && process.env.NODE_ENV === "production") {
    message = "Internal Server Error";
  }

  res.status(statusCode).json({
    success: false,
    message
  });
};

export default errorHandler;
