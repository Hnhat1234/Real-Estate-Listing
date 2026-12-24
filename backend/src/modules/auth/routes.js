const { assertObject, rejectUnknownFields } = require('../../lib/validation');
const express = require('express');
const { getConfig } = require('../../lib/config');
const { getPool, withTransaction } = require('../../lib/db');
const { AppError, validationError, invalidCredentials } = require('../../lib/errors');
const { hashPassword, verifyPassword, verifyDummyPassword } = require('../../lib/password');
const { signAccessToken } = require('../../lib/jwt');
const { randomToken, sha256Hex, uuidv7 } = require('../../lib/tokens');
const {
  buildVerificationEmail,
  buildPasswordResetEmail,
  createEmailJob,
  isEmailSenderConfigured,
  enqueueEmail,
  markEmailJobFailed,
} = require('../../lib/email-jobs');
const { requireAuth } = require('../../middleware/auth');

const router = express.Router();

const USER_RETURNING =
  'id, email, display_name, role, status, email_verified_at, token_version, created_at';

function serializeUser(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name ?? null,
    role: row.role,
    emailVerified: Boolean(row.email_verified_at),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function validateEmail(value) {
  if (typeof value !== 'string') throw validationError('email must be a string.', { field: 'email' });
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw validationError('email must be a valid email address.', { field: 'email' });
  }
  return normalized;
}

function validateLoginName(value) {
  if (typeof value !== 'string') throw validationError('email must be a string.', { field: 'email' });
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > 254) {
    throw validationError('email must be a non-empty string.', { field: 'email' });
  }
  return normalized;
}

function validateNewPassword(value, field = 'password') {
  const { password } = getConfig();
  if (typeof value !== 'string') throw validationError(`${field} must be a string.`, { field });
  if (value.length < password.minLength || value.length > password.maxLength) {
    throw validationError(
      `${field} must be between ${password.minLength} and ${password.maxLength} characters.`,
      { field },
    );
  }
  return value;
}

function validateDisplayName(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw validationError('displayName must be a non-empty string.', { field: 'displayName' });
  }
  return value.trim();
}

async function createSession(db, user) {
  const { jwt } = getConfig();
  const refreshToken = randomToken();
  const familyId = uuidv7();
  const expiresAt = new Date(Date.now() + jwt.refreshTtlDays * 24 * 60 * 60 * 1000);

  await db.query(
    `INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [uuidv7(), user.id, familyId, sha256Hex(refreshToken), expiresAt],
  );

  const accessToken = await signAccessToken(user, familyId);
  return {
    user: serializeUser(user),
    accessToken,
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: jwt.accessTtlSeconds,
  };
}

async function createOneTimeToken(db, userId, purpose, ttlMs) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + ttlMs);
  await db.query(
    `INSERT INTO one_time_tokens (id, user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [uuidv7(), userId, purpose, sha256Hex(token), expiresAt],
  );
  return token;
}

function newVerificationToken(ttlMs) {
  const token = randomToken();
  return {
    token,
    tokenHash: sha256Hex(token),
    expiresAt: new Date(Date.now() + ttlMs),
  };
}

function logDevToken(req, purpose, token, extra = {}) {
  if (getConfig().nodeEnv === 'production') return;
  console.log(
    JSON.stringify({
      level: 'info',
      requestId: req.id,
      purpose,
      token,
      ...extra,
    }),
  );
}

async function safeMarkEmailJobFailed(jobId, error) {
  try {
    await markEmailJobFailed(jobId, error);
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      jobId,
      message: err?.message || 'Email job status update failed.',
    }));
  }
}

async function deliverEmail(req, { jobId, purpose, token, userId, pendingRegistrationId, to, content }) {
  if (!isEmailSenderConfigured()) {
    logDevToken(req, purpose, token, { userId, pendingRegistrationId });
    await safeMarkEmailJobFailed(jobId, 'Email sender is not configured.');
    return;
  }
  try {
    await enqueueEmail(jobId, { to, ...content });
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      requestId: req.id,
      purpose,
      jobId,
      message: err?.message || 'Email job dispatch failed.',
    }));
    await safeMarkEmailJobFailed(jobId, 'Email sender invocation failed.');
  }
}

router.post('/auth/register', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['email', 'password', 'displayName']);

  const email = validateEmail(req.body.email);
  const password = validateNewPassword(req.body.password);
  if (typeof req.body.displayName !== 'string' || req.body.displayName.trim().length === 0) {
    throw validationError('displayName must be a non-empty string.', { field: 'displayName' });
  }
  const displayName = req.body.displayName.trim();
  if (password === email || password === displayName) {
    throw validationError('Password must not equal your email or display name.', { field: 'password' });
  }

  const passwordHash = await hashPassword(password);

  let registration;
  try {
    registration = await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT id FROM users WHERE lower(email) = $1',
        [email],
      );
      if (existing.rows[0]) {
        throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
      }
      const { token, tokenHash, expiresAt } = newVerificationToken(24 * 60 * 60 * 1000);
      const { rows } = await client.query(
        `INSERT INTO pending_registrations
           (id, email, password_hash, display_name, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO UPDATE SET
           password_hash = EXCLUDED.password_hash,
           display_name = EXCLUDED.display_name,
           token_hash = EXCLUDED.token_hash,
           expires_at = EXCLUDED.expires_at,
           updated_at = now()
         RETURNING id`,
        [uuidv7(), email, passwordHash, displayName, tokenHash, expiresAt],
      );
      const pendingId = rows[0].id;
      const emailJobId = await createEmailJob(client, {
        pendingRegistrationId: pendingId,
        recipient: email,
        purpose: 'email_verification',
      });
      return { pendingId, verificationToken: token, emailJobId };
    });
  } catch (err) {
    if (err && err.code === '23505') {
      throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
    }
    throw err;
  }
  await deliverEmail(req, {
    jobId: registration.emailJobId,
    purpose: 'email_verification',
    token: registration.verificationToken,
    pendingRegistrationId: registration.pendingId,
    to: email,
    content: buildVerificationEmail({
      displayName,
      token: registration.verificationToken,
    }),
  });
  res.status(202).json({ message: 'Check your email to verify your account.' });
});

router.post('/auth/login', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['email', 'password']);

  const email = validateLoginName(req.body.email);
  if (typeof req.body.password !== 'string' || req.body.password.length === 0) {
    throw validationError('password must be a non-empty string.', { field: 'password' });
  }

  const { rows } = await getPool().query(
    `SELECT id, email, password_hash, display_name, role, status, email_verified_at,
            token_version, failed_login_count, locked_until, created_at
     FROM users WHERE lower(email) = $1`,
    [email],
  );
  const user = rows[0];

  if (!user) {
    await verifyDummyPassword(req.body.password);
    throw invalidCredentials();
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    throw new AppError('ACCOUNT_LOCKED', 429, 'Account is temporarily locked after failed logins.');
  }

  const valid = await verifyPassword(req.body.password, user.password_hash);
  if (!valid) {
    const { login } = getConfig();
    const attempts = Number(user.failed_login_count || 0) + 1;
    if (attempts >= login.maxAttempts) {
      const lockedUntil = new Date(Date.now() + login.lockMinutes * 60 * 1000);
      await getPool().query(
        `UPDATE users SET failed_login_count = 0, locked_until = $1, updated_at = now() WHERE id = $2`,
        [lockedUntil, user.id],
      );
    } else {
      await getPool().query(
        `UPDATE users SET failed_login_count = $1, updated_at = now() WHERE id = $2`,
        [attempts, user.id],
      );
    }
    throw invalidCredentials();
  }

  if (user.status === 'disabled') {
    throw new AppError('ACCOUNT_DISABLED', 403, 'Account is disabled.');
  }

  await getPool().query(
    `UPDATE users SET failed_login_count = 0, locked_until = NULL, updated_at = now() WHERE id = $1`,
    [user.id],
  );

  if (!user.email_verified_at) {
    throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Email address has not been verified.');
  }

  const auth = await withTransaction((client) => createSession(client, user));
  res.json(auth);
});

router.post('/auth/refresh', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['refreshToken']);
  if (typeof req.body.refreshToken !== 'string' || req.body.refreshToken.length === 0) {
    throw validationError('refreshToken must be a non-empty string.', { field: 'refreshToken' });
  }

  const { jwt } = getConfig();
  const tokenHash = sha256Hex(req.body.refreshToken);

  const outcome = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT rt.id, rt.user_id, rt.family_id, rt.expires_at, rt.revoked_at,
              u.email, u.display_name, u.role, u.status, u.email_verified_at,
              u.token_version, u.created_at
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = $1
       FOR UPDATE OF rt`,
      [tokenHash],
    );
    const row = rows[0];
    if (!row) return { error: 'TOKEN_INVALID' };

    if (row.revoked_at) {
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = now()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [row.family_id],
      );
      return { error: 'TOKEN_REVOKED' };
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return { error: 'TOKEN_EXPIRED' };
    }

    if (row.status === 'disabled') {
      return { error: 'ACCOUNT_DISABLED' };
    }

    if (!row.email_verified_at) {
      return { error: 'EMAIL_NOT_VERIFIED' };
    }

    const newToken = randomToken();
    const newTokenId = uuidv7();
    const expiresAt = new Date(Date.now() + jwt.refreshTtlDays * 24 * 60 * 60 * 1000);
    await client.query(
      `INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [newTokenId, row.user_id, row.family_id, sha256Hex(newToken), expiresAt],
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), replaced_by_id = $1 WHERE id = $2`,
      [newTokenId, row.id],
    );

    const user = {
      id: row.user_id,
      email: row.email,
      display_name: row.display_name,
      role: row.role,
      status: row.status,
      email_verified_at: row.email_verified_at,
      token_version: row.token_version,
      created_at: row.created_at,
    };
    const accessToken = await signAccessToken(user, row.family_id);
    return {
      auth: {
        user: serializeUser(user),
        accessToken,
        refreshToken: newToken,
        tokenType: 'Bearer',
        expiresIn: jwt.accessTtlSeconds,
      },
    };
  });

  if (outcome.error === 'TOKEN_INVALID') {
    throw new AppError('TOKEN_INVALID', 401, 'Invalid refresh token.');
  }
  if (outcome.error === 'TOKEN_REVOKED') {
    throw new AppError('TOKEN_REVOKED', 401, 'Refresh token has been revoked.');
  }
  if (outcome.error === 'TOKEN_EXPIRED') {
    throw new AppError('TOKEN_EXPIRED', 401, 'Refresh token has expired.');
  }
  if (outcome.error === 'ACCOUNT_DISABLED') {
    throw new AppError('ACCOUNT_DISABLED', 403, 'Account is disabled.');
  }
  if (outcome.error === 'EMAIL_NOT_VERIFIED') {
    throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Email address has not been verified.');
  }
  res.json(outcome.auth);
});

router.post('/auth/logout', requireAuth, async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['refreshToken']);
  if (typeof req.body.refreshToken !== 'string' || req.body.refreshToken.length === 0) {
    throw validationError('refreshToken must be a non-empty string.', { field: 'refreshToken' });
  }

  await getPool().query(
    `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now())
     WHERE token_hash = $1 AND user_id = $2`,
    [sha256Hex(req.body.refreshToken), req.user.id],
  );

  res.status(204).end();
});

router.post('/auth/forgot-password', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['email']);
  const email = validateEmail(req.body.email);

  const { rows } = await getPool().query(
    `SELECT id, email, display_name, status, email_verified_at FROM users WHERE lower(email) = $1`,
    [email],
  );
  const user = rows[0];

  if (user) {
    const countResult = await getPool().query(
      `SELECT count(*)::int AS count FROM one_time_tokens
       WHERE user_id = $1 AND purpose = 'password_reset'
         AND created_at > now() - interval '1 hour'`,
      [user.id],
    );
    if (countResult.rows[0].count < 3) {
      const created = await withTransaction(async (client) => {
        const token = await createOneTimeToken(
          client,
          user.id,
          'password_reset',
          60 * 60 * 1000,
        );
        const jobId = await createEmailJob(client, {
          userId: user.id,
          recipient: user.email,
          purpose: 'password_reset',
        });
        return { token, jobId };
      });
      await deliverEmail(req, {
        jobId: created.jobId,
        purpose: 'password_reset',
        token: created.token,
        userId: user.id,
        to: user.email,
        content: buildPasswordResetEmail({
          displayName: user.display_name,
          token: created.token,
        }),
      });
    }
  }

  res.status(202).json({ message: 'If the account exists, a reset link has been sent.' });
});

router.post('/auth/resend-verification', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['email']);
  const email = validateEmail(req.body.email);

  const { rows } = await getPool().query(
    `SELECT id, email, display_name, status, email_verified_at FROM users WHERE lower(email) = $1`,
    [email],
  );
  const user = rows[0];

  if (user && user.status !== 'disabled' && !user.email_verified_at) {
    const countResult = await getPool().query(
      `SELECT count(*)::int AS count FROM one_time_tokens
       WHERE user_id = $1 AND purpose = 'email_verification'
         AND created_at > now() - interval '1 hour'`,
      [user.id],
    );
    if (countResult.rows[0].count < 3) {
      const created = await withTransaction(async (client) => {
        const token = await createOneTimeToken(
          client,
          user.id,
          'email_verification',
          24 * 60 * 60 * 1000,
        );
        const jobId = await createEmailJob(client, {
          userId: user.id,
          recipient: user.email,
          purpose: 'email_verification',
        });
        return { token, jobId };
      });
      await deliverEmail(req, {
        jobId: created.jobId,
        purpose: 'email_verification',
        token: created.token,
        userId: user.id,
        to: user.email,
        content: buildVerificationEmail({
          displayName: user.display_name,
          token: created.token,
        }),
      });
    }
  }

  if (!user) {
    const pendingResult = await getPool().query(
      `SELECT id, email, display_name FROM pending_registrations WHERE email = $1`,
      [email],
    );
    const pending = pendingResult.rows[0];
    if (pending) {
      const countResult = await getPool().query(
        `SELECT count(*)::int AS count FROM email_jobs
         WHERE pending_registration_id = $1 AND purpose = 'email_verification'
           AND created_at > now() - interval '1 hour'`,
        [pending.id],
      );
      if (countResult.rows[0].count < 3) {
        const created = await withTransaction(async (client) => {
          const { token, tokenHash, expiresAt } = newVerificationToken(24 * 60 * 60 * 1000);
          await client.query(
            `UPDATE pending_registrations
             SET token_hash = $2, expires_at = $3, updated_at = now()
             WHERE id = $1`,
            [pending.id, tokenHash, expiresAt],
          );
          const jobId = await createEmailJob(client, {
            pendingRegistrationId: pending.id,
            recipient: pending.email,
            purpose: 'email_verification',
          });
          return { token, jobId };
        });
        await deliverEmail(req, {
          jobId: created.jobId,
          purpose: 'email_verification',
          token: created.token,
          pendingRegistrationId: pending.id,
          to: pending.email,
          content: buildVerificationEmail({
            displayName: pending.display_name,
            token: created.token,
          }),
        });
      }
    }
  }

  res.status(202).json({ message: 'If the account exists, a verification email has been sent.' });
});

router.post('/auth/reset-password', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['token', 'newPassword']);
  if (typeof req.body.token !== 'string' || req.body.token.length === 0) {
    throw validationError('token must be a non-empty string.', { field: 'token' });
  }
  const newPassword = validateNewPassword(req.body.newPassword, 'newPassword');
  const passwordHash = await hashPassword(newPassword);
  const tokenHash = sha256Hex(req.body.token);

  const outcome = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE one_time_tokens SET used_at = now()
       WHERE token_hash = $1 AND purpose = 'password_reset'
         AND used_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [tokenHash],
    );
    if (!rows[0]) return { ok: false };

    const userId = rows[0].user_id;
    await client.query(
      `UPDATE users
       SET password_hash = $1, token_version = token_version + 1,
           failed_login_count = 0, locked_until = NULL, updated_at = now()
       WHERE id = $2`,
      [passwordHash, userId],
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    return { ok: true };
  });

  if (!outcome.ok) {
    throw new AppError('INVALID_RESET_TOKEN', 400, 'Reset token is invalid, used, or expired.');
  }
  res.status(204).end();
});

router.post('/auth/verify-email', async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['token']);
  if (typeof req.body.token !== 'string' || req.body.token.length === 0) {
    throw validationError('token must be a non-empty string.', { field: 'token' });
  }

  const tokenHash = sha256Hex(req.body.token);
  const pendingLookup = await getPool().query(
    `SELECT id, expires_at FROM pending_registrations WHERE token_hash = $1`,
    [tokenHash],
  );
  const pending = pendingLookup.rows[0];
  if (pending) {
    if (new Date(pending.expires_at).getTime() <= Date.now()) {
      throw validationError('Verification token has expired.');
    }
    try {
      await withTransaction(async (client) => {
        const locked = await client.query(
          `SELECT id, email, password_hash, display_name, token_hash, expires_at
           FROM pending_registrations WHERE id = $1 FOR UPDATE`,
          [pending.id],
        );
        const row = locked.rows[0];
        if (!row) return;
        if (new Date(row.expires_at).getTime() <= Date.now()) {
          throw validationError('Verification token has expired.');
        }
        const userId = uuidv7();
        await client.query(
          `INSERT INTO users (id, email, password_hash, display_name, email_verified_at)
           VALUES ($1, $2, $3, $4, now())`,
          [userId, row.email, row.password_hash, row.display_name],
        );
        await client.query(
          `INSERT INTO one_time_tokens (id, user_id, purpose, token_hash, expires_at, used_at)
           VALUES ($1, $2, 'email_verification', $3, $4, now())
           ON CONFLICT (token_hash) DO NOTHING`,
          [uuidv7(), userId, row.token_hash, row.expires_at],
        );
        await client.query(
          `UPDATE email_jobs SET user_id = $2, pending_registration_id = NULL
           WHERE pending_registration_id = $1`,
          [row.id, userId],
        );
        await client.query('DELETE FROM pending_registrations WHERE id = $1', [row.id]);
      });
    } catch (err) {
      if (err && err.code === '23505') {
        throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
      }
      throw err;
    }
    res.status(204).end();
    return;
  }

  const { rows } = await getPool().query(
    `SELECT id, user_id, expires_at, used_at FROM one_time_tokens
     WHERE token_hash = $1 AND purpose = 'email_verification'`,
    [tokenHash],
  );
  const row = rows[0];
  if (!row) {
    throw validationError('Invalid verification token.');
  }
  if (row.used_at) {
    res.status(204).end();
    return;
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    throw validationError('Verification token has expired.');
  }

  await withTransaction(async (client) => {
    const consumed = await client.query(
      `UPDATE one_time_tokens SET used_at = now()
       WHERE id = $1 AND used_at IS NULL
       RETURNING user_id`,
      [row.id],
    );
    if (consumed.rows[0]) {
      await client.query(
        `UPDATE users
         SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
         WHERE id = $1`,
        [row.user_id],
      );
    }
  });

  res.status(204).end();
});

router.patch('/me', requireAuth, async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['displayName', 'email']);
  if (Object.keys(req.body).length === 0) {
    throw validationError('Provide displayName or email to update.');
  }

  const displayName = req.body.displayName === undefined
    ? undefined
    : validateDisplayName(req.body.displayName);
  const email = req.body.email === undefined ? undefined : validateEmail(req.body.email);
  const emailChanged = email !== undefined && email !== req.user.email;

  const sets = [];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (displayName !== undefined) sets.push(`display_name = ${add(displayName)}`);
  if (emailChanged) {
    sets.push(`email = ${add(email)}`);
    sets.push('email_verified_at = NULL');
    sets.push('token_version = token_version + 1');
  }
  if (sets.length === 0) {
    res.json(serializeUser(req.user));
    return;
  }
  sets.push('updated_at = now()');
  const idParam = add(req.user.id);

  let outcome;
  try {
    outcome = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = ${idParam} RETURNING ${USER_RETURNING}`,
        params,
      );
      let verificationToken = null;
      let emailJobId = null;
      if (emailChanged) {
        await client.query(
          `UPDATE one_time_tokens SET used_at = now()
           WHERE user_id = $1 AND purpose = 'email_verification' AND used_at IS NULL`,
          [req.user.id],
        );
        verificationToken = await createOneTimeToken(
          client,
          req.user.id,
          'email_verification',
          24 * 60 * 60 * 1000,
        );
        emailJobId = await createEmailJob(client, {
          userId: req.user.id,
          recipient: email,
          purpose: 'email_verification',
        });
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = now()
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [req.user.id],
        );
      }
      return { user: rows[0], verificationToken, emailJobId };
    });
  } catch (err) {
    if (err && err.code === '23505') {
      throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
    }
    throw err;
  }

  if (outcome.verificationToken) {
    await deliverEmail(req, {
      jobId: outcome.emailJobId,
      purpose: 'email_verification',
      token: outcome.verificationToken,
      userId: req.user.id,
      to: outcome.user.email,
      content: buildVerificationEmail({
        displayName: outcome.user.display_name,
        token: outcome.verificationToken,
      }),
    });
  }
  res.json(serializeUser(outcome.user));
});

router.patch('/me/password', requireAuth, async (req, res) => {
  assertObject(req.body);
  rejectUnknownFields(req.body, ['currentPassword', 'newPassword']);
  if (typeof req.body.currentPassword !== 'string' || req.body.currentPassword.length === 0) {
    throw validationError('currentPassword must be a non-empty string.', { field: 'currentPassword' });
  }
  const newPassword = validateNewPassword(req.body.newPassword, 'newPassword');
  if (newPassword === req.user.email || newPassword === req.user.display_name) {
    throw validationError('Password must not equal your email or display name.', { field: 'newPassword' });
  }

  const valid = await verifyPassword(req.body.currentPassword, req.user.password_hash);
  if (!valid) {
    throw new AppError('INVALID_CREDENTIALS', 401, 'Current password is incorrect.');
  }
  const passwordHash = await hashPassword(newPassword);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE users
       SET password_hash = $1, token_version = token_version + 1,
           failed_login_count = 0, locked_until = NULL, updated_at = now()
       WHERE id = $2`,
      [passwordHash, req.user.id],
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [req.user.id],
    );
  });

  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => {
  res.json(serializeUser(req.user));
});

module.exports = router;
