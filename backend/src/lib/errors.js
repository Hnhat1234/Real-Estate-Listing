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

module.exports = { AppError, validationError, invalidCredentials };
