const { validationError } = require('../../lib/errors');
const { isPlainObject, isUuid } = require('../listings/validation');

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
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) {
    throw validationError('reason must contain between 1 and 1000 characters.', { field: 'reason' });
  }
  return reason.trim();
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
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if ((query.limit !== undefined && !/^\d+$/.test(query.limit)) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw validationError('limit must be an integer between 1 and 100.');
  }
  let before;
  if (query.cursor !== undefined) {
    const raw = query.cursor;
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(raw)) throw validationError('Invalid cursor.');
    try {
      const decoded = Buffer.from(raw, 'base64url');
      const cursor = JSON.parse(decoded.toString('utf8'));
      if (decoded.toString('base64url') !== raw || !isPlainObject(cursor) ||
          Object.keys(cursor).length !== 1 || !isUuid(cursor.id)) {
        throw new Error('Invalid cursor');
      }
      before = cursor.id;
    } catch {
      throw validationError('Invalid cursor.');
    }
  }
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
