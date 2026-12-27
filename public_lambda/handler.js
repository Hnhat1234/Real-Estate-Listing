const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const {
  S3Client,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { analyzeImage } = require('./rekognition');
const { sendEmail } = require('./mailer');

const region = process.env.REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';
const lambda = new LambdaClient({ region });
const s3 = new S3Client({ region });

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuidPattern = new RegExp(`^${UUID}$`);
const imageKey = new RegExp(`^listings/${UUID}/${UUID}\\.(jpg|jpeg|png|webp)$`, 'i');
const uploadRoute = /^POST (?:\/v1)?\/listings\/\{id\}\/images\/upload$/;
const emailSendRoute = /^POST (?:\/v1)?\/emails\/send$/;
const EMAIL_PURPOSES = ['email_verification', 'password_reset'];
const imageRoutes = [
  uploadRoute,
  /^POST (?:\/v1)?\/listings\/\{id\}\/images$/,
  /^POST (?:\/v1)?\/listings\/\{id\}\/images\/\{imageId\}\/complete$/,
  /^DELETE (?:\/v1)?\/listings\/\{id\}\/images\/\{imageId\}$/,
  /^GET (?:\/v1)?\/admin\/images\/\{imageId\}$/,
  /^PATCH (?:\/v1)?\/admin\/images\/\{imageId\}\/moderation$/,
  /^POST (?:\/v1)?\/admin\/images\/\{imageId\}\/reprocess$/,
];
const allowedContentTypes = ['image/jpeg', 'image/png'];

function maxImageBytes() {
  const configured = Number(process.env.MAX_IMAGE_BYTES);
  const limit = Number.isFinite(configured) && configured > 0 ? configured : 5 * 1024 * 1024;
  return Math.min(limit, 5 * 1024 * 1024);
}

function requireBucket() {
  const bucket = process.env.MEDIA_BUCKET;
  if (!bucket) throw new Error('MEDIA_BUCKET is required.');
  return bucket;
}

function assertImageKey(key) {
  if (typeof key !== 'string' || !imageKey.test(key)) throw new Error('Invalid image object key.');
}

function validImageMetadata(metadata) {
  const type = String(metadata?.contentType || '').split(';')[0].trim();
  const size = Number(metadata?.contentLength);
  return allowedContentTypes.includes(type) && Number.isFinite(size) && size > 0 && size <= maxImageBytes();
}

function isMissingError(err) {
  return err?.$metadata?.httpStatusCode === 404 || err?.statusCode === 404 ||
    ['NotFound', 'NoSuchKey'].includes(err?.name);
}

function serializeS3Error(err) {
  const statusCode = Number(err?.$metadata?.httpStatusCode || err?.statusCode) || null;
  return {
    name: err?.name || 'Error',
    message: err?.message || 'S3 operation failed.',
    statusCode,
  };
}

function restoreS3Error(details) {
  const err = new Error(details?.message || 'S3 operation failed.');
  err.name = details?.name || 'Error';
  if (details?.statusCode) err.$metadata = { httpStatusCode: details.statusCode };
  return err;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function operationSignature(operation) {
  return `${operation?.name}:${canonicalJson(operation?.input)}`;
}

function requestError(status, code, message) {
  const err = new Error(message);
  err.httpStatus = status;
  err.code = code;
  return err;
}

async function invokeDatabase(payload) {
  const functionName = process.env.DATABASE_FUNCTION_NAME;
  if (!functionName) throw new Error('DATABASE_FUNCTION_NAME is required.');
  const result = await lambda.send(new InvokeCommand({
    FunctionName: functionName,
    InvocationType: 'RequestResponse',
    Payload: Buffer.from(JSON.stringify(payload)),
  }));
  if (result.StatusCode !== 200 || result.FunctionError) {
    throw new Error('Backend invocation failed.');
  }
  return JSON.parse(Buffer.from(result.Payload).toString('utf8'));
}

async function fetchHead(key) {
  const bucket = requireBucket();
  assertImageKey(key);
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return {
      ok: true,
      head: {
        contentType: head.ContentType || '',
        contentLength: Number(head.ContentLength),
        versionId: head.VersionId && head.VersionId !== 'null' ? head.VersionId : null,
      },
    };
  } catch (err) {
    return { ok: false, error: serializeS3Error(err) };
  }
}

async function analyzeSource(key, headCache) {
  const bucket = requireBucket();
  assertImageKey(key);
  let headResult = headCache?.get(key);
  if (!headResult) {
    headResult = await fetchHead(key);
    headCache?.set(key, headResult);
  }
  if (!headResult.ok) {
    if (isMissingError(headResult.error)) {
      return { blocked: true, labels: [], reason: 'Source image is missing' };
    }
    throw restoreS3Error(headResult.error);
  }
  const metadata = {
    contentType: headResult.head.contentType,
    contentLength: headResult.head.contentLength,
  };
  if (!validImageMetadata(metadata)) {
    return { metadata, blocked: true, labels: [], reason: 'Unsupported image format or size' };
  }
  const input = { Bucket: bucket, Key: key };
  if (headResult.head.versionId) input.VersionId = headResult.head.versionId;
  let object;
  try {
    object = await s3.send(new GetObjectCommand(input));
  } catch (err) {
    if (isMissingError(err)) return { blocked: true, labels: [], reason: 'Source image is missing' };
    throw err;
  }
  const bytes = Buffer.from(await object.Body.transformToByteArray());
  const actual = {
    contentType: object.ContentType || metadata.contentType,
    contentLength: Number(object.ContentLength ?? bytes.length),
  };
  if (!validImageMetadata(actual) || bytes.length > maxImageBytes()) {
    return { metadata: actual, blocked: true, labels: [], reason: 'Unsupported image format or size' };
  }
  return { metadata: actual, ...await analyzeImage({ Bytes: bytes }) };
}

async function performOperation(operation, headCache, upload) {
  const name = operation?.name;
  const input = operation?.input;
  if (!name || !input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid image operation.');
  }
  if (name === 'presignPut') {
    if (
      !imageKey.test(input.key || '') ||
      !allowedContentTypes.includes(input.contentType) ||
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes < 1 ||
      input.sizeBytes > maxImageBytes()
    ) {
      throw requestError(400, 'VALIDATION_FAILED', 'Invalid image upload metadata.');
    }
  } else if (name === 'putObject') {
    if (
      !imageKey.test(input.key || '') ||
      !allowedContentTypes.includes(input.contentType) ||
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes < 1 ||
      input.sizeBytes > maxImageBytes()
    ) {
      throw requestError(400, 'VALIDATION_FAILED', 'Invalid image upload metadata.');
    }
  } else if (['headObject', 'presignGet', 'deleteObject'].includes(name)) {
    assertImageKey(input.key);
  } else {
    throw new Error(`Unknown image operation: ${name}`);
  }

  try {
    if (name === 'presignPut') {
      const expiresIn = Number(input.expiresIn) > 0 ? Number(input.expiresIn) : 300;
      const url = await getSignedUrl(s3, new PutObjectCommand({
        Bucket: requireBucket(),
        Key: input.key,
        ContentType: input.contentType,
        ContentLength: input.sizeBytes,
      }), { expiresIn });
      return { value: url };
    }
    if (name === 'putObject') {
      if (
        !upload ||
        upload.contentType !== input.contentType ||
        upload.bytes.length !== input.sizeBytes
      ) {
        throw new Error('Uploaded image data does not match the request.');
      }
      await s3.send(new PutObjectCommand({
        Bucket: requireBucket(),
        Key: input.key,
        Body: upload.bytes,
        ContentType: upload.contentType,
        ContentLength: upload.bytes.length,
      }));
      return { value: null };
    }
    if (name === 'headObject') {
      const result = await fetchHead(input.key);
      headCache?.set(input.key, result);
      return result.ok ? { value: result.head } : { error: result.error };
    }
    if (name === 'presignGet') {
      const expiresIn = Number(input.expiresIn) > 0 ? Number(input.expiresIn) : 3600;
      const url = await getSignedUrl(s3, new GetObjectCommand({
        Bucket: requireBucket(),
        Key: input.key,
      }), { expiresIn });
      return { value: url };
    }
    await s3.send(new DeleteObjectCommand({ Bucket: requireBucket(), Key: input.key }));
    return { value: null };
  } catch (err) {
    return { error: serializeS3Error(err) };
  }
}

async function processImage(work, headCache) {
  const prepared = await invokeDatabase({ operation: 'image.prepare', ...work });
  if (!prepared.found || prepared.skipped) return prepared;
  const result = await analyzeSource(prepared.key, headCache);
  return invokeDatabase({ operation: 'image.apply', ...prepared, result });
}

function headerValue(headers, name) {
  const key = Object.keys(headers || {}).find((entry) => entry.toLowerCase() === name);
  return key ? headers[key] : undefined;
}

function withoutHeader(headers, name) {
  const result = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() !== name.toLowerCase()) result[key] = value;
  }
  return result;
}

function setHeader(headers, name, value) {
  const result = withoutHeader(headers, name);
  result[name] = value;
  return result;
}

function readUpload(event) {
  const contentType = (headerValue(event.headers, 'content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!allowedContentTypes.includes(contentType)) {
    throw requestError(400, 'VALIDATION_FAILED', 'contentType must be one of: image/jpeg, image/png.');
  }
  const raw = typeof event.body === 'string' ? event.body : '';
  const bytes = event.isBase64Encoded ? Buffer.from(raw, 'base64') : Buffer.from(raw, 'binary');
  const limit = maxImageBytes();
  if (bytes.length < 1 || bytes.length > limit) {
    throw requestError(400, 'VALIDATION_FAILED', `sizeBytes must be an integer between 1 and ${limit}.`);
  }
  return { contentType, bytes };
}

function httpError(event, statusCode, code, message, headers = {}) {
  const requestId = headerValue(headers, 'x-request-id') ||
    headerValue(event.headers, 'x-request-id') || event.requestContext?.requestId;
  const responseHeaders = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (!['content-length', 'content-type', 'x-request-id'].includes(key.toLowerCase())) {
      responseHeaders[key] = value;
    }
  }
  return {
    statusCode,
    headers: { ...responseHeaders, 'content-type': 'application/json', 'x-request-id': requestId },
    body: JSON.stringify({ error: { code, message, details: null, requestId } }),
  };
}

async function handleHttp(event, context) {
  const routeKey = event.routeKey || event.requestContext?.routeKey;
  if (emailSendRoute.test(routeKey || '')) return handleEmailSend(event);
  if (!imageRoutes.some((route) => route.test(routeKey || ''))) {
    return httpError(event, 404, 'NOT_FOUND', 'Route not found.');
  }
  const http = { ...event };
  http.headers = {
    ...event.headers,
    'x-request-id': headerValue(event.headers, 'x-request-id') || event.requestContext?.requestId,
  };
  const state = { operations: [], sticky: undefined, analysis: undefined };
  const headCache = new Map();
  const isUpload = uploadRoute.test(routeKey || '');
  let upload = null;
  let packet;
  try {
    if (isUpload) {
      upload = readUpload(event);
      http.body = undefined;
      http.isBase64Encoded = false;
      let headers = withoutHeader(http.headers, 'content-length');
      headers = setHeader(headers, 'content-type', upload.contentType);
      headers = setHeader(headers, 'x-upload-content-type', upload.contentType);
      headers = setHeader(headers, 'x-upload-size-bytes', String(upload.bytes.length));
      http.headers = headers;
    }
    for (let step = 0; step < 8; step += 1) {
      const payload = { operation: 'image.http', http };
      if (state.operations.length > 0) payload.operations = state.operations;
      if (state.sticky !== undefined) payload.sticky = state.sticky;
      if (state.analysis !== undefined) payload.analysis = state.analysis;
      packet = await invokeDatabase(payload);
      if (packet.sticky !== undefined) state.sticky = packet.sticky;

      if (packet.operation) {
        const signature = operationSignature(packet.operation);
        if (state.operations.some((operation) => operationSignature(operation) === signature)) {
          throw new Error('Image operation handoff did not advance.');
        }
        const result = await performOperation(packet.operation, headCache, upload);
        state.operations.push({ name: packet.operation.name, input: packet.operation.input, ...result });
        continue;
      }
      if (packet.work) {
        if (state.analysis) throw new Error('Image generation changed during analysis.');
        state.analysis = { ...packet.work, result: await analyzeSource(packet.work.key, headCache) };
        continue;
      }
      if (packet.job) {
        try {
          const queued = await lambda.send(new InvokeCommand({
            FunctionName: context.invokedFunctionArn || process.env.AWS_LAMBDA_FUNCTION_NAME,
            InvocationType: 'Event',
            Payload: Buffer.from(JSON.stringify({ operation: 'image.process', ...packet.job })),
          }));
          if (queued.StatusCode !== 202) throw new Error('Image invocation was not accepted.');
        } catch (err) {
          console.error('Image reprocess delivery failed', err.name);
          return httpError(
            http,
            503,
            'IMAGE_PROCESSOR_UNAVAILABLE',
            'Image processing could not be queued. Retry the request.',
            packet.response?.headers,
          );
        }
      }
      return packet.response;
    }
    throw new Error('Image request handoff exceeded the step limit.');
  } catch (err) {
    console.error('Image request failed', err.name);
    if (err.httpStatus) {
      return httpError(http, err.httpStatus, err.code || 'INTERNAL_ERROR', err.message, packet?.response?.headers);
    }
    return httpError(http, 500, 'INTERNAL_ERROR', 'Internal server error.', packet?.response?.headers);
  }
}

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function processEmail(job) {
  const jobId = job?.jobId;
  const to = job?.to;
  const subject = job?.subject;
  const text = job?.text;
  const html = job?.html;
  if (
    !uuidPattern.test(jobId || '') ||
    !isValidEmail(to) ||
    typeof subject !== 'string' || subject.trim().length === 0 ||
    typeof text !== 'string' || text.trim().length === 0 ||
    (html !== undefined && typeof html !== 'string')
  ) {
    throw new Error('Invalid email job.');
  }

  let status = 'sent';
  let error = null;
  try {
    await sendEmail({ to, subject, text, html });
  } catch (err) {
    status = 'failed';
    error = String(err?.message || 'Email delivery failed.').slice(0, 1000);
  }

  try {
    await invokeDatabase({ operation: 'email.complete', jobId, status, error });
  } catch (err) {
    console.error('Email job completion failed', err.name);
  }

  if (status !== 'sent') console.error('Email delivery failed', error);
  return { ok: status === 'sent', jobId, status };
}

function readJsonBody(event) {
  if (typeof event.body !== 'string' || event.body.trim().length === 0) {
    throw requestError(400, 'VALIDATION_FAILED', 'Request body is required.');
  }
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw requestError(400, 'VALIDATION_FAILED', 'Invalid JSON body.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw requestError(400, 'VALIDATION_FAILED', 'Request body must be an object.');
  }
  return body;
}

async function handleEmailSend(event) {
  const http = {
    ...event,
    headers: {
      ...event.headers,
      'x-request-id': headerValue(event.headers, 'x-request-id') || event.requestContext?.requestId,
    },
  };
  try {
    const body = readJsonBody(event);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const purpose = body.purpose;
    if (!isValidEmail(email) || !EMAIL_PURPOSES.includes(purpose)) {
      throw requestError(400, 'VALIDATION_FAILED', 'email and purpose are invalid.');
    }

    const prepared = await invokeDatabase({ operation: 'email.prepare', email, purpose });
    const job = prepared?.job;
    if (job) {
      let status = 'sent';
      let error = null;
      try {
        await sendEmail({ to: job.to, subject: job.subject, text: job.text, html: job.html });
      } catch (err) {
        status = 'failed';
        error = String(err?.message || 'Email delivery failed.').slice(0, 1000);
      }
      try {
        await invokeDatabase({ operation: 'email.complete', jobId: job.jobId, status, error });
      } catch (err) {
        console.error('Email job completion failed', err.name);
      }
      if (status !== 'sent') console.error('Email delivery failed', error);
    }

    return {
      statusCode: 202,
      headers: { ...withoutHeader(http.headers, 'content-length'), 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'If the account exists, an email has been sent.' }),
    };
  } catch (err) {
    console.error('Email request failed', err.name);
    if (err.httpStatus) {
      return httpError(http, err.httpStatus, err.code || 'INTERNAL_ERROR', err.message);
    }
    return httpError(http, 500, 'INTERNAL_ERROR', 'Internal server error.');
  }
}

async function handler(event, context) {
  if (event.requestContext?.http) return handleHttp(event, context);
  if (event.operation === 'image.process') {
    return processImage({ imageId: event.imageId, processingVersion: event.processingVersion });
  }
  if (event.operation === 'email.send') return processEmail(event);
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
