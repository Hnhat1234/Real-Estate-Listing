const { getPool, withTransaction } = require('../../lib/db');
const { notFoundError, conflictError } = require('../../lib/errors');
const { assertAdminAccess } = require('./service');

const LISTING_COLUMNS = `id, owner_id, title, description, property_type, status,
  price_amount, currency, area_sqm, city, country, created_at, updated_at, published_at`;

function serializeListing(row) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    description: row.description,
    propertyType: row.property_type,
    status: row.status,
    priceAmount: Number(row.price_amount),
    currency: row.currency,
    areaSqm: row.area_sqm == null ? null : Number(row.area_sqm),
    city: row.city,
    country: row.country,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    publishedAt: row.published_at == null ? null : new Date(row.published_at).toISOString(),
  };
}

async function listListings(query) {
  const conditions = ['deleted_at IS NULL'];
  const params = [];
  function add(value) {
    params.push(value);
    return `$${params.length}`;
  }
  if (query.q) {
    conditions.push(`strpos(lower(concat_ws(' ', title, description, address_line1, city)), ${add(query.q.toLowerCase())}) > 0`);
  }
  if (query.ownerId) conditions.push(`owner_id = ${add(query.ownerId)}::uuid`);
  if (query.status) conditions.push(`status = ${add(query.status)}`);
  if (query.before) conditions.push(`id < ${add(query.before)}::uuid`);
  const limit = add(query.limit + 1);
  const { rows } = await getPool().query(
    `SELECT ${LISTING_COLUMNS} FROM listings
     WHERE ${conditions.join(' AND ')} ORDER BY id DESC LIMIT ${limit}`, params,
  );
  const page = rows.slice(0, query.limit);
  const nextCursor = rows.length > query.limit
    ? Buffer.from(JSON.stringify({ id: page[page.length - 1].id })).toString('base64url')
    : null;
  return { data: page.map(serializeListing), nextCursor };
}

async function transitionListing(actor, id, reason, requestId, from, to) {
  return withTransaction(async (client) => {
    // Hold the actor's access stable until the listing change and audit commit.
    const actorResult = await client.query(
      'SELECT role, status, token_version FROM users WHERE id = $1 FOR SHARE', [actor.id],
    );
    assertAdminAccess(actorResult.rows[0], actor);
    const { rows } = await client.query(
      `SELECT ${LISTING_COLUMNS} FROM listings WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id],
    );
    if (!rows[0]) throw notFoundError('LISTING_NOT_FOUND', 'Listing not found.');
    if (rows[0].status !== from) {
      throw conflictError('INVALID_STATE_TRANSITION', `Only ${from} listings can transition to ${to}.`);
    }
    const updated = await client.query(
      `UPDATE listings SET status = $2, updated_at = now() WHERE id = $1 RETURNING ${LISTING_COLUMNS}`, [id, to],
    );
    await client.query(
      `INSERT INTO listing_admin_audit (actor_id, listing_id, previous_status, new_status, reason, request_id)
       VALUES ($1, $2, $3, $4, $5, $6)`, [actor.id, id, from, to, reason, requestId],
    );
    return serializeListing(updated.rows[0]);
  });
}

const archiveListing = (actor, id, reason, requestId) =>
  transitionListing(actor, id, reason, requestId, 'published', 'archived');
const unarchiveListing = (actor, id, reason, requestId) =>
  transitionListing(actor, id, reason, requestId, 'archived', 'draft');

module.exports = { listListings, archiveListing, unarchiveListing };
