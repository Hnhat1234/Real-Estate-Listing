const { getPool, withTransaction } = require('../../lib/db');
const { conflictError, notFoundError } = require('../../lib/errors');
const { uuidv7 } = require('../../lib/tokens');
const { getListingRowById, getListingRowForOwner } = require('./repository');
const { serializeDetail } = require('./serializers');
const { loadListingImages } = require('./images-service');

async function createListing(user, data) {
  const listingId = uuidv7();
  return withTransaction(async (client) => {
    await client.query(
      `INSERT INTO listings (
         id, owner_id, title, description, property_type, listing_type, status,
         price_amount, currency, bedrooms, bathrooms, area_sqm,
         address_line1, city, state, postal_code, country, location
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, 'draft',
         $7, $8, $9, $10, $11,
         $12, $13, $14, $15, $16,
         ST_SetSRID(ST_MakePoint($17, $18), 4326)::geography
       )`,
      [
        listingId,
        user.id,
        data.title,
        data.description,
        data.propertyType,
        data.listingType,
        data.priceAmount,
        data.currency,
        data.bedrooms,
        data.bathrooms,
        data.areaSqm,
        data.address.line1 ?? null,
        data.address.city,
        data.address.state ?? null,
        data.address.postalCode ?? null,
        data.address.country,
        data.lng,
        data.lat,
      ],
    );
    const row = await getListingRowById(client, listingId);
    return serializeDetail(row, []);
  });
}

async function updateListing(user, listingId, data) {
  return withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });

    const sets = [];
    const params = [];
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (data.title !== undefined) sets.push(`title = ${add(data.title)}`);
    if (data.description !== undefined) sets.push(`description = ${add(data.description)}`);
    if (data.propertyType !== undefined) sets.push(`property_type = ${add(data.propertyType)}`);
    if (data.listingType !== undefined) sets.push(`listing_type = ${add(data.listingType)}`);
    if (data.priceAmount !== undefined) sets.push(`price_amount = ${add(data.priceAmount)}`);
    if (data.currency !== undefined) sets.push(`currency = ${add(data.currency)}`);
    if (data.bedrooms !== undefined) sets.push(`bedrooms = ${add(data.bedrooms)}`);
    if (data.bathrooms !== undefined) sets.push(`bathrooms = ${add(data.bathrooms)}`);
    if (data.areaSqm !== undefined) sets.push(`area_sqm = ${add(data.areaSqm)}`);
    if (data.address) {
      if (Object.prototype.hasOwnProperty.call(data.address, 'line1')) {
        sets.push(`address_line1 = ${add(data.address.line1)}`);
      }
      if (Object.prototype.hasOwnProperty.call(data.address, 'city')) {
        sets.push(`city = ${add(data.address.city)}`);
      }
      if (Object.prototype.hasOwnProperty.call(data.address, 'state')) {
        sets.push(`state = ${add(data.address.state)}`);
      }
      if (Object.prototype.hasOwnProperty.call(data.address, 'postalCode')) {
        sets.push(`postal_code = ${add(data.address.postalCode)}`);
      }
      if (Object.prototype.hasOwnProperty.call(data.address, 'country')) {
        sets.push(`country = ${add(data.address.country)}`);
      }
    }
    if (data.lat !== undefined && data.lng !== undefined) {
      const lngParam = add(data.lng);
      const latParam = add(data.lat);
      sets.push(
        `location = ST_SetSRID(ST_MakePoint(${lngParam}, ${latParam}), 4326)::geography`,
      );
    }

    sets.push('updated_at = now()');
    const idParam = add(listingId);
    await client.query(`UPDATE listings SET ${sets.join(', ')} WHERE id = ${idParam}`, params);

    const row = await getListingRowById(client, listingId);
    const images = await loadListingImages(client, listingId);
    return serializeDetail(row, images);
  });
}

async function deleteListing(user, listingId) {
  await withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });
    await client.query(
      `UPDATE listings
       SET deleted_at = now(), updated_at = now()
       WHERE id = $1`,
      [listingId],
    );
  });
}

function missingPublishFields(row, readyImageCount) {
  const missing = [];
  if (!row.title || row.title.trim().length < 5) missing.push('title');
  if (!row.property_type) missing.push('propertyType');
  if (!(Number(row.price_amount) > 0)) missing.push('priceAmount');
  if (!row.currency) missing.push('currency');
  if (!row.city) missing.push('address.city');
  if (!row.country) missing.push('address.country');
  if (row.lat == null || row.lng == null) missing.push('location');
  if (readyImageCount < 1) missing.push('image');
  return missing;
}

async function publishListing(user, listingId) {
  return withTransaction(async (client) => {
    const row = await getListingRowForOwner(client, listingId, user.id, { lock: true });

    if (row.status === 'published') {
      throw conflictError('ALREADY_PUBLISHED', 'Listing is already published.');
    }
    if (row.status !== 'draft') {
      throw conflictError('INVALID_STATE_TRANSITION', 'Only draft listings can be published.');
    }

    const imageCount = await client.query(
      `SELECT count(*)::int AS count
       FROM listing_images
       WHERE listing_id = $1 AND status = 'ready'`,
      [listingId],
    );
    const missing = missingPublishFields(row, imageCount.rows[0]?.count ?? 0);
    if (missing.length > 0) {
      throw conflictError(
        'INVALID_STATE_TRANSITION',
        'Listing is not ready to publish.',
        { missing },
      );
    }

    await client.query(
      `UPDATE listings
       SET status = 'published',
           published_at = COALESCE(published_at, now()),
           updated_at = now()
       WHERE id = $1`,
      [listingId],
    );

    const updated = await getListingRowById(client, listingId);
    const images = await loadListingImages(client, listingId);
    return serializeDetail(updated, images);
  });
}

async function archiveListing(user, listingId) {
  return withTransaction(async (client) => {
    const row = await getListingRowForOwner(client, listingId, user.id, { lock: true });
    if (row.status !== 'published') {
      throw conflictError('INVALID_STATE_TRANSITION', 'Only published listings can be archived.');
    }

    await client.query(
      `UPDATE listings
       SET status = 'archived', updated_at = now()
       WHERE id = $1`,
      [listingId],
    );

    const updated = await getListingRowById(client, listingId);
    const images = await loadListingImages(client, listingId);
    return serializeDetail(updated, images);
  });
}

async function getListingDetail(user, listingId) {
  const db = getPool();
  const row = await getListingRowById(db, listingId);
  if (!row || row.deleted_at) {
    throw notFoundError('LISTING_NOT_FOUND', 'Listing not found.');
  }
  const isOwner = Boolean(user && user.id === row.owner_id);
  const isAdmin = Boolean(user && user.role === 'admin');
  if (row.status !== 'published' && !isOwner && !isAdmin) {
    throw notFoundError('LISTING_NOT_FOUND', 'Listing not found.');
  }
  const images = await loadListingImages(db, row.id, isOwner || isAdmin);
  const ownerResult = await db.query(
    'SELECT id, email, display_name FROM users WHERE id = $1',
    [row.owner_id],
  );
  const owner = ownerResult.rows[0];
  const agent = owner
    ? { id: owner.id, displayName: owner.display_name ?? null, email: owner.email }
    : null;
  return { ...serializeDetail(row, images), agent };
}

module.exports = {
  createListing, updateListing, deleteListing, publishListing, archiveListing, getListingDetail,
};
