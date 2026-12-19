const { getConfig } = require('../../lib/config');
const { validationError } = require('../../lib/errors');

const PROPERTY_TYPES = ['apartment', 'house', 'land', 'office'];
const SORT_OPTIONS = ['relevance', 'newest', 'price_asc', 'price_desc', 'distance'];
const CONTENT_TYPE_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CREATE_FIELDS = [
  'title',
  'description',
  'propertyType',
  'priceAmount',
  'currency',
  'bedrooms',
  'bathrooms',
  'areaSqm',
  'address',
  'lat',
  'lng',
];
const ADDRESS_FIELDS = ['line1', 'city', 'state', 'postalCode', 'country'];
const LISTING_QUERY_FIELDS = [
  'q',
  'lat',
  'lng',
  'radiusKm',
  'bbox',
  'minPrice',
  'maxPrice',
  'currency',
  'bedrooms',
  'bathrooms',
  'minArea',
  'maxArea',
  'propertyType',
  'sort',
  'cursor',
  'limit',
];

function assertObject(value, message = 'Request body must be a JSON object.') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw validationError(message);
  }
}

function rejectUnknownFields(value, allowed) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw validationError(`Unknown field(s): ${unknown.join(', ')}.`);
  }
}

function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseNumber(value, field, { min, max, exclusiveMin, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw validationError(`${field} must be a number.`, { field });
  }
  if (integer && !Number.isInteger(value)) {
    throw validationError(`${field} must be an integer.`, { field });
  }
  if (exclusiveMin !== undefined && value <= exclusiveMin) {
    throw validationError(`${field} must be greater than ${exclusiveMin}.`, { field });
  }
  if (min !== undefined && value < min) {
    throw validationError(`${field} must be at least ${min}.`, { field });
  }
  if (max !== undefined && value > max) {
    throw validationError(`${field} must be at most ${max}.`, { field });
  }
  return value;
}

function validateMoney(value, field) {
  const number = parseNumber(value, field, { exclusiveMin: 0 });
  if (Math.abs(Math.round(number * 100) - number * 100) > 1e-6) {
    throw validationError(`${field} must have at most 2 decimal places.`, { field });
  }
  return number;
}

function validateString(value, field, { minLength = 1, maxLength } = {}) {
  if (typeof value !== 'string') {
    throw validationError(`${field} must be a string.`, { field });
  }
  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    throw validationError(`${field} must be at least ${minLength} characters.`, { field });
  }
  if (maxLength !== undefined && trimmed.length > maxLength) {
    throw validationError(`${field} must be at most ${maxLength} characters.`, { field });
  }
  return trimmed;
}

function validateAddress(value) {
  if (!isPlainObject(value)) {
    throw validationError('address must be an object.', { field: 'address' });
  }
  rejectUnknownFields(value, ADDRESS_FIELDS);

  const address = {};
  for (const field of ['line1', 'city', 'state', 'postalCode']) {
    if (value[field] !== undefined) {
      address[field] = validateString(value[field], `address.${field}`, { maxLength: 200 });
    }
  }
  if (value.city === undefined) {
    throw validationError('address.city is required.', { field: 'address.city' });
  }
  address.city = validateString(value.city, 'address.city', { maxLength: 200 });

  if (value.country === undefined) {
    throw validationError('address.country is required.', { field: 'address.country' });
  }
  if (typeof value.country !== 'string' || !/^[A-Z]{2}$/.test(value.country)) {
    throw validationError('address.country must be a 2-letter uppercase country code.', {
      field: 'address.country',
    });
  }
  address.country = value.country;

  return address;
}

function validateCreateListing(body) {
  assertObject(body);
  rejectUnknownFields(body, CREATE_FIELDS);

  if (body.title === undefined) throw validationError('title is required.', { field: 'title' });
  const title = validateString(body.title, 'title', { minLength: 5, maxLength: 200 });

  let description = null;
  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      throw validationError('description must be a string.', { field: 'description' });
    }
    if (body.description.length > 5000) {
      throw validationError('description must be at most 5000 characters.', {
        field: 'description',
      });
    }
    description = body.description;
  }

  if (typeof body.propertyType !== 'string' || !PROPERTY_TYPES.includes(body.propertyType)) {
    throw validationError(`propertyType must be one of: ${PROPERTY_TYPES.join(', ')}.`, {
      field: 'propertyType',
    });
  }

  if (body.priceAmount === undefined) {
    throw validationError('priceAmount is required.', { field: 'priceAmount' });
  }
  const priceAmount = validateMoney(body.priceAmount, 'priceAmount');

  if (typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency)) {
    throw validationError('currency must be a 3-letter uppercase currency code.', {
      field: 'currency',
    });
  }

  let bedrooms = null;
  if (body.bedrooms !== undefined) {
    bedrooms = parseNumber(body.bedrooms, 'bedrooms', { min: 0, max: 50, integer: true });
  }

  let bathrooms = null;
  if (body.bathrooms !== undefined) {
    bathrooms = parseNumber(body.bathrooms, 'bathrooms', { min: 0, max: 20 });
  }

  let areaSqm = null;
  if (body.areaSqm !== undefined) {
    areaSqm = parseNumber(body.areaSqm, 'areaSqm', { exclusiveMin: 0, max: 99999999.99 });
  }

  if (body.address === undefined) {
    throw validationError('address is required.', { field: 'address' });
  }
  const address = validateAddress(body.address);

  if (body.lat === undefined) throw validationError('lat is required.', { field: 'lat' });
  if (body.lng === undefined) throw validationError('lng is required.', { field: 'lng' });
  const lat = parseNumber(body.lat, 'lat', { min: -90, max: 90 });
  const lng = parseNumber(body.lng, 'lng', { min: -180, max: 180 });

  return {
    title,
    description,
    propertyType: body.propertyType,
    priceAmount,
    currency: body.currency,
    bedrooms,
    bathrooms,
    areaSqm,
    address,
    lat,
    lng,
  };
}

function validateUpdateListing(body) {
  assertObject(body);
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    throw validationError('status cannot be set directly. Use publish or archive.', {
      field: 'status',
    });
  }
  rejectUnknownFields(body, CREATE_FIELDS);
  if (Object.keys(body).length === 0) {
    throw validationError('At least one field must be provided.');
  }

  const data = {};
  if (body.title !== undefined) {
    data.title = validateString(body.title, 'title', { minLength: 5, maxLength: 200 });
  }
  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      throw validationError('description must be a string.', { field: 'description' });
    }
    if (body.description.length > 5000) {
      throw validationError('description must be at most 5000 characters.', {
        field: 'description',
      });
    }
    data.description = body.description;
  }
  if (body.propertyType !== undefined) {
    if (typeof body.propertyType !== 'string' || !PROPERTY_TYPES.includes(body.propertyType)) {
      throw validationError(`propertyType must be one of: ${PROPERTY_TYPES.join(', ')}.`, {
        field: 'propertyType',
      });
    }
    data.propertyType = body.propertyType;
  }
  if (body.priceAmount !== undefined) {
    data.priceAmount = validateMoney(body.priceAmount, 'priceAmount');
  }
  if (body.currency !== undefined) {
    if (typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency)) {
      throw validationError('currency must be a 3-letter uppercase currency code.', {
        field: 'currency',
      });
    }
    data.currency = body.currency;
  }
  if (body.bedrooms !== undefined) {
    data.bedrooms = parseNumber(body.bedrooms, 'bedrooms', {
      min: 0,
      max: 50,
      integer: true,
    });
  }
  if (body.bathrooms !== undefined) {
    data.bathrooms = parseNumber(body.bathrooms, 'bathrooms', { min: 0, max: 20 });
  }
  if (body.areaSqm !== undefined) {
    data.areaSqm = parseNumber(body.areaSqm, 'areaSqm', {
      exclusiveMin: 0,
      max: 99999999.99,
    });
  }
  if (body.address !== undefined) {
    data.address = validateAddress(body.address);
  }
  if (body.lat !== undefined) {
    data.lat = parseNumber(body.lat, 'lat', { min: -90, max: 90 });
  }
  if (body.lng !== undefined) {
    data.lng = parseNumber(body.lng, 'lng', { min: -180, max: 180 });
  }

  if ((data.lat === undefined) !== (data.lng === undefined)) {
    throw validationError('lat and lng must be provided together.', {
      field: data.lat === undefined ? 'lat' : 'lng',
    });
  }

  return data;
}

function getSingleQueryParam(query, name) {
  const value = query[name];
  if (Array.isArray(value)) {
    throw validationError(`${name} must be provided once.`, { field: name });
  }
  if (value !== undefined && typeof value !== 'string') {
    throw validationError(`${name} must be a string.`, { field: name });
  }
  return value;
}

function getNumberQueryParam(query, name, options = {}) {
  const raw = getSingleQueryParam(query, name);
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw validationError(`${name} must be a number.`, { field: name });
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    throw validationError(`${name} must be a number.`, { field: name });
  }
  if (options.integer && !Number.isInteger(value)) {
    throw validationError(`${name} must be an integer.`, { field: name });
  }
  if (options.min !== undefined && value < options.min) {
    throw validationError(`${name} must be at least ${options.min}.`, { field: name });
  }
  if (options.max !== undefined && value > options.max) {
    throw validationError(`${name} must be at most ${options.max}.`, { field: name });
  }
  return value;
}

function validatePropertyTypeQuery(query) {
  const raw = query.propertyType;
  if (raw === undefined) return undefined;
  const values = Array.isArray(raw) ? raw : [raw];
  const types = [];
  for (const value of values) {
    if (typeof value !== 'string') {
      throw validationError('propertyType must be a string or comma-separated string.', {
        field: 'propertyType',
      });
    }
    for (const part of value.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (!PROPERTY_TYPES.includes(trimmed)) {
        throw validationError(`propertyType must be one of: ${PROPERTY_TYPES.join(', ')}.`, {
          field: 'propertyType',
        });
      }
      if (!types.includes(trimmed)) types.push(trimmed);
    }
  }
  if (types.length === 0) {
    throw validationError('propertyType must include at least one valid type.', {
      field: 'propertyType',
    });
  }
  return types;
}

function parseBbox(raw) {
  if (typeof raw !== 'string') {
    throw validationError('bbox must be a comma-separated string.', { field: 'bbox' });
  }
  const parts = raw.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    throw validationError(
      'bbox must contain four numbers: minLng,minLat,maxLng,maxLat.',
      { field: 'bbox' },
    );
  }
  const [minLng, minLat, maxLng, maxLat] = parts;
  if (minLng < -180 || maxLng > 180 || minLat < -90 || maxLat > 90) {
    throw validationError('bbox coordinates are out of range.', { field: 'bbox' });
  }
  if (minLng >= maxLng || minLat >= maxLat) {
    throw validationError('bbox minimums must be less than maximums.', { field: 'bbox' });
  }
  return { minLng, minLat, maxLng, maxLat };
}

function parseListingQuery(query = {}) {
  if (!isPlainObject(query)) {
    throw validationError('Invalid query parameters.');
  }
  rejectUnknownFields(query, LISTING_QUERY_FIELDS);

  let q;
  const rawQ = getSingleQueryParam(query, 'q');
  if (rawQ !== undefined) {
    const trimmed = rawQ.trim();
    if (trimmed.length > 200) {
      throw validationError('q must be at most 200 characters.', { field: 'q' });
    }
    if (trimmed.length > 0) q = trimmed;
  }

  const lat = getNumberQueryParam(query, 'lat', { min: -90, max: 90 });
  const lng = getNumberQueryParam(query, 'lng', { min: -180, max: 180 });
  const radiusKm = getNumberQueryParam(query, 'radiusKm', { min: 0.5, max: 100 });
  const hasAnyGeo = lat !== undefined || lng !== undefined || radiusKm !== undefined;
  if (hasAnyGeo && (lat === undefined || lng === undefined || radiusKm === undefined)) {
    throw validationError('lat, lng, and radiusKm must be provided together.');
  }

  const rawBbox = getSingleQueryParam(query, 'bbox');
  let bbox;
  if (rawBbox !== undefined) {
    bbox = parseBbox(rawBbox);
    if (hasAnyGeo) {
      throw validationError('bbox cannot be combined with radiusKm.', { field: 'bbox' });
    }
  }

  const minPrice = getNumberQueryParam(query, 'minPrice', { min: 0 });
  const maxPrice = getNumberQueryParam(query, 'maxPrice', { min: 0 });
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw validationError('minPrice must be less than or equal to maxPrice.', {
      field: 'minPrice',
    });
  }

  const rawCurrency = getSingleQueryParam(query, 'currency');
  let currency;
  if (rawCurrency !== undefined) {
    if (!/^[A-Z]{3}$/.test(rawCurrency)) {
      throw validationError('currency must be a 3-letter uppercase currency code.', {
        field: 'currency',
      });
    }
    currency = rawCurrency;
  }
  if ((minPrice !== undefined || maxPrice !== undefined) && !currency) {
    throw validationError('currency is required when price filters are used.', {
      field: 'currency',
    });
  }

  const bedrooms = getNumberQueryParam(query, 'bedrooms', { min: 0, integer: true });
  const bathrooms = getNumberQueryParam(query, 'bathrooms', { min: 0 });
  const minArea = getNumberQueryParam(query, 'minArea', { min: 0 });
  const maxArea = getNumberQueryParam(query, 'maxArea', { min: 0 });
  if (minArea !== undefined && maxArea !== undefined && minArea > maxArea) {
    throw validationError('minArea must be less than or equal to maxArea.', {
      field: 'minArea',
    });
  }

  const propertyTypes = validatePropertyTypeQuery(query);

  const rawSort = getSingleQueryParam(query, 'sort');
  const sort = rawSort === undefined ? 'relevance' : rawSort;
  if (!SORT_OPTIONS.includes(sort)) {
    throw validationError(`sort must be one of: ${SORT_OPTIONS.join(', ')}.`, {
      field: 'sort',
    });
  }
  if (sort === 'distance' && (lat === undefined || lng === undefined)) {
    throw validationError('sort=distance requires lat and lng.', { field: 'sort' });
  }

  const rawCursor = getSingleQueryParam(query, 'cursor');
  let cursor;
  if (rawCursor !== undefined) {
    if (rawCursor.length === 0 || rawCursor.length > 512) {
      throw validationError('cursor is invalid.', { field: 'cursor' });
    }
    cursor = rawCursor;
  }

  const limit = getNumberQueryParam(query, 'limit', { min: 1, max: 100, integer: true }) ?? 20;

  return {
    q,
    lat,
    lng,
    radiusKm,
    bbox,
    minPrice,
    maxPrice,
    currency,
    bedrooms,
    bathrooms,
    minArea,
    maxArea,
    propertyTypes,
    sort,
    cursor,
    limit,
  };
}

function parseMyListingsQuery(query = {}) {
  if (!isPlainObject(query)) {
    throw validationError('Invalid query parameters.');
  }
  rejectUnknownFields(query, ['cursor', 'limit']);

  const rawCursor = getSingleQueryParam(query, 'cursor');
  let cursor;
  if (rawCursor !== undefined) {
    if (rawCursor.length === 0 || rawCursor.length > 512) {
      throw validationError('cursor is invalid.', { field: 'cursor' });
    }
    cursor = rawCursor;
  }
  const limit = getNumberQueryParam(query, 'limit', { min: 1, max: 100, integer: true }) ?? 20;
  return { cursor, limit };
}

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

function validateImageUpload(body) {
  assertObject(body);
  rejectUnknownFields(body, ['contentType', 'sizeBytes']);

  if (
    typeof body.contentType !== 'string' ||
    !Object.prototype.hasOwnProperty.call(CONTENT_TYPE_EXTENSIONS, body.contentType)
  ) {
    throw validationError(
      `contentType must be one of: ${Object.keys(CONTENT_TYPE_EXTENSIONS).join(', ')}.`,
      { field: 'contentType' },
    );
  }

  const { media } = getConfig();
  if (
    body.sizeBytes === undefined ||
    typeof body.sizeBytes !== 'number' ||
    !Number.isInteger(body.sizeBytes) ||
    body.sizeBytes < 1 ||
    body.sizeBytes > media.maxImageBytes
  ) {
    throw validationError(`sizeBytes must be an integer between 1 and ${media.maxImageBytes}.`, {
      field: 'sizeBytes',
    });
  }

  return {
    contentType: body.contentType,
    sizeBytes: body.sizeBytes,
    extension: CONTENT_TYPE_EXTENSIONS[body.contentType],
  };
}

function validateReorderImages(body) {
  assertObject(body);
  rejectUnknownFields(body, ['imageIds']);
  const { media } = getConfig();

  if (!Array.isArray(body.imageIds)) {
    throw validationError('imageIds must be an array.', { field: 'imageIds' });
  }
  if (body.imageIds.length < 1 || body.imageIds.length > media.maxImagesPerListing) {
    throw validationError(
      `imageIds must contain between 1 and ${media.maxImagesPerListing} items.`,
      { field: 'imageIds' },
    );
  }

  const seen = new Set();
  for (const id of body.imageIds) {
    if (!isUuid(id)) {
      throw validationError('imageIds must include only valid UUID values.', {
        field: 'imageIds',
      });
    }
    if (seen.has(id)) {
      throw validationError('imageIds must not contain duplicates.', { field: 'imageIds' });
    }
    seen.add(id);
  }

  return body.imageIds;
}

module.exports = {
  PROPERTY_TYPES,
  SORT_OPTIONS,
  CONTENT_TYPE_EXTENSIONS,
  UUID_PATTERN,
  isUuid,
  isPlainObject,
  validateCreateListing,
  validateUpdateListing,
  parseListingQuery,
  parseMyListingsQuery,
  encodeCursor,
  decodeCursor,
  validateImageUpload,
  validateReorderImages,
};
