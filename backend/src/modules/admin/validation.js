const { validationError } = require('../../lib/errors');
const { isPlainObject, isUuid, requiredText, parseLimit } = require('../../lib/validation');
const { decodeIdCursor } = require('../../lib/pagination');

const ROLES = ['user', 'agent', 'admin'];
const STATUSES = ['active', 'disabled'];

function validateUserId(id) {
  if (!isUuid(id)) throw validationError('User ID must be a UUID.');
  return id.toLowerCase();
}

function validateChange(body, field) {
  if (!isPlainObject(body)) throw validationError('Request body must be a JSON object.');
  const allowed = field === 'role' ? ROLES : STATUSES;
  if (Object.keys(body).some((key) => ![field, 'reason'].includes(key))) {
    throw validationError('Unknown request fields.');
  }
  if (!allowed.includes(body[field])) {
    throw validationError(`${field} must be one of: ${allowed.join(', ')}.`, { field });
  }
  return { value: body[field], reason: validateReason(body.reason) };
}

function validateReason(reason) {
  return requiredText(reason, 'reason', 1000);
}

function parseAdminQuery(query, filters) {
  const fields = ['q', ...filters, 'cursor', 'limit'];
  if (Object.keys(query).some((key) => !fields.includes(key))) {
    throw validationError('Unknown query parameters.');
  }
  for (const value of Object.values(query)) {
    if (typeof value !== 'string') throw validationError('Query parameters must be single strings.');
  }
  const q = (query.q || '').trim();
  if (q.length > 200) throw validationError('q must be at most 200 characters.');
  const limit = parseLimit(query.limit);
  const before = query.cursor === undefined ? undefined : decodeIdCursor(query.cursor);
  return { q, before, limit };
}

function parseUserQuery(query = {}) {
  const pagination = parseAdminQuery(query, ['role', 'status']);
  if (query.role !== undefined && !ROLES.includes(query.role)) throw validationError('Invalid role filter.');
  if (query.status !== undefined && !STATUSES.includes(query.status)) throw validationError('Invalid status filter.');
  return { ...pagination, role: query.role, status: query.status };
}

function parseAdminListingQuery(query = {}) {
  const pagination = parseAdminQuery(query, ['ownerId', 'status']);
  if (query.status !== undefined && !['draft', 'published', 'archived'].includes(query.status)) {
    throw validationError('Invalid listing status filter.');
  }
  if (query.ownerId !== undefined && !isUuid(query.ownerId)) {
    throw validationError('ownerId must be a UUID.');
  }
  return { ...pagination, ownerId: query.ownerId, status: query.status };
}

function validateListingId(id) {
  if (!isUuid(id)) throw validationError('Listing ID must be a UUID.');
  return id.toLowerCase();
}

function validateModerationReason(body) {
  if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'reason')) {
    throw validationError('Request body must contain only reason.');
  }
  return validateReason(body.reason);
}

function parseAdminImageQuery(query = {}) {
  if (query.q !== undefined) throw validationError('Unknown query parameter: q.');
  const pagination = parseAdminQuery(query, ['listingId', 'status']);
  if (query.status !== undefined && !['pending', 'ready', 'rejected'].includes(query.status)) {
    throw validationError('Invalid image status filter.');
  }
  if (query.listingId !== undefined && !isUuid(query.listingId)) throw validationError('listingId must be a UUID.');
  return { ...pagination, listingId: query.listingId, status: query.status };
}

function validateImageId(id) {
  if (!isUuid(id)) throw validationError('Image ID must be a UUID.');
  return id.toLowerCase();
}

function validateModerationDecision(body) {
  if (!isPlainObject(body) || Object.keys(body).some((key) => !['decision', 'reason'].includes(key)) ||
      !['approve', 'reject'].includes(body.decision)) {
    throw validationError('decision must be approve or reject, with a reason.');
  }
  return { decision: body.decision, reason: validateReason(body.reason) };
}

module.exports = {
  validateUserId, validateChange, parseUserQuery,
  parseAdminListingQuery, validateListingId, validateModerationReason,
  parseAdminImageQuery, validateImageId, validateModerationDecision,
};
