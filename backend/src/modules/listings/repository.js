const { forbiddenError, notFoundError } = require('../../lib/errors');

const LISTING_COLUMNS = `
  l.id, l.owner_id, l.title, l.description, l.property_type, l.listing_type, l.status,
  l.price_amount, l.currency, l.bedrooms, l.bathrooms, l.area_sqm,
  l.address_line1, l.city, l.state, l.postal_code, l.country,
  ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng,
  l.published_at, l.created_at, l.updated_at, l.deleted_at
`;

async function getListingRowById(db, listingId) {
  const { rows } = await db.query(
    `SELECT ${LISTING_COLUMNS} FROM listings l WHERE l.id = $1`,
    [listingId],
  );
  return rows[0] || null;
}

async function getListingRowForOwner(db, listingId, ownerId, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${LISTING_COLUMNS} FROM listings l
     WHERE l.id = $1
     ${lock ? 'FOR UPDATE' : ''}`,
    [listingId],
  );
  const row = rows[0];
  if (!row || row.deleted_at) {
    throw notFoundError('LISTING_NOT_FOUND', 'Listing not found.');
  }
  if (row.owner_id !== ownerId) {
    throw forbiddenError('NOT_OWNER', 'You do not own this listing.');
  }
  return row;
}

module.exports = { LISTING_COLUMNS, getListingRowById, getListingRowForOwner };
