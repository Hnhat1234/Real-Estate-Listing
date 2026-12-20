const { withTransaction } = require('./db');
const { getConfig } = require('./config');
const s3 = require('./s3');
const rekognition = require('./rekognition');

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

async function processImage(imageId, expectedVersion) {
  return withTransaction(async (client) => {
    const image = await lockImage(client, imageId);
    if (!image) return { found: false };
    if (image.status !== 'pending' || image.moderation_decision ||
        (expectedVersion && image.processing_version !== expectedVersion)) {
      return { found: true, imageId, status: image.status, skipped: true };
    }
    let object;
    try {
      object = await s3.getObjectBytes(image.s3_key);
    } catch (err) {
      if (!isMissingObject(err)) throw err;
      await client.query(`UPDATE listing_images SET status='rejected',
        moderation_reason='Source image is missing', processed_at=now() WHERE id=$1`, [imageId]);
      return { found: true, imageId, status: 'rejected' };
    }
    let labels = [];
    let status = 'rejected';
    let reason = 'Unsupported image format or size';
    if (validImageMetadata(object)) {
      const analysis = await rekognition.analyzeImage(object.bytes);
      labels = analysis.labels;
      status = analysis.blocked ? 'rejected' : 'ready';
      reason = analysis.blocked ? 'Content moderation threshold exceeded' : null;
    }
    await client.query('DELETE FROM image_labels WHERE image_id=$1', [imageId]);
    for (const label of labels) {
      await client.query(`INSERT INTO image_labels (image_id,name,confidence,parent_name,taxonomy_level)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (image_id,name) DO UPDATE
        SET confidence=EXCLUDED.confidence,parent_name=EXCLUDED.parent_name,taxonomy_level=EXCLUDED.taxonomy_level`,
      [imageId, label.name, label.confidence, label.parentName, label.taxonomyLevel]);
    }
    const size = Number.isInteger(object.contentLength) && object.contentLength > 0 ? object.contentLength : null;
    await client.query(`UPDATE listing_images SET status=$2, moderation_reason=$3,
      size_bytes=COALESCE($4,size_bytes), content_type=COALESCE($5,content_type), processed_at=now() WHERE id=$1`,
    [imageId, status, reason, size, object.contentType]);
    return { found: true, imageId, status };
  });
}

module.exports = { lockImage, processImage, isMissingObject, validImageMetadata };
