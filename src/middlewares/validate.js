import { AppError } from "../errors/AppError.js";

export const validate = (schema, source = "body") => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    return next(new AppError(400, "Validation failed", result.error.flatten().fieldErrors));
  }
  req.validated = { ...req.validated, [source]: result.data };
  next();
};
