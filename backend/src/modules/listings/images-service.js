const { getConfig } = require('../../lib/config');
const { getPool, withTransaction } = require('../../lib/db');
const { forbiddenError, notFoundError, validationError } = require('../../lib/errors');
const { processImage, isMissingObject } = require('../../lib/image-processing');
const { stickyValue } = require('../../lib/image-request');
const s3 = require('../../lib/s3');
const { uuidv7 } = require('../../lib/tokens');
const { getListingRowForOwner } = require('./repository');
const { serializeImage } = require('./serializers');

async function loadListingImages(db, listingId, includePrivate = true) {
  const { rows } = await db.query(
    `SELECT li.id, li.s3_key, li.status, li.width, li.height, li.moderation_reason,
            COALESCE(
              json_agg(
                json_build_object('name', il.name, 'confidence', il.confidence)
                ORDER BY il.confidence DESC
              ) FILTER (WHERE il.id IS NOT NULL),
              '[]'::json
            ) AS labels
     FROM listing_images li
     LEFT JOIN image_labels il ON il.image_id = li.id
     WHERE li.listing_id = $1 AND ($2::boolean OR li.status = 'ready')
     GROUP BY li.id
     ORDER BY li.position ASC, li.created_at ASC`,
    [listingId, includePrivate],
  );

  return Promise.all(
    rows.map(async (row) => {
      const image = serializeImage(row);
      if (!includePrivate) delete image.moderationReason;
      image.url = row.status === 'ready' ? await s3.resolveMediaUrl(row.s3_key) : null;
      return image;
    }),
  );
}

async function createPendingImage(client, listingId, data) {
  const { media } = getConfig();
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

  const imageId = stickyValue('imageId', uuidv7);
  const s3Key = `listings/${listingId}/${imageId}.${data.extension}`;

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

  return { imageId, s3Key };
}

async function createImageUpload(user, listingId, data) {
  const { media } = getConfig();
  return withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });

    const { imageId, s3Key } = await createPendingImage(client, listingId, data);
    const uploadUrl = await s3.presignPutUrl({
      key: s3Key,
      contentType: data.contentType,
      sizeBytes: data.sizeBytes,
      expiresIn: media.uploadExpiresSeconds,
    });

    return {
      imageId,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': data.contentType },
      expiresAt: new Date(Date.now() + media.uploadExpiresSeconds * 1000).toISOString(),
    };
  });
}

async function createImageDirectUpload(user, listingId, data) {
  return withTransaction(async (client) => {
    await getListingRowForOwner(client, listingId, user.id, { lock: true });

    const { imageId, s3Key } = await createPendingImage(client, listingId, data);
    await s3.putObject({
      key: s3Key,
      contentType: data.contentType,
      sizeBytes: data.sizeBytes,
      bytes: data.bytes,
    });

    return { imageId, status: 'pending' };
  });
}

async function getImageRowById(db, imageId) {
  const { rows } = await db.query(
    `SELECT id, listing_id, s3_key, status, width, height, content_type, size_bytes, moderation_reason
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
  image.url = row.status === 'ready' ? await s3.resolveMediaUrl(row.s3_key) : null;
  return image;
}

async function processImageRow(imageRow) {
  return processImage(imageRow.id, imageRow.processing_version);
}

async function processS3ObjectKey(s3Key) {
  const db = getPool();
  const { rows } = await db.query(
    `SELECT id, listing_id, s3_key, status, content_type, processing_version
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
    `SELECT id, listing_id, s3_key, status, content_type, processing_version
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
      await s3.headObject(row.s3_key);
    } catch (err) {
      if (isMissingObject(err)) {
        throw notFoundError('IMAGE_NOT_FOUND', 'Image upload not found.');
      }
      throw err;
    }
    await processImage(row.id, row.processing_version);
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
      await s3.deleteObject(row.s3_key);
    } catch (err) {
      if (!isMissingObject(err)) throw err;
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
  loadListingImages,
  createImageUpload,
  createImageDirectUpload,
  processImageRow,
  processS3ObjectKey,
  completeImageUpload,
  deleteListingImage,
  reorderListingImages,
};
