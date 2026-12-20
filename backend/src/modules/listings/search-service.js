const { getPool } = require('../../lib/db');
const { encodeCursor, decodeCursor } = require('../../lib/pagination');
const { LISTING_COLUMNS } = require('./repository');
const { serializeSummaryWithMedia } = require('./serializers');

function buildSearchFilters(query) {
  const conditions = ["l.status = 'published'", 'l.deleted_at IS NULL'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  let qParam = null;
  if (query.q) {
    qParam = add(query.q);
    conditions.push(`l.search_doc @@ websearch_to_tsquery('simple', ${qParam})`);
  }

  let geoPointSql = null;
  if (query.lat !== undefined && query.lng !== undefined) {
    const lngParam = add(query.lng);
    const latParam = add(query.lat);
    geoPointSql = `ST_SetSRID(ST_MakePoint(${lngParam}, ${latParam}), 4326)::geography`;
    const radiusParam = add(query.radiusKm * 1000);
    conditions.push(`ST_DWithin(l.location, ${geoPointSql}, ${radiusParam})`);
  }

  if (query.bbox) {
    const minLng = add(query.bbox.minLng);
    const minLat = add(query.bbox.minLat);
    const maxLng = add(query.bbox.maxLng);
    const maxLat = add(query.bbox.maxLat);
    conditions.push(
      `l.location && ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326)::geography`,
    );
  }

  if (query.minPrice !== undefined) {
    conditions.push(`l.price_amount >= ${add(query.minPrice)}::numeric`);
  }
  if (query.maxPrice !== undefined) {
    conditions.push(`l.price_amount <= ${add(query.maxPrice)}::numeric`);
  }
  if (query.currency !== undefined) {
    conditions.push(`l.currency = ${add(query.currency)}`);
  }
  if (query.bedrooms !== undefined) {
    conditions.push(`l.bedrooms >= ${add(query.bedrooms)}`);
  }
  if (query.bathrooms !== undefined) {
    conditions.push(`l.bathrooms >= ${add(query.bathrooms)}::numeric`);
  }
  if (query.minArea !== undefined) {
    conditions.push(`l.area_sqm >= ${add(query.minArea)}::numeric`);
  }
  if (query.maxArea !== undefined) {
    conditions.push(`l.area_sqm <= ${add(query.maxArea)}::numeric`);
  }
  if (query.propertyTypes && query.propertyTypes.length > 0) {
    conditions.push(`l.property_type::text = ANY(${add(query.propertyTypes)}::text[])`);
  }

  return {
    conditions,
    params,
    geoPointSql,
    rankSql: qParam
      ? `ts_rank(l.search_doc, websearch_to_tsquery('simple', ${qParam}))`
      : '0::real',
  };
}

function searchSelectSql(filters) {
  const distanceSql = filters.geoPointSql
    ? `ST_Distance(l.location, ${filters.geoPointSql})`
    : 'NULL::double precision';

  return `
    SELECT ${LISTING_COLUMNS},
           -- Keep PostgreSQL microseconds; JavaScript Date only preserves milliseconds.
           to_char(l.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at_cursor,
           to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_cursor,
           ci.s3_key AS cover_s3_key,
           COALESCE(lbl.labels, ARRAY[]::text[]) AS labels,
           ${filters.rankSql} AS search_rank,
           ${distanceSql} AS distance_m
    FROM listings l
    LEFT JOIN LATERAL (
      SELECT li.id, li.s3_key
      FROM listing_images li
      WHERE li.listing_id = l.id AND li.status = 'ready'
      ORDER BY li.position ASC, li.created_at ASC
      LIMIT 1
    ) ci ON true
    LEFT JOIN LATERAL (
      SELECT array_agg(name ORDER BY confidence DESC) AS labels
      FROM (
        SELECT name, confidence
        FROM (
          SELECT DISTINCT ON (lower(il.name)) il.name, il.confidence
          FROM image_labels il
          WHERE il.image_id = ci.id
          ORDER BY lower(il.name), il.confidence DESC
        ) distinct_labels
        ORDER BY confidence DESC
        LIMIT 5
      ) top_labels
    ) lbl ON true
    WHERE ${filters.conditions.join(' AND ')}
  `;
}

function sortCursorValue(row, sort) {
  switch (sort) {
    case 'newest':
      return row.published_at_cursor;
    case 'price_asc':
    case 'price_desc':
      return Number(row.price_amount);
    case 'distance':
      return row.distance_m == null ? null : Number(row.distance_m);
    case 'relevance':
    default:
      return Number(row.search_rank ?? 0);
  }
}

async function listPublicListings(query) {
  const db = getPool();
  const filters = buildSearchFilters(query);
  const baseSelect = searchSelectSql(filters);

  const cursor = query.cursor ? decodeCursor(query.cursor, query.sort) : null;
  const params = [...filters.params];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  let orderBy;
  let cursorCondition = null;
  switch (query.sort) {
    case 'newest':
      orderBy = 'b.published_at DESC, b.id DESC';
      if (cursor) {
        cursorCondition = `(b.published_at, b.id) < (${addParam(cursor.sortValue)}::timestamptz, ${addParam(cursor.id)}::uuid)`;
      }
      break;
    case 'price_asc':
      orderBy = 'b.price_amount ASC, b.id ASC';
      if (cursor) {
        cursorCondition = `(b.price_amount, b.id) > (${addParam(cursor.sortValue)}::numeric, ${addParam(cursor.id)}::uuid)`;
      }
      break;
    case 'price_desc':
      orderBy = 'b.price_amount DESC, b.id DESC';
      if (cursor) {
        cursorCondition = `(b.price_amount, b.id) < (${addParam(cursor.sortValue)}::numeric, ${addParam(cursor.id)}::uuid)`;
      }
      break;
    case 'distance':
      orderBy = 'b.distance_m ASC, b.id ASC';
      if (cursor) {
        cursorCondition = `(b.distance_m, b.id) > (${addParam(cursor.sortValue)}::double precision, ${addParam(cursor.id)}::uuid)`;
      }
      break;
    case 'relevance':
    default:
      orderBy = 'b.search_rank DESC, b.id DESC';
      if (cursor) {
        cursorCondition = `(b.search_rank, b.id) < (${addParam(cursor.sortValue)}::real, ${addParam(cursor.id)}::uuid)`;
      }
      break;
  }

  let sql = `SELECT * FROM (${baseSelect}) AS b`;
  if (cursorCondition) sql += ` WHERE ${cursorCondition}`;
  sql += ` ORDER BY ${orderBy} LIMIT ${addParam(query.limit + 1)}`;

  const countPromise = !query.cursor
    ? db.query(
        `SELECT count(*)::int AS count FROM listings l WHERE ${filters.conditions.join(' AND ')}`,
        filters.params,
      )
    : Promise.resolve(null);

  const [rowsResult, countResult] = await Promise.all([
    db.query(sql, params),
    countPromise,
  ]);

  const rows = rowsResult.rows;
  const page = rows.length > query.limit ? rows.slice(0, query.limit) : rows;
  const data = await Promise.all(page.map(serializeSummaryWithMedia));

  let nextCursor = null;
  if (rows.length > query.limit && page.length > 0) {
    const last = page[page.length - 1];
    const sortValue = sortCursorValue(last, query.sort);
    if (sortValue !== null) {
      nextCursor = encodeCursor(sortValue, last.id);
    }
  }

  let total = null;
  if (!query.cursor && countResult) {
    const count = countResult.rows[0]?.count ?? 0;
    total = count <= 1000 ? count : null;
  }

  return { data, nextCursor, total };
}

async function listMyListings(user, query) {
  const db = getPool();
  const cursor = query.cursor ? decodeCursor(query.cursor, 'newest') : null;
  const params = [user.id];
  const conditions = ['l.owner_id = $1', 'l.deleted_at IS NULL'];

  if (cursor) {
    params.push(cursor.sortValue, cursor.id);
    conditions.push(`(l.created_at, l.id) < ($2::timestamptz, $3::uuid)`);
  }
  params.push(query.limit + 1);
  const limitParam = `$${params.length}`;

  const { rows } = await db.query(
    `SELECT * FROM (${searchSelectSql({ conditions, rankSql: '0::real' })}) AS b
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT ${limitParam}`,
    params,
  );

  const page = rows.length > query.limit ? rows.slice(0, query.limit) : rows;
  const data = await Promise.all(page.map(serializeSummaryWithMedia));
  let nextCursor = null;
  if (rows.length > query.limit && page.length > 0) {
    const last = page[page.length - 1];
    nextCursor = encodeCursor(last.created_at_cursor, last.id);
  }
  return { data, nextCursor };
}

module.exports = { listPublicListings, listMyListings };
