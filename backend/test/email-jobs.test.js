const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {
  buildVerificationEmail,
  buildPasswordResetEmail,
  enqueueEmail,
  completeEmailJob,
} = require('../src/lib/email-jobs');

test('verification and reset email builders include links and escape display names', (t) => {
  const previous = process.env.SITE_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = previous;
  });
  process.env.SITE_URL = 'https://portal.example.com/';
  const verification = buildVerificationEmail({
    displayName: '<b>Nguyen</b>',
    token: 'verify-token',
  });
  assert.equal(verification.subject, 'Verify your email address');
  assert.match(verification.text, /https:\/\/portal\.example\.com\/verify-email\?token=verify-token/);
  assert.match(verification.html, /&lt;b&gt;Nguyen&lt;\/b&gt;/);
  assert.doesNotMatch(verification.html, /<b>Nguyen<\/b>/);

  const reset = buildPasswordResetEmail({
    displayName: 'Nguyen',
    token: 'reset token',
  });
  assert.equal(reset.subject, 'Reset your password');
  assert.match(reset.text, /https:\/\/portal\.example\.com\/reset-password\?token=reset%20token/);
});

test('email jobs enqueue asynchronous invocations with the sender job payload', async (t) => {
  const previous = process.env.EMAIL_SENDER_FUNCTION_NAME;
  t.after(() => {
    if (previous === undefined) delete process.env.EMAIL_SENDER_FUNCTION_NAME;
    else process.env.EMAIL_SENDER_FUNCTION_NAME = previous;
  });
  const jobId = randomUUID();
  const message = {
    to: 'agent@example.com',
    subject: 'Verify your email address',
    text: 'Open the link',
    html: '<p>Open the link</p>',
  };

  delete process.env.EMAIL_SENDER_FUNCTION_NAME;
  await assert.rejects(enqueueEmail(jobId, message), /EMAIL_SENDER_FUNCTION_NAME/);

  process.env.EMAIL_SENDER_FUNCTION_NAME = 'test-email-sender';
  const { LambdaClient } = await import('@aws-sdk/client-lambda');
  const send = t.mock.method(LambdaClient.prototype, 'send', async (command, options) => {
    assert.equal(command.input.FunctionName, 'test-email-sender');
    assert.equal(command.input.InvocationType, 'Event');
    assert.ok(options?.abortSignal instanceof AbortSignal);
    assert.deepEqual(
      JSON.parse(command.input.Payload.toString()),
      { operation: 'email.send', jobId, ...message },
    );
    return { StatusCode: 202 };
  });
  await enqueueEmail(jobId, message);

  send.mock.mockImplementation(async () => ({ StatusCode: 200 }));
  await assert.rejects(enqueueEmail(jobId, message), /not accepted/);
  send.mock.mockImplementation(async () => { throw new Error('Permission denied'); });
  await assert.rejects(enqueueEmail(jobId, message), /Permission denied/);
});

test('email completion rejects malformed job ids and statuses', async () => {
  await assert.rejects(
    completeEmailJob({ jobId: 'not-a-uuid', status: 'sent' }),
    /Invalid email job id/,
  );
  await assert.rejects(
    completeEmailJob({ jobId: randomUUID(), status: 'queued' }),
    /Invalid email job status/,
  );
});
