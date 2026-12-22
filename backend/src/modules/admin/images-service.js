const { randomUUID } = require('node:crypto');
const { getPool, withTransaction } = require('../../lib/db');
const { notFoundError, conflictError } = require('../../lib/errors');
const { assertAdminAccess } = require('./service');
const { pageById } = require('../../lib/pagination');
const { lockImage, isMissingObject, validImageMetadata } = require('../../lib/image-processing');
const s3 = require('../../lib/s3');
const jobs = require('../../lib/image-jobs');

function serializeImage(row) {
  return {
    id: row.id, listingId: row.listing_id, status: row.status,
    contentType: row.content_type, sizeBytes: row.size_bytes == null ? null : Number(row.size_bytes),
    width: row.width, height: row.height,
    labels: row.labels || [], moderationDecision: row.moderation_decision,
    moderationReason: row.moderation_reason, moderatedBy: row.moderated_by,
    moderatedAt: row.moderated_at, processedAt: row.processed_at,
    processingVersion: row.processing_version, reprocessRequestedAt: row.reprocess_requested_at,
  };
}

async function listImages(query) {
  const params = [];
  const conditions = ['l.deleted_at IS NULL'];
  function add(value) { params.push(value); return `$${params.length}`; }
  if (query.status) conditions.push(`i.status=${add(query.status)}`);
  if (query.listingId) conditions.push(`i.listing_id=${add(query.listingId)}::uuid`);
  if (query.before) conditions.push(`i.id<${add(query.before)}::uuid`);
  const limit = add(query.limit + 1);
  const { rows } = await getPool().query(`SELECT i.* FROM listing_images i
    JOIN listings l ON l.id=i.listing_id WHERE ${conditions.join(' AND ')} ORDER BY i.id DESC LIMIT ${limit}`, params);
  return pageById(rows, query.limit, serializeImage);
}

async function sourceMetadata(key) {
  try {
    return await s3.headObject(key);
  } catch (err) {
    if (isMissingObject(err)) return null;
    throw err;
  }
}

async function getImage(id) {
  const { rows } = await getPool().query(`SELECT i.* FROM listing_images i
    JOIN listings l ON l.id=i.listing_id WHERE i.id=$1 AND l.deleted_at IS NULL`, [id]);
  if (!rows[0]) throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
  const labels = await getPool().query('SELECT name,confidence FROM image_labels WHERE image_id=$1 ORDER BY confidence DESC', [id]);
  const metadata = await sourceMetadata(rows[0].s3_key);
  return {
    ...serializeImage({ ...rows[0], labels: labels.rows.map((row) => ({ ...row, confidence: Number(row.confidence) })) }),
    sourceAvailable: Boolean(metadata), url: metadata ? await s3.presignGetUrl(rows[0].s3_key, 300) : null,
  };
}

async function moderateImage(actor, imageId, action, reason, requestId) {
  if (action !== 'reject') {
    const { rows } = await getPool().query(`SELECT i.s3_key FROM listing_images i
      JOIN listings l ON l.id=i.listing_id WHERE i.id=$1 AND l.deleted_at IS NULL`, [imageId]);
    if (!rows[0]) throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
    const metadata = await sourceMetadata(rows[0].s3_key);
    if (!metadata) throw conflictError('IMAGE_SOURCE_MISSING', 'Upload the source image again.');
    if (!validImageMetadata(metadata)) throw conflictError('INVALID_IMAGE_SOURCE', 'The image format or size is unsupported.');
  }
  const result = await withTransaction(async (client) => {
    const actorResult = await client.query('SELECT role,status,token_version FROM users WHERE id=$1 FOR SHARE', [actor.id]);
    assertAdminAccess(actorResult.rows[0], actor);
    const image = await lockImage(client, imageId);
    if (!image) throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
    // Retry a queued job using the same generation after delivery failures.
    if (action === 'reprocess' && image.status === 'pending' && image.reprocess_requested_at) {
      return { imageId, status: 'pending', processingVersion: image.processing_version };
    }
    const status = action === 'reprocess' ? 'pending' : action === 'approve' ? 'ready' : 'rejected';
    const version = randomUUID();
    await client.query(`UPDATE listing_images SET status=$2::image_status,processing_version=$3,
      moderation_decision=$4,moderation_reason=$5,moderated_by=$6,moderated_at=now(),
      processed_at=CASE WHEN $2::image_status='pending' THEN NULL ELSE now() END,
      reprocess_requested_at=CASE WHEN $2::image_status='pending' THEN now() ELSE NULL END WHERE id=$1`,
    [imageId, status, version, action === 'reprocess' ? null : action, reason, actor.id]);
    if (action === 'reprocess') await client.query('DELETE FROM image_labels WHERE image_id=$1', [imageId]);
    await client.query(`INSERT INTO image_admin_audit
      (actor_id,image_id,listing_id,action,previous_status,new_status,reason,processing_version,request_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [actor.id, imageId, image.listing_id, action, image.status, status, reason, version, requestId]);
    return { imageId, status, processingVersion: version };
  });
  if (action === 'reprocess') await jobs.enqueueImage(imageId, result.processingVersion);
  return result;
}

module.exports = { listImages, getImage, moderateImage };
