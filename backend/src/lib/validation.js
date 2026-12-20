const { validationError } = require('./errors');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertObject(value, message = 'Request body must be a JSON object.') {
  if (!isPlainObject(value)) throw validationError(message);
}

function rejectUnknownFields(value, allowed) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) throw validationError(`Unknown field(s): ${unknown.join(', ')}.`);
}

function getSingleQueryParam(query, name) {
  const value = query[name];
  if (Array.isArray(value)) throw validationError(`${name} must be provided once.`, { field: name });
  if (value !== undefined && typeof value !== 'string') {
    throw validationError(`${name} must be a string.`, { field: name });
  }
  return value;
}

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw validationError(`${field} must contain between 1 and ${maxLength} characters.`, { field });
  }
  return value.trim();
}

function parseLimit(raw, { defaultValue = 20, max = 100 } = {}) {
  if (raw === undefined) return defaultValue;
  const limit = Number(raw);
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isInteger(limit) || limit < 1 || limit > max) {
    throw validationError(`limit must be an integer between 1 and ${max}.`, { field: 'limit' });
  }
  return limit;
}

module.exports = {
  UUID_PATTERN, isUuid, isPlainObject, assertObject, rejectUnknownFields,
  getSingleQueryParam, requiredText, parseLimit,
};
