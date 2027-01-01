const { assertObject, rejectUnknownFields } = require('../../lib/validation');
const { getConfig } = require('../../lib/config');
const { validationError } = require('../../lib/errors');

function validateEmail(value) {
  if (typeof value !== 'string') throw validationError('email must be a string.', { field: 'email' });
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw validationError('email must be a valid email address.', { field: 'email' });
  }
  return normalized;
}

function validateLoginName(value) {
  if (typeof value !== 'string') throw validationError('email must be a string.', { field: 'email' });
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > 254) {
    throw validationError('email must be a non-empty string.', { field: 'email' });
  }
  return normalized;
}

function validateNewPassword(value, field = 'password') {
  const { password } = getConfig();
  if (typeof value !== 'string') throw validationError(`${field} must be a string.`, { field });
  if (value.length < password.minLength || value.length > password.maxLength) {
    throw validationError(
      `${field} must be between ${password.minLength} and ${password.maxLength} characters.`,
      { field },
    );
  }
  return value;
}

function validateDisplayName(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw validationError('displayName must be a non-empty string.', { field: 'displayName' });
  }
  return value.trim();
}

function validateRegisterBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['email', 'password', 'displayName']);

  const email = validateEmail(body.email);
  const password = validateNewPassword(body.password);
  const displayName = validateDisplayName(body.displayName);
  if (password === email || password === displayName) {
    throw validationError('Password must not equal your email or display name.', { field: 'password' });
  }
  return { email, password, displayName };
}

function validateLoginBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['email', 'password']);

  const email = validateLoginName(body.email);
  if (typeof body.password !== 'string' || body.password.length === 0) {
    throw validationError('password must be a non-empty string.', { field: 'password' });
  }
  return { email, password: body.password };
}

function validateRefreshBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['refreshToken']);
  if (typeof body.refreshToken !== 'string' || body.refreshToken.length === 0) {
    throw validationError('refreshToken must be a non-empty string.', { field: 'refreshToken' });
  }
  return { refreshToken: body.refreshToken };
}

function validateResetPasswordBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['token', 'newPassword']);
  if (typeof body.token !== 'string' || body.token.length === 0) {
    throw validationError('token must be a non-empty string.', { field: 'token' });
  }
  const newPassword = validateNewPassword(body.newPassword, 'newPassword');
  return { token: body.token, newPassword };
}

function validateVerifyEmailBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['token']);
  if (typeof body.token !== 'string' || body.token.length === 0) {
    throw validationError('token must be a non-empty string.', { field: 'token' });
  }
  return { token: body.token };
}

function validateUpdateProfileBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['displayName', 'email']);
  if (Object.keys(body).length === 0) {
    throw validationError('Provide displayName or email to update.');
  }

  const displayName = body.displayName === undefined
    ? undefined
    : validateDisplayName(body.displayName);
  const email = body.email === undefined ? undefined : validateEmail(body.email);
  return { displayName, email };
}

function validateChangePasswordBody(body) {
  assertObject(body);
  rejectUnknownFields(body, ['currentPassword', 'newPassword']);
  if (typeof body.currentPassword !== 'string' || body.currentPassword.length === 0) {
    throw validationError('currentPassword must be a non-empty string.', { field: 'currentPassword' });
  }
  const newPassword = validateNewPassword(body.newPassword, 'newPassword');
  return { currentPassword: body.currentPassword, newPassword };
}

module.exports = {
  validateRegisterBody,
  validateLoginBody,
  validateRefreshBody,
  validateResetPasswordBody,
  validateVerifyEmailBody,
  validateUpdateProfileBody,
  validateChangePasswordBody,
};
