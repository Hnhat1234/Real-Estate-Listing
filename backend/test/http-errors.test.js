const test = require('node:test');
const assert = require('node:assert/strict');
const { handler } = require('../lambda');

function postJson(body) {
  return handler({
    version: '2.0', rawPath: '/auth/login', rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    requestContext: { http: { method: 'POST', path: '/auth/login' }, requestId: 'http-errors-test' },
    body, isBase64Encoded: false,
  });
}

test('oversized JSON returns 413 with the standard error envelope', async () => {
  const response = await postJson(JSON.stringify({ padding: 'x'.repeat(1024 * 1024) }));
  assert.equal(response.statusCode, 413);
  const { error } = JSON.parse(response.body);
  assert.equal(error.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(error.details, null);
  assert.ok(error.requestId);
  assert.equal(Object.hasOwn(error, 'stack'), false);
});

test('malformed JSON remains a 400 validation error', async () => {
  const response = await postJson('{invalid');
  assert.equal(response.statusCode, 400);
  assert.equal(JSON.parse(response.body).error.code, 'VALIDATION_FAILED');
});
