const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateCreateListing,
  validateUpdateListing,
  parseListingQuery,
  encodeCursor,
  decodeCursor,
  validateImageUpload,
  validateReorderImages,
} = require('../src/modules/listings/validation');
const { isModerationBlocked } = require('../src/lib/rekognition');
const { standardizeLabels } = require('../src/modules/listings/labels');

const validListing = {
  title: '2-bedroom apartment near the river',
  description: 'Bright corner unit with balcony.',
  propertyType: 'apartment',
  priceAmount: 250000,
  currency: 'USD',
  bedrooms: 2,
  bathrooms: 1.5,
  areaSqm: 78,
  address: {
    line1: '12 Nguyen Van Huong',
    city: 'District 2',
    state: 'Ho Chi Minh City',
    postalCode: '700000',
    country: 'VN',
  },
  lat: 10.7876,
  lng: 106.7342,
};

test('validateCreateListing accepts a valid listing and rejects unknown fields', () => {
  const parsed = validateCreateListing(validListing);
  assert.equal(parsed.title, validListing.title);
  assert.equal(parsed.address.country, 'VN');
  assert.equal(parsed.lat, 10.7876);

  assert.throws(
    () => validateCreateListing({ ...validListing, status: 'published' }),
    /Unknown field/,
  );
  assert.throws(
    () => validateCreateListing({ ...validListing, priceAmount: 0 }),
    /priceAmount/,
  );
  assert.throws(
    () => validateCreateListing({ ...validListing, propertyType: 'boat' }),
    /propertyType/,
  );
  assert.throws(
    () => validateCreateListing({ ...validListing, address: { city: 'X' } }),
    /address\.country/,
  );
});

test('validateUpdateListing rejects status and accepts partial updates', () => {
  assert.throws(() => validateUpdateListing({ status: 'published' }), /status cannot be set/);
  assert.throws(() => validateUpdateListing({}), /At least one field/);
  assert.throws(() => validateUpdateListing({ lat: 10 }), /lat and lng/);

  const parsed = validateUpdateListing({
    title: 'Updated title value',
    address: { city: 'District 1', country: 'VN' },
    lng: 106.7,
    lat: 10.7,
  });
  assert.equal(parsed.title, 'Updated title value');
  assert.deepEqual(parsed.address, { city: 'District 1', country: 'VN' });
  assert.equal(parsed.lng, 106.7);
});

test('parseListingQuery validates filters, geo combinations, sort, and limits', () => {
  const defaults = parseListingQuery({});
  assert.equal(defaults.sort, 'relevance');
  assert.equal(defaults.limit, 20);

  const parsed = parseListingQuery({
    q: '  river ',
    lat: '10.78',
    lng: '106.7',
    radiusKm: '5',
    minPrice: '100000',
    maxPrice: '400000',
    currency: 'USD',
    propertyType: 'apartment,house',
    sort: 'price_asc',
    limit: '10',
  });
  assert.equal(parsed.q, 'river');
  assert.deepEqual(parsed.propertyTypes, ['apartment', 'house']);
  assert.equal(parsed.limit, 10);

  assert.throws(() => parseListingQuery({ lat: '10' }), /provided together/);
  assert.throws(
    () => parseListingQuery({ lat: '10', lng: '106', radiusKm: '5', bbox: '1,1,2,2' }),
    /bbox cannot be combined/,
  );
  assert.throws(() => parseListingQuery({ minPrice: '10' }), /currency is required/);
  assert.throws(() => parseListingQuery({ sort: 'distance' }), /requires lat and lng/);
  assert.throws(() => parseListingQuery({ sort: 'invalid' }), /sort must be one of/);
  assert.throws(() => parseListingQuery({ limit: '101' }), /limit must be at most 100/);
  assert.throws(() => parseListingQuery({ unexpected: 'x' }), /Unknown field/);
});

test('cursor round-trips for each supported sort value type', () => {
  const id = '0192f3a4-5b6c-7d8e-9f01-23456789abcd';
  const priceCursor = encodeCursor(250000, id);
  assert.deepEqual(decodeCursor(priceCursor, 'price_asc'), { sortValue: 250000, id });

  const newestValue = '2026-12-01T08:00:00.000Z';
  const newestCursor = encodeCursor(newestValue, id);
  assert.deepEqual(decodeCursor(newestCursor, 'newest'), { sortValue: newestValue, id });

  assert.throws(() => decodeCursor(priceCursor, 'newest'), /cursor is invalid/);
  assert.throws(() => decodeCursor('not-a-cursor!', 'price_asc'), /cursor is invalid/);
  assert.throws(
    () => decodeCursor(Buffer.from('{"v":1}').toString('base64url'), 'price_asc'),
    /cursor is invalid/,
  );
});

test('image upload and reorder validation enforce limits and uniqueness', () => {
  process.env.MAX_IMAGE_BYTES = '1024';
  const parsed = validateImageUpload({ contentType: 'image/png', sizeBytes: 512 });
  assert.equal(parsed.extension, 'png');
  assert.throws(
    () => validateImageUpload({ contentType: 'image/gif', sizeBytes: 10 }),
    /contentType/,
  );
  assert.throws(
    () => validateImageUpload({ contentType: 'image/png', sizeBytes: 2048 }),
    /sizeBytes/,
  );
  delete process.env.MAX_IMAGE_BYTES;

  assert.throws(() => validateImageUpload({ contentType: 'image/webp', sizeBytes: 10 }), /contentType/);
  process.env.MAX_IMAGE_BYTES = '15728640';
  assert.throws(() => validateImageUpload({ contentType: 'image/png', sizeBytes: 5242881 }), /sizeBytes/);
  delete process.env.MAX_IMAGE_BYTES;

  const imageId = '0192f3a4-5b6c-7d8e-9f01-23456789abce';
  assert.deepEqual(validateReorderImages({ imageIds: [imageId] }), [imageId]);
  assert.throws(() => validateReorderImages({ imageIds: [imageId, imageId] }), /duplicates/);
  assert.throws(() => validateReorderImages({ imageIds: ['bad'] }), /valid UUID/);
});

test('moderation helper blocks labels at or above the threshold', () => {
  assert.equal(isModerationBlocked([{ confidence: 80 }], 80), true);
  assert.equal(isModerationBlocked([{ confidence: 79.9 }], 80), false);
  assert.equal(isModerationBlocked([], 80), false);
});

test('listing type defaults and validates for create and update', () => {
  assert.equal(validateCreateListing(validListing).listingType, 'for_sale');
  assert.equal(
    validateCreateListing({ ...validListing, listingType: 'for_rent' }).listingType,
    'for_rent',
  );
  assert.throws(
    () => validateCreateListing({ ...validListing, listingType: 'lease' }),
    /listingType/,
  );
  assert.equal(validateUpdateListing({ listingType: 'transfer' }).listingType, 'transfer');
  assert.throws(() => validateUpdateListing({ listingType: 'lease' }), /listingType/);
});

test('standardizeLabels groups Rekognition labels into the listing taxonomy', () => {
  assert.deepEqual(
    standardizeLabels(['Couch', 'Bed', 'Furniture', 'Room', 'Bedroom', 'Loft', 'Bathroom']),
    {
      Property: ['Bed', 'Furniture'],
      Room: ['Room', 'Bedroom', 'Loft', 'Bathroom'],
    },
  );
  assert.deepEqual(standardizeLabels(['bed', 'unknown']), { Property: ['Bed'], Room: [] });
  assert.deepEqual(standardizeLabels(undefined), { Property: [], Room: [] });
});
