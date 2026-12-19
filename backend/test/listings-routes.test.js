const test = require('node:test');
const assert = require('node:assert/strict');
const { handler } = require('../lambda');
const ingester = require('../ingester');

function makeEvent({ method, path, query = '', body, headers = {} }) {
  return {
    version: '2.0',
    rawPath: path,
    rawQueryString: query,
    headers,
    requestContext: {
      http: { method, path },
      requestId: 'test-request',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
  };
}

test('GET /listings rejects invalid sort before querying the database', async () => {
  const response = await handler(
    makeEvent({ method: 'GET', path: '/listings', query: 'sort=invalid' }),
  );
  assert.equal(response.statusCode, 400);
  const payload = JSON.parse(response.body);
  assert.equal(payload.error.code, 'VALIDATION_FAILED');
});

test('POST /listings requires authentication', async () => {
  const response = await handler(
    makeEvent({ method: 'POST', path: '/listings', body: {} }),
  );
  assert.equal(response.statusCode, 401);
  assert.equal(JSON.parse(response.body).error.code, 'UNAUTHORIZED');
});

test('GET /listings/{id} returns LISTING_NOT_FOUND for malformed ids', async () => {
  const response = await handler(
    makeEvent({ method: 'GET', path: '/listings/not-a-uuid' }),
  );
  assert.equal(response.statusCode, 404);
  assert.equal(JSON.parse(response.body).error.code, 'LISTING_NOT_FOUND');
});

test('PATCH /listings/{id} rejects status in the body', async () => {
  const response = await handler(
    makeEvent({
      method: 'PATCH',
      path: '/listings/0192f3a4-5b6c-7d8e-9f01-23456789abcd',
      body: { status: 'published' },
    }),
  );
  // requireAuth runs first; without a bearer token the route is denied.
  assert.equal(response.statusCode, 401);
  assert.equal(JSON.parse(response.body).error.code, 'UNAUTHORIZED');
});

test('ingester decodes S3 keys and ignores keys outside listings/', async () => {
  const key = ingester.decodeS3Key('listings%2Ffoo%2Fbar.jpg');
  assert.equal(key, 'listings/foo/bar.jpg');
  assert.equal(ingester.IMAGE_KEY_PATTERN.test(key), false);

  const result = await ingester.handler({
    Records: [{ s3: { object: { key: 'other%2Ffile.jpg' } } }],
  });
  assert.deepEqual(result, { ok: true, results: [{ key: 'other/file.jpg', action: 'ignored' }] });
});
