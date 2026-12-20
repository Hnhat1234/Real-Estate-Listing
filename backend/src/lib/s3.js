const { getConfig } = require('./config');

let sdkPromise;
function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import('@aws-sdk/client-s3'),
      import('@aws-sdk/s3-request-presigner'),
    ]);
  }
  return sdkPromise;
}

let client;
async function getClient() {
  if (!client) {
    const [{ S3Client }] = await loadSdk();
    const { media } = getConfig();
    client = new S3Client({ region: media.region });
  }
  return client;
}

function requireBucket() {
  const { media } = getConfig();
  if (!media.bucket) {
    throw new Error('MEDIA_BUCKET is not configured.');
  }
  return media.bucket;
}

function encodeKey(key) {
  return key.split('/').map(encodeURIComponent).join('/');
}

async function presignPutUrl({ key, contentType, sizeBytes, expiresIn }) {
  const [{ PutObjectCommand }, { getSignedUrl }] = await loadSdk();
  const { media } = getConfig();
  const command = new PutObjectCommand({
    Bucket: requireBucket(),
    Key: key,
    ContentType: contentType,
    ContentLength: sizeBytes,
  });
  return getSignedUrl(await getClient(), command, {
    expiresIn: expiresIn || media.uploadExpiresSeconds,
  });
}

async function presignGetUrl(key, expiresIn = 3600) {
  const [{ GetObjectCommand }, { getSignedUrl }] = await loadSdk();
  const command = new GetObjectCommand({
    Bucket: requireBucket(),
    Key: key,
  });
  return getSignedUrl(await getClient(), command, { expiresIn });
}

async function headObject(key) {
  const [{ HeadObjectCommand }] = await loadSdk();
  const response = await (await getClient()).send(
    new HeadObjectCommand({ Bucket: requireBucket(), Key: key }),
  );
  return {
    contentLength: Number(response.ContentLength),
    contentType: response.ContentType,
  };
}

async function getObjectBytes(key) {
  const [{ GetObjectCommand }] = await loadSdk();
  const response = await (await getClient()).send(
    new GetObjectCommand({ Bucket: requireBucket(), Key: key }),
  );
  const bytes = await response.Body.transformToByteArray();
  return {
    bytes: Buffer.from(bytes),
    contentType: response.ContentType,
    contentLength: Number(response.ContentLength ?? bytes.length),
  };
}

async function deleteObject(key) {
  const [{ DeleteObjectCommand }] = await loadSdk();
  await (await getClient()).send(
    new DeleteObjectCommand({ Bucket: requireBucket(), Key: key }),
  );
}

async function resolveMediaUrl(key) {
  if (!key) return null;
  const { media } = getConfig();
  if (media.publicBaseUrl) {
    return `${media.publicBaseUrl.replace(/\/+$/, '')}/${encodeKey(key)}`;
  }
  if (!media.bucket) return null;
  try {
    return await presignGetUrl(key);
  } catch {
    return `https://${media.bucket}.s3.${media.region}.amazonaws.com/${encodeKey(key)}`;
  }
}

module.exports = {
  presignPutUrl,
  presignGetUrl,
  headObject,
  getObjectBytes,
  deleteObject,
  resolveMediaUrl,
};
