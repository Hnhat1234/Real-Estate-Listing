const { getConfig } = require('../../lib/config');
const { getPool, withTransaction } = require('../../lib/db');
const {
  conflictError,
  forbiddenError,
  notFoundError,
  validationError,
} = require('../../lib/errors');
const {
  headObject,
  getObjectBytes,
  deleteObject,
  presignPutUrl,
  resolveMediaUrl,
} = require('../../lib/s3');
const { analyzeImage } = require('../../lib/rekognition');
const { uuidv7 } = require('../../lib/tokens');
const {
  CONTENT_TYPE_EXTENSIONS,
  decodeCursor,
  encodeCursor,
} = require('./validation');

const LISTING_COLUMNS = `
  l.id, l.owner_id, l.title, l.description, l.property_type, l.status,
  l.price_amount, l.currency, l.bedrooms, l.bathrooms, l.area_sqm,
  l.address_line1, l.city, l.state, l.postal_code, l.country,
  ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng,
  l.published_at, l.created_at, l.updated_at, l.deleted_at
`;

function toIso(value) {
  return value == null ? null : new Date(value).toISOString();
}

function toNumberOrNull(value) {
  return value == null ? null : Number(value);
}

function serializeSummaryAddress(row) {
  return {
    city: row.city,
    state: row.state ?? null,
    country: row.country,
  };
}

function serializeFullAddress(row) {
  return {
    line1: row.address_line1 ?? null,
    city: row.city,
    state: row.state ?? null,
    postalCode: row.postal_code ?? null,
    country: row.country,
  };
}

function serializeSummary(row) {
  const summary = {
    id: row.id,
    title: row.title,
    propertyType: row.property_type,
    status: row.status,
    priceAmount: Number(row.price_amount),
    currency: row.currency,
    bedrooms: row.bedrooms ?? null,
    bathrooms: toNumberOrNull(row.bathrooms),
    areaSqm: toNumberOrNull(row.area_sqm),
    address: serializeSummaryAddress(row),
    location: { lat: Number(row.lat), lng: Number(row.lng) },
    coverImageUrl: null,
    labels: Array.isArray(row.labels) ? row.labels : [],
    publishedAt: toIso(row.published_at),
  };
  if (row.distance_m != null) {
    summary.distanceMeters = Number(row.distance_m);
  }
  return summary;
}

async function serializeSummaryWithMedia(row) {
  const summary = serializeSummary(row);
  summary.coverImageUrl = await resolveMediaUrl(row.cover_s3_key);
  return summary;
}

function serializeImage(row) {
  const labels = Array.isArray(row.labels)
    ? row.labels.map((label) => ({
        name: label.name,
        confidence: Number(label.confidence),
      }))
    : [];
  return {
    id: row.id,
    url: row.url ?? null,
    status: row.status,
    width: row.width ?? null,
    height: row.height ?? null,
    labels,
  };
}

function serializeDetail(row, images) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    description: row.description ?? null,
    propertyType: row.property_type,
    status: row.status,
    priceAmount: Number(row.price_amount),
    currency: row.currency,
    bedrooms: row.bedrooms ?? null,
    bathrooms: toNumberOrNull(row.bathrooms),
    areaSqm: toNumberOrNull(row.area_sqm),
    address: serializeFullAddress(row),
    location: { lat: Number(row.lat), lng: Number(row.lng) },
    publishedAt: toIso(row.published_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    images,
  };
}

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

async function loadListingImages(db, listingId) {
  const { rows } = await db.query(
    `SELECT li.id, li.s3_key, li.status, li.width, li.height,
            COALESCE(
              json_agg(
                json_build_object('name', il.name, 'confidence', il.confidence)
                ORDER BY il.confidence DESC
              ) FILTER (WHERE il.id IS NOT NULL),
              '[]'::json
            ) AS labels
     FROM listing_images li
     LEFT JOIN image_labels il ON il.image_id = li.id
     WHERE li.listing_id = $1
     GROUP BY li.id
     ORDER BY li.position ASC, li.created_at ASC`,
    [listingId],
  );

  return Promise.all(
    rows.map(async (row) => {
      const image = serializeImage(row);
      image.url = await resolveMediaUrl(row.s3_key);
      return image;
    }),
  );
}

async function buildListingDetail(db, row) {
  const images = await loadListingImages(db, row.id);
  return serializeDetail(row, images);
}

async function createListing(user, data) {
  const listingId = uuidv7();
  return withTransaction(async (client) => {
    await client.query(
      `INSERT INTO listings (
         id, owner_id, title, description, property_type, status,
         price_amount, currency, bedrooms, bathrooms, area_sqm,
         address_line1, city, state, postal_code, country, location
       )
       VALUES (
         $1, $2, $3, $4, $5, 'draft',
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15,
         ST_SetSRID(ST_MakePoint($16, $17), 4326)::geography
       )`,
      [
        listingId,
        user.id,
        data.title,
        data.description,
        data.propertyType,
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
  return buildListingDetail(db, row);
}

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
    SELECT l.id, l.owner_id, l.title, l.description, l.property_type, l.status,
           l.price_amount, l.currency, l.bedrooms, l.bathrooms, l.area_sqm,
           l.address_line1, l.city, l.state, l.postal_code, l.country,
           ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng,
           l.published_at, l.created_at, l.updated_at,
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
      return row.published_at ? new Date(row.published_at).toISOString() : null;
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

function serializeMyListingSummary(row) {
  return serializeSummaryWithMedia(row);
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
    `SELECT * FROM (
       SELECT l.id, l.owner_id, l.title, l.description, l.property_type, l.status,
              l.price_amount, l.currency, l.bedrooms, l.bathrooms, l.area_sqm,
              l.address_line1, l.city, l.state, l.postal_code, l.country,
              ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng,
              l.published_at, l.created_at, l.updated_at,
              ci.s3_key AS cover_s3_key,
              COALESCE(lbl.labels, ARRAY[]::text[]) AS labels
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
       WHERE ${conditions.join(' AND ')}
     ) AS b
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT ${limitParam}`,
    params,
  );

  const page = rows.length > query.limit ? rows.slice(0, query.limit) : rows;
  const data = await Promise.all(page.map(serializeMyListingSummary));
  let nextCursor = null;
  if (rows.length > query.limit && page.length > 0) {
    const last = page[page.length - 1];
    nextCursor = encodeCursor(new Date(last.created_at).toISOString(), last.id);
  }
  return { data, nextCursor };
}

async function createImageUpload(user, listingId, data) {
  const { media } = getConfig();
  return withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });

    const countResult = await client.query(
      `SELECT count(*)::int AS count FROM listing_images WHERE listing_id = $1`,
      [listingId],
    );
    if ((countResult.rows[0]?.count ?? 0) >= media.maxImagesPerListing) {
      throw forbiddenError(
        'IMAGE_LIMIT_REACHED',
        'Listing has reached the maximum number of images.',
      );
    }

    const positionResult = await client.query(
      `SELECT COALESCE(MAX(position) + 1, 0)::int AS position
       FROM listing_images
       WHERE listing_id = $1`,
      [listingId],
    );

    const imageId = uuidv7();
    const s3Key = `listings/${listingId}/${imageId}.${data.extension}`;
    const uploadUrl = await presignPutUrl({
      key: s3Key,
      contentType: data.contentType,
      sizeBytes: data.sizeBytes,
      expiresIn: media.uploadExpiresSeconds,
    });

    await client.query(
      `INSERT INTO listing_images (id, listing_id, s3_key, position, status, content_type, size_bytes)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6)`,
      [
        imageId,
        listingId,
        s3Key,
        positionResult.rows[0]?.position ?? 0,
        data.contentType,
        data.sizeBytes,
      ],
    );

    return {
      imageId,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': data.contentType },
      expiresAt: new Date(Date.now() + media.uploadExpiresSeconds * 1000).toISOString(),
    };
  });
}

function isMissingObjectError(err) {
  return Boolean(
    err &&
      (err.$metadata?.httpStatusCode === 404 ||
        err.name === 'NotFound' ||
        err.name === 'NoSuchKey'),
  );
}

async function getImageRowById(db, imageId) {
  const { rows } = await db.query(
    `SELECT id, listing_id, s3_key, status, width, height, content_type, size_bytes
     FROM listing_images
     WHERE id = $1`,
    [imageId],
  );
  return rows[0] || null;
}

async function buildImageResponse(db, imageId) {
  const row = await getImageRowById(db, imageId);
  if (!row) throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
  const labelsResult = await db.query(
    `SELECT name, confidence FROM image_labels WHERE image_id = $1 ORDER BY confidence DESC`,
    [imageId],
  );
  const image = serializeImage({ ...row, labels: labelsResult.rows });
  image.url = await resolveMediaUrl(row.s3_key);
  return image;
}

async function processImageRow(imageRow) {
  const db = getPool();
  const { media } = getConfig();
  const object = await getObjectBytes(imageRow.s3_key);
  const effectiveType = (object.contentType || imageRow.content_type || '').split(';')[0].trim();

  if (
    !Object.prototype.hasOwnProperty.call(CONTENT_TYPE_EXTENSIONS, effectiveType) ||
    object.contentLength > media.maxImageBytes
  ) {
    await deleteObject(imageRow.s3_key);
    await db.query(
      `UPDATE listing_images SET status = 'rejected', processed_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [imageRow.id],
    );
    return { status: 'rejected' };
  }

  const analysis = await analyzeImage(object.bytes);
  if (analysis.blocked) {
    await deleteObject(imageRow.s3_key);
    await db.query(
      `UPDATE listing_images SET status = 'rejected', processed_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [imageRow.id],
    );
    return { status: 'rejected' };
  }

  await withTransaction(async (client) => {
    for (const label of analysis.labels) {
      await client.query(
        `INSERT INTO image_labels (image_id, name, confidence, parent_name, taxonomy_level)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (image_id, name) DO UPDATE
         SET confidence = EXCLUDED.confidence,
             parent_name = EXCLUDED.parent_name,
             taxonomy_level = EXCLUDED.taxonomy_level`,
        [
          imageRow.id,
          label.name,
          label.confidence,
          label.parentName,
          label.taxonomyLevel,
        ],
      );
    }
    await client.query(
      `UPDATE listing_images SET status = 'ready', processed_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [imageRow.id],
    );
  });

  return { status: 'ready' };
}

async function processS3ObjectKey(s3Key) {
  const db = getPool();
  const { rows } = await db.query(
    `SELECT id, listing_id, s3_key, status, content_type
     FROM listing_images
     WHERE s3_key = $1`,
    [s3Key],
  );
  const row = rows[0];
  if (!row) return { found: false };
  if (row.status !== 'pending') {
    return { found: true, imageId: row.id, status: row.status };
  }
  const result = await processImageRow(row);
  return { found: true, imageId: row.id, status: result.status };
}

async function completeImageUpload(user, listingId, imageId) {
  const db = getPool();
  await getListingRowForOwner(db, listingId, user.id);

  const imageRow = await db.query(
    `SELECT id, listing_id, s3_key, status, content_type
     FROM listing_images
     WHERE id = $1 AND listing_id = $2`,
    [imageId, listingId],
  );
  const row = imageRow.rows[0];
  if (!row) {
    throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
  }

  if (row.status === 'pending') {
    try {
      await headObject(row.s3_key);
    } catch (err) {
      if (isMissingObjectError(err)) {
        throw notFoundError('IMAGE_NOT_FOUND', 'Image upload not found.');
      }
      throw err;
    }
    await processImageRow(row);
  }

  return buildImageResponse(db, imageId);
}

async function deleteListingImage(user, listingId, imageId) {
  await withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });
    const { rows } = await client.query(
      `SELECT id, s3_key FROM listing_images
       WHERE id = $1 AND listing_id = $2
       FOR UPDATE`,
      [imageId, listingId],
    );
    const row = rows[0];
    if (!row) {
      throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
    }

    try {
      await deleteObject(row.s3_key);
    } catch (err) {
      if (!isMissingObjectError(err)) throw err;
    }
    await client.query('DELETE FROM listing_images WHERE id = $1', [imageId]);
  });
}

async function reorderListingImages(user, listingId, imageIds) {
  await withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });
    const { rows } = await client.query(
      `SELECT id FROM listing_images WHERE listing_id = $1`,
      [listingId],
    );
    const existingIds = new Set(rows.map((row) => row.id));
    for (const imageId of imageIds) {
      if (!existingIds.has(imageId)) {
        throw validationError('imageIds must reference only images of this listing.', {
          field: 'imageIds',
        });
      }
    }

    for (let index = 0; index < imageIds.length; index += 1) {
      await client.query(
        `UPDATE listing_images
         SET position = $1
         WHERE id = $2 AND listing_id = $3`,
        [index, imageIds[index], listingId],
      );
    }
  });

  return { imageIds };
}

module.exports = {
  createListing,
  updateListing,
  deleteListing,
  publishListing,
  archiveListing,
  getListingDetail,
  listPublicListings,
  listMyListings,
  createImageUpload,
  completeImageUpload,
  deleteListingImage,
  reorderListingImages,
  processImageRow,
  processS3ObjectKey,
};
