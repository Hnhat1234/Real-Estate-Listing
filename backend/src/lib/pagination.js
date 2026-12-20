const { validationError } = require('./errors');
const { isPlainObject, isUuid } = require('./validation');

function encodeCursor(sortValue, id) {
  return Buffer.from(JSON.stringify({ v: 1, sortValue, id }), 'utf8').toString('base64url');
}

function decodeCursor(token, sort) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw validationError('cursor is invalid.', { field: 'cursor' });
  }

  let decoded;
  try {
    decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    throw validationError('cursor is invalid.', { field: 'cursor' });
  }

  if (
    !isPlainObject(decoded) ||
    Object.keys(decoded).length !== 3 ||
    decoded.v !== 1 ||
    !isUuid(decoded.id) ||
    !Object.prototype.hasOwnProperty.call(decoded, 'sortValue')
  ) {
    throw validationError('cursor is invalid.', { field: 'cursor' });
  }

  if (sort === 'newest') {
    if (typeof decoded.sortValue !== 'string' || Number.isNaN(Date.parse(decoded.sortValue))) {
      throw validationError('cursor is invalid.', { field: 'cursor' });
    }
  } else if (typeof decoded.sortValue !== 'number' || !Number.isFinite(decoded.sortValue)) {
    throw validationError('cursor is invalid.', { field: 'cursor' });
  }

  return { sortValue: decoded.sortValue, id: decoded.id };
}

function encodeIdCursor(id) {
  return Buffer.from(JSON.stringify({ id })).toString('base64url');
}

function decodeIdCursor(raw) {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(raw)) throw validationError('Invalid cursor.');
  try {
    const decoded = Buffer.from(raw, 'base64url');
    const cursor = JSON.parse(decoded.toString('utf8'));
    if (decoded.toString('base64url') !== raw || !isPlainObject(cursor) ||
        Object.keys(cursor).length !== 1 || !isUuid(cursor.id)) {
      throw new Error('Invalid cursor');
    }
    return cursor.id;
  } catch {
    throw validationError('Invalid cursor.');
  }
}

function pageById(rows, limit, serialize) {
  const page = rows.slice(0, limit);
  return {
    data: page.map(serialize),
    nextCursor: rows.length > limit ? encodeIdCursor(page[page.length - 1].id) : null,
  };
}

module.exports = { encodeCursor, decodeCursor, decodeIdCursor, pageById };
