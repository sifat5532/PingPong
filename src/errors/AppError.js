export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export class NotFoundError extends AppError {
  constructor(what = "Resource") {
    super(404, `${what} not found`);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "Unauthorized access") {
    super(403, message);
  }
}
