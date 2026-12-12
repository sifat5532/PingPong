import { AppError } from "../errors/AppError.js";

export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { message: err.message, details: err.details } });
  }
  
  console.error(err);
  res.status(500).json({ success: false, error: { message: "Internal server error" } });
}
