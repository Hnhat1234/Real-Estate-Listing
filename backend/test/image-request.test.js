const test = require('node:test');
const assert = require('node:assert/strict');
const { runImageRequest, stickyValue } = require('../src/lib/image-request');
const s3 = require('../src/lib/s3');

const RESPONSE = { status: 409 };

function deferralResponse() {
  return RESPONSE;
}

test('image HTTP handoff defers S3 operations and preserves sticky ids', async () => {
  process.env.MEDIA_BUCKET = 'test-media-bucket';
  const key = 'listings/0192f3a4-5b6c-7d8e-9f01-23456789abce/0192f3a4-5b6c-7d8e-9f01-23456789abcf.jpg';
  let generated = 0;
  const first = await runImageRequest({}, async () => {
    try {
      const imageId = stickyValue('imageId', () => `image-${++generated}`);
      return { imageId, url: await s3.presignGetUrl(key, 300) };
    } catch (err) {
      if (err.code !== 'IMAGE_OPERATION_REQUIRED') throw err;
      return deferralResponse();
    }
  });

  assert.deepEqual(first.response, RESPONSE);
  assert.deepEqual(first.operation, { name: 'presignGet', input: { key, expiresIn: 300 } });
  assert.deepEqual(first.sticky, { imageId: 'image-1' });

  const replay = await runImageRequest({
    operations: [{ name: 'presignGet', input: first.operation.input, value: 'https://signed.example.test' }],
    sticky: first.sticky,
  }, async () => ({
    imageId: stickyValue('imageId', () => `image-${++generated}`),
    url: await s3.presignGetUrl(key, 300),
  }));

  assert.deepEqual(replay.response, { imageId: 'image-1', url: 'https://signed.example.test' });
  assert.equal(replay.operation, null);
  assert.equal(generated, 1);
});

test('image HTTP handoff restores S3 errors such as missing objects', async () => {
  const key = 'listings/0192f3a4-5b6c-7d8e-9f01-23456789abce/0192f3a4-5b6c-7d8e-9f01-23456789abcf.jpg';
  await assert.rejects(
    runImageRequest({
      operations: [{
        name: 'headObject',
        input: { key },
        error: { name: 'NotFound', message: 'missing', statusCode: 404 },
      }],
    }, () => s3.headObject(key)),
    (err) => err.name === 'NotFound' && err.$metadata.httpStatusCode === 404,
  );
});
