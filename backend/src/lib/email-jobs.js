const { getConfig } = require('./config');
const { getPool, withTransaction } = require('./db');
const { isUuid } = require('./validation');
const { randomToken, sha256Hex, uuidv7 } = require('./tokens');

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

const EMAIL_PURPOSES = ['email_verification', 'password_reset'];

function normalizeEmail(value) {
  if (typeof value !== 'string') throw new Error('Invalid email.');
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Invalid email.');
  }
  return email;
}

async function recentJobCount(db, column, id, purpose) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS count FROM email_jobs
     WHERE ${column} = $1 AND purpose = $2 AND status <> 'failed'
       AND created_at > now() - interval '1 hour'`,
    [id, purpose],
  );
  return rows[0].count;
}

async function prepareEmail({ email: rawEmail, purpose }) {
  if (!EMAIL_PURPOSES.includes(purpose)) throw new Error('Invalid email purpose.');
  const email = normalizeEmail(rawEmail);
  const db = getPool();

  const { rows: userRows } = await db.query(
    `SELECT id, email, display_name, status, email_verified_at FROM users WHERE lower(email) = $1`,
    [email],
  );
  const user = userRows[0];

  if (purpose === 'password_reset') {
    if (!user) return { skipped: true };
    if (await recentJobCount(db, 'user_id', user.id, purpose) >= 3) return { skipped: true };
    return withTransaction(async (client) => {
      const token = randomToken();
      await client.query(
        `INSERT INTO one_time_tokens (id, user_id, purpose, token_hash, expires_at)
         VALUES ($1, $2, 'password_reset', $3, $4)`,
        [uuidv7(), user.id, sha256Hex(token), new Date(Date.now() + 60 * 60 * 1000)],
      );
      const jobId = await createEmailJob(client, {
        userId: user.id,
        recipient: user.email,
        purpose: 'password_reset',
      });
      return {
        job: {
          jobId,
          to: user.email,
          ...buildPasswordResetEmail({ displayName: user.display_name, token }),
        },
      };
    });
  }

  if (user) {
    if (user.status === 'disabled' || user.email_verified_at) return { skipped: true };
    if (await recentJobCount(db, 'user_id', user.id, purpose) >= 3) return { skipped: true };
    return withTransaction(async (client) => {
      const token = randomToken();
      await client.query(
        `INSERT INTO one_time_tokens (id, user_id, purpose, token_hash, expires_at)
         VALUES ($1, $2, 'email_verification', $3, $4)`,
        [uuidv7(), user.id, sha256Hex(token), new Date(Date.now() + 24 * 60 * 60 * 1000)],
      );
      const jobId = await createEmailJob(client, {
        userId: user.id,
        recipient: user.email,
        purpose: 'email_verification',
      });
      return {
        job: {
          jobId,
          to: user.email,
          ...buildVerificationEmail({ displayName: user.display_name, token }),
        },
      };
    });
  }

  const { rows: pendingRows } = await db.query(
    `SELECT id, email, display_name FROM pending_registrations WHERE email = $1`,
    [email],
  );
  const pending = pendingRows[0];
  if (!pending) return { skipped: true };
  if (await recentJobCount(db, 'pending_registration_id', pending.id, purpose) >= 3) {
    return { skipped: true };
  }
  return withTransaction(async (client) => {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await client.query(
      `UPDATE pending_registrations
       SET token_hash = $2, expires_at = $3, updated_at = now()
       WHERE id = $1`,
      [pending.id, sha256Hex(token), expiresAt],
    );
    const jobId = await createEmailJob(client, {
      pendingRegistrationId: pending.id,
      recipient: pending.email,
      purpose: 'email_verification',
    });
    return {
      job: {
        jobId,
        to: pending.email,
        ...buildVerificationEmail({ displayName: pending.display_name, token }),
      },
    };
  });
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
  prepareEmail,
  completeEmailJob,
};
