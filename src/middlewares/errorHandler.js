import { AppError } from "../errors/AppError.js";
import { AuthorizationError } from "../errors/AppError.js";
import multer from "multer";

export function errorHandler(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({
      success: false,
      error: { message: tooBig ? 'File must be 5 MB or smaller' : err.message },
    });
  }
  else if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { message: err.message, details: err.details } });
  } else if (err instanceof AuthorizationError) {
    return res.status(err.status).json({ success: false, error: { message: err.message } });
  }

  console.log(err);
  res.status(500).json({ success: false, error: { message: "Internal server error" } });
}
