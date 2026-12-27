const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {
  buildVerificationEmail,
  buildPasswordResetEmail,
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
