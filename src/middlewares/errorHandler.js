import { AppError } from "../errors/AppError.js";
import { AuthorizationError } from "../errors/AppError.js";

export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { message: err.message, details: err.details } });
  } else if (err instanceof AuthorizationError) {
    return res.status(err.status).json({ success: false, error: { message: err.message } });
  }

  console.log(err);
  res.status(500).json({ success: false, error: { message: "Internal server error" } });
}
