const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { analyzeImage } = require('./rekognition');

const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';
const lambda = new LambdaClient({ region });
const s3 = new S3Client({ region });
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const imageKey = new RegExp(`^listings/${uuid}/${uuid}\\.(jpg|jpeg|png|webp)$`, 'i');
const imageRoute = /^POST (?:\/v1)?\/(?:listings\/\{id\}\/images\/\{imageId\}\/complete|admin\/images\/\{imageId\}\/reprocess)$/;

async function invokeDatabase(payload) {
  const functionName = process.env.DATABASE_FUNCTION_NAME;
  if (!functionName) throw new Error('DATABASE_FUNCTION_NAME is required.');
  const result = await lambda.send(new InvokeCommand({
    FunctionName: functionName,
    InvocationType: 'RequestResponse',
    Payload: Buffer.from(JSON.stringify(payload)),
  }));
  if (result.StatusCode !== 200 || result.FunctionError) throw new Error('Image backend invocation failed.');
  return JSON.parse(Buffer.from(result.Payload).toString('utf8'));
}

async function analyzeSource(key) {
  const bucket = process.env.MEDIA_BUCKET;
  if (!bucket || !imageKey.test(key)) throw new Error('Invalid image source configuration.');
  let head;
  try {
    head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  } catch (err) {
    if (err.$metadata?.httpStatusCode !== 404 && !['NotFound', 'NoSuchKey'].includes(err.name)) throw err;
    return { blocked: true, labels: [], reason: 'Source image is missing' };
  }
  const metadata = { contentType: head.ContentType || '', contentLength: head.ContentLength };
  const type = metadata.contentType.split(';')[0].trim();
  if (!['image/jpeg', 'image/png'].includes(type) || !(metadata.contentLength > 0 && metadata.contentLength <= 5 * 1024 * 1024)) {
    return { metadata, labels: [], blocked: true, reason: 'Unsupported image format or size' };
  }
  const object = { Bucket: bucket, Name: key };
  if (head.VersionId && head.VersionId !== 'null') object.Version = head.VersionId;
  return { metadata, ...await analyzeImage({ S3Object: object }) };
}

async function processImage(work) {
  const prepared = await invokeDatabase({ operation: 'image.prepare', ...work });
  if (!prepared.found || prepared.skipped) return prepared;
  const result = await analyzeSource(prepared.key);
  return invokeDatabase({ operation: 'image.apply', ...prepared, result });
}

function httpError(event, statusCode, code, message, headers = {}) {
  const requestId = headers['x-request-id'] || event.headers?.['x-request-id'] || event.requestContext.requestId;
  const responseHeaders = { ...headers };
  delete responseHeaders['content-length'];
  return {
    statusCode,
    headers: { ...responseHeaders, 'content-type': 'application/json', 'x-request-id': requestId },
    body: JSON.stringify({ error: { code, message, details: null, requestId } }),
  };
}

async function handleHttp(event, context) {
  if (!imageRoute.test(event.requestContext.routeKey)) {
    return httpError(event, 404, 'NOT_FOUND', 'Route not found.');
  }
  const http = { ...event };
  http.headers = { ...event.headers, 'x-request-id': event.headers?.['x-request-id'] || event.requestContext.requestId };
  let packet;
  try {
    packet = await invokeDatabase({ operation: 'image.http', http });
    if (packet.work) {
      const analysis = { ...packet.work, result: await analyzeSource(packet.work.key) };
      packet = await invokeDatabase({ operation: 'image.http', http, analysis });
      if (packet.work) throw new Error('Image generation changed during analysis.');
    }
  } catch (err) {
    console.error('Image request failed', err.name);
    return httpError(http, 500, 'INTERNAL_ERROR', 'Internal server error.', packet?.response?.headers);
  }
  if (packet.job) {
    try {
      const queued = await lambda.send(new InvokeCommand({
        FunctionName: context.invokedFunctionArn,
        InvocationType: 'Event',
        Payload: Buffer.from(JSON.stringify({ operation: 'image.process', ...packet.job })),
      }));
      if (queued.StatusCode !== 202) throw new Error('Image invocation was not accepted.');
    } catch (err) {
      console.error('Image reprocess delivery failed', err.name);
      return httpError(http, 503, 'IMAGE_PROCESSOR_UNAVAILABLE', 'Image processing could not be queued. Retry the request.', packet.response.headers);
    }
  }
  return packet.response;
}

async function handler(event, context) {
  if (event.requestContext?.http) return handleHttp(event, context);
  if (event.operation === 'image.process') {
    return processImage({ imageId: event.imageId, processingVersion: event.processingVersion });
  }
  if (event.Event === 's3:TestEvent') return;
  if (!Array.isArray(event.Records)) throw new Error('Expected an image route, job or S3 notification.');
  const results = [];
  for (const record of event.Records) {
    const key = decodeURIComponent((record.s3?.object?.key || '').replace(/\+/g, ' '));
    if (record.s3?.bucket?.name !== process.env.MEDIA_BUCKET || !imageKey.test(key)) continue;
    results.push(await processImage({ key }));
  }
  return { ok: true, results };
}

module.exports = { handler };
