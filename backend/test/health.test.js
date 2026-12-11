const test = require('node:test');
const assert = require('node:assert/strict');
const { handler } = require('../lambda');

test('GET /health returns 200', async () => {
  const response = await handler({
    version: '2.0',
    rawPath: '/health',
    rawQueryString: '',
    headers: {},
    requestContext: {
      http: { method: 'GET', path: '/health' },
      requestId: 'test-request',
    },
    isBase64Encoded: false,
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { status: 'ok' });
});
