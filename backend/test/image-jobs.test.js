const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { enqueueImage } = require('../src/lib/image-jobs');

test('image jobs require configuration and enqueue versioned asynchronous invocations', async (t) => {
  const previous = process.env.IMAGE_INGESTER_FUNCTION_NAME;
  t.after(() => {
    if (previous === undefined) delete process.env.IMAGE_INGESTER_FUNCTION_NAME;
    else process.env.IMAGE_INGESTER_FUNCTION_NAME = previous;
  });
  const id = randomUUID();
  const version = randomUUID();
  delete process.env.IMAGE_INGESTER_FUNCTION_NAME;
  await assert.rejects(enqueueImage(id, version), { code: 'IMAGE_PROCESSOR_UNAVAILABLE', status: 503 });
  process.env.IMAGE_INGESTER_FUNCTION_NAME = 'test-ingester';
  const { LambdaClient } = await import('@aws-sdk/client-lambda');
  const send = t.mock.method(LambdaClient.prototype, 'send', async (command) => {
    assert.equal(command.input.FunctionName, 'test-ingester');
    assert.equal(command.input.InvocationType, 'Event');
    assert.deepEqual(JSON.parse(command.input.Payload.toString()), { imageId: id, processingVersion: version });
    return { StatusCode: 202 };
  });
  await enqueueImage(id, version);
  send.mock.mockImplementation(async () => ({ StatusCode: 200 }));
  await assert.rejects(enqueueImage(id, version), { code: 'IMAGE_PROCESSOR_UNAVAILABLE', status: 503 });
  send.mock.mockImplementation(async () => { throw new Error('Permission denied'); });
  await assert.rejects(enqueueImage(id, version), { code: 'IMAGE_PROCESSOR_UNAVAILABLE', status: 503 });
});
