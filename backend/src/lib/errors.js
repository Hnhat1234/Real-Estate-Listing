class AppError extends Error {
  constructor(code, status, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.isAppError = true;
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const validationError = (message, details = null) =>
  new AppError('VALIDATION_FAILED', 400, message, details);

const invalidCredentials = () =>
  new AppError('INVALID_CREDENTIALS', 401, 'Invalid email or password.');

const forbiddenError = (code = 'FORBIDDEN', message = 'Forbidden.', details = null) =>
  new AppError(code, 403, message, details);

const notFoundError = (code, message) => new AppError(code, 404, message);

const conflictError = (code, message, details = null) =>
  new AppError(code, 409, message, details);

module.exports = {
  AppError,
  validationError,
  invalidCredentials,
  forbiddenError,
  notFoundError,
  conflictError,
};
