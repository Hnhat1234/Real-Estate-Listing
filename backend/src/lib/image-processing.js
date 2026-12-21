const { getPool, withTransaction } = require('./db');
const { getConfig } = require('./config');
const s3 = require('./s3');
const rekognition = require('./rekognition');
const { requestAnalysis } = require('./image-request');
const { isUuid } = require('./validation');

function isMissingObject(err) {
  return err?.$metadata?.httpStatusCode === 404 || ['NotFound', 'NoSuchKey'].includes(err?.name);
}

function validImageMetadata(object) {
  const type = (object.contentType || '').split(';')[0].trim();
  const limit = Math.min(getConfig().media.maxImageBytes, 5 * 1024 * 1024);
  return ['image/jpeg', 'image/png'].includes(type) &&
    Number.isFinite(object.contentLength) && object.contentLength > 0 && object.contentLength <= limit;
}

async function lockImage(client, imageId) {
  const lookup = await client.query('SELECT listing_id FROM listing_images WHERE id=$1', [imageId]);
  if (!lookup.rows[0]) return null;
  // Keep the same listing-before-image lock order as owner image mutations.
  const listing = await client.query(
    'SELECT id FROM listings WHERE id=$1 AND deleted_at IS NULL FOR SHARE', [lookup.rows[0].listing_id],
  );
  if (!listing.rows[0]) return null;
  const { rows } = await client.query('SELECT * FROM listing_images WHERE id=$1 FOR UPDATE', [imageId]);
  return rows[0] || null;
}

function canProcess(image, expectedVersion) {
  return image.status === 'pending' && !image.moderation_decision &&
    (!expectedVersion || image.processing_version === expectedVersion);
}

function skippedImage(image) {
  return { found: true, imageId: image.id, status: image.status, skipped: true };
}

async function analyzeSource(image) {
  const supplied = requestAnalysis(image);
  if (supplied) return imageResult(supplied);
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error('Image analysis must run in the public Lambda.');
  }
  let object;
  try {
    object = await s3.getObjectBytes(image.s3_key);
  } catch (err) {
    if (!isMissingObject(err)) throw err;
    return { labels: [], status: 'rejected', reason: 'Source image is missing' };
  }
  if (!validImageMetadata(object)) {
    return { object, labels: [], status: 'rejected', reason: 'Unsupported image format or size' };
  }
  return imageResult({ ...await rekognition.analyzeImage(object.bytes), metadata: object });
}

function imageResult({ metadata: object, blocked, labels, reason }) {
  if (typeof blocked !== 'boolean' || !Array.isArray(labels) || (!blocked && !object)) {
    throw new Error('Invalid image analysis result.');
  }
  if (object && !validImageMetadata(object)) {
    return { object, labels: [], status: 'rejected', reason: 'Unsupported image format or size' };
  }
  return {
    object,
    labels,
    status: blocked ? 'rejected' : 'ready',
    reason: blocked ? reason || 'Content moderation threshold exceeded' : null,
  };
}

async function processImage(imageId, expectedVersion) {
  const { rows } = await getPool().query(`SELECT i.* FROM listing_images i
    JOIN listings l ON l.id=i.listing_id WHERE i.id=$1 AND l.deleted_at IS NULL`, [imageId]);
  const snapshot = rows[0];
  if (!snapshot) return { found: false };
  if (!canProcess(snapshot, expectedVersion)) return skippedImage(snapshot);

  // Network calls must not hold a database connection or block manual review.
  return saveAnalysis(snapshot, await analyzeSource(snapshot));
}

async function saveAnalysis(snapshot, { object, labels, status, reason }) {
  const imageId = snapshot.id;
  return withTransaction(async (client) => {
    const image = await lockImage(client, imageId);
    if (!image) return { found: false };
    // A manual decision, new generation, or duplicate worker may have won meanwhile.
    if (!canProcess(image, snapshot.processing_version) || image.s3_key !== snapshot.s3_key) return skippedImage(image);
    await client.query('DELETE FROM image_labels WHERE image_id=$1', [imageId]);
    for (const label of labels) {
      await client.query(`INSERT INTO image_labels (image_id,name,confidence,parent_name,taxonomy_level)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (image_id,name) DO UPDATE
        SET confidence=EXCLUDED.confidence,parent_name=EXCLUDED.parent_name,taxonomy_level=EXCLUDED.taxonomy_level`,
      [imageId, label.name, label.confidence, label.parentName, label.taxonomyLevel]);
    }
    const size = Number.isInteger(object?.contentLength) && object.contentLength > 0 ? object.contentLength : null;
    await client.query(`UPDATE listing_images SET status=$2, moderation_reason=$3,
      size_bytes=COALESCE($4,size_bytes), content_type=COALESCE($5,content_type), processed_at=now() WHERE id=$1`,
    [imageId, status, reason, size, object?.contentType]);
    return { found: true, imageId, status };
  });
}

async function prepareAnalysis({ key, imageId, processingVersion }) {
  if (key === undefined) {
    if (!isUuid(imageId) || !isUuid(processingVersion)) throw new Error('Invalid image job.');
  } else if (typeof key !== 'string' || !key.startsWith('listings/') || key.length > 1024) {
    throw new Error('Invalid object key.');
  }
  const filter = key === undefined ? 'i.id=$1' : 'i.s3_key=$1';
  const { rows } = await getPool().query(`SELECT i.* FROM listing_images i
    JOIN listings l ON l.id=i.listing_id WHERE ${filter} AND l.deleted_at IS NULL`, [key ?? imageId]);
  const image = rows[0];
  if (!image) return { found: false };
  if (!canProcess(image, processingVersion)) return skippedImage(image);
  return { found: true, imageId: image.id, key: image.s3_key, processingVersion: image.processing_version };
}

function applyAnalysis({ imageId, key, processingVersion, result }) {
  if (!isUuid(imageId) || !isUuid(processingVersion) || typeof key !== 'string') {
    throw new Error('Invalid image result.');
  }
  return saveAnalysis({ id: imageId, s3_key: key, processing_version: processingVersion }, imageResult(result));
}

module.exports = { lockImage, processImage, prepareAnalysis, applyAnalysis, isMissingObject, validImageMetadata };
