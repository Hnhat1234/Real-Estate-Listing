const { isUuid } = require('./src/modules/listings/validation');
const listings = require('./src/modules/listings/service');
const { processImage } = require('./src/lib/image-processing');

const IMAGE_KEY_PATTERN =
  /^listings\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|jpeg|png|webp)$/i;

function decodeS3Key(rawKey) {
  return decodeURIComponent((rawKey || '').replace(/\+/g, ' '));
}

async function handler(event) {
  if (event?.imageId !== undefined || event?.processingVersion !== undefined) {
    if (!isUuid(event.imageId) || !isUuid(event.processingVersion)) {
      throw new Error('A reprocessing event requires imageId and processingVersion UUIDs.');
    }
    return processImage(event.imageId, event.processingVersion);
  }
  const records = Array.isArray(event?.Records) ? event.Records : [];
  const results = [];
  const failures = [];

  for (const record of records) {
    const key = decodeS3Key(record?.s3?.object?.key);
    const match = IMAGE_KEY_PATTERN.exec(key);
    if (!match || !isUuid(match[1]) || !isUuid(match[2])) {
      results.push({ key, action: 'ignored' });
      continue;
    }

    try {
      const result = await listings.processS3ObjectKey(key);
      results.push({ key, ...result });
    } catch (err) {
      failures.push({ key, error: err.message });
    }
  }

  if (failures.length > 0) {
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'image ingestion failed',
        failures,
      }),
    );
    throw new Error(`Failed to process ${failures.length} image event(s).`);
  }

  return { ok: true, results };
}

module.exports = { handler, decodeS3Key, IMAGE_KEY_PATTERN };
