const { getConfig } = require('./config');
const { getPool } = require('./db');
const { isUuid } = require('./validation');
const { uuidv7 } = require('./tokens');

let client;

const DEFAULT_INVOKE_TIMEOUT_MS = 5000;

function invokeTimeoutMs() {
  const value = Number(process.env.EMAIL_INVOKE_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_INVOKE_TIMEOUT_MS;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function siteBaseUrl() {
  return getConfig().email.siteUrl.replace(/\/+$/, '');
}

function buildVerificationEmail({ displayName, token }) {
  const link = `${siteBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  const name = displayName || 'there';
  const subject = 'Verify your email address';
  const text = [
    `Hi ${name},`,
    '',
    'Confirm your email address by opening this link:',
    link,
    '',
    'This link expires in 24 hours.',
    '',
    'If you did not create an account, you can ignore this email.',
  ].join('\n');
  const html = [
    `<p>Hi ${escapeHtml(name)},</p>`,
    '<p>Confirm your email address by opening this link:</p>',
    `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
    '<p>This link expires in 24 hours.</p>',
    '<p>If you did not create an account, you can ignore this email.</p>',
  ].join('');
  return { subject, text, html };
}

function buildPasswordResetEmail({ displayName, token }) {
  const link = `${siteBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  const name = displayName || 'there';
  const subject = 'Reset your password';
  const text = [
    `Hi ${name},`,
    '',
    'We received a request to reset your password. Open this link to choose a new password:',
    link,
    '',
    'This link expires in 1 hour.',
    '',
    'If you did not request a password reset, you can ignore this email.',
  ].join('\n');
  const html = [
    `<p>Hi ${escapeHtml(name)},</p>`,
    '<p>We received a request to reset your password. Open this link to choose a new password:</p>',
    `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
    '<p>This link expires in 1 hour.</p>',
    '<p>If you did not request a password reset, you can ignore this email.</p>',
  ].join('');
  return { subject, text, html };
}

async function createEmailJob(db, { userId = null, pendingRegistrationId = null, recipient, purpose }) {
  if (!userId && !pendingRegistrationId) {
    throw new Error('Email job requires a user or pending registration.');
  }
  const id = uuidv7();
  await db.query(
    `INSERT INTO email_jobs (id, user_id, pending_registration_id, purpose, recipient_email)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, userId, pendingRegistrationId, purpose, recipient],
  );
  return id;
}

function isEmailSenderConfigured() {
  return Boolean(getConfig().email.senderFunctionName);
}

async function enqueueEmail(jobId, message) {
  const functionName = getConfig().email.senderFunctionName;
  if (!functionName) throw new Error('EMAIL_SENDER_FUNCTION_NAME is not configured.');
  const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
  if (!client) client = new LambdaClient({ region: getConfig().media.region });
  const result = await client.send(new InvokeCommand({
    FunctionName: functionName,
    InvocationType: 'Event',
    Payload: Buffer.from(JSON.stringify({ operation: 'email.send', jobId, ...message })),
  }), { abortSignal: AbortSignal.timeout(invokeTimeoutMs()) });
  if (result.StatusCode !== 202) throw new Error('Email invocation was not accepted.');
}

async function markEmailJobFailed(jobId, error) {
  await getPool().query(
    `UPDATE email_jobs SET status = 'failed', error = $2, updated_at = now()
     WHERE id = $1 AND status <> 'sent'`,
    [jobId, String(error).slice(0, 1000)],
  );
}

async function completeEmailJob({ jobId, status, error }) {
  if (!isUuid(jobId)) throw new Error('Invalid email job id.');
  if (status !== 'sent' && status !== 'failed') throw new Error('Invalid email job status.');
  const failure = status === 'failed'
    ? (typeof error === 'string' && error.trim()
      ? error.trim().slice(0, 1000)
      : 'Email delivery failed.')
    : null;
  const { rows } = await getPool().query(
    `UPDATE email_jobs
     SET status = $2, error = $3,
         sent_at = CASE WHEN $2 = 'sent' THEN COALESCE(sent_at, now()) ELSE NULL END,
         updated_at = now()
     WHERE id = $1 AND status <> 'sent'
     RETURNING id, status`,
    [jobId, status, failure],
  );
  return { ok: true, updated: rows.length > 0, status: rows[0]?.status ?? null };
}

module.exports = {
  buildVerificationEmail,
  buildPasswordResetEmail,
  createEmailJob,
  isEmailSenderConfigured,
  enqueueEmail,
  markEmailJobFailed,
  completeEmailJob,
};
