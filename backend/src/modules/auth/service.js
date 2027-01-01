const { getConfig } = require('../../lib/config');
const { getPool, withTransaction } = require('../../lib/db');
const { AppError, validationError, invalidCredentials } = require('../../lib/errors');
const { hashPassword, verifyPassword, verifyDummyPassword } = require('../../lib/password');
const { signAccessToken } = require('../../lib/jwt');
const { randomToken, sha256Hex, uuidv7 } = require('../../lib/tokens');
const { USER_RETURNING, serializeUser } = require('./serializers');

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

function newVerificationToken(ttlMs) {
  const token = randomToken();
  return {
    token,
    tokenHash: sha256Hex(token),
    expiresAt: new Date(Date.now() + ttlMs),
  };
}

async function register({ email, password, displayName }) {
  const passwordHash = await hashPassword(password);

  try {
    await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT id FROM users WHERE lower(email) = $1',
        [email],
      );
      if (existing.rows[0]) {
        throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
      }
      const { tokenHash, expiresAt } = newVerificationToken(24 * 60 * 60 * 1000);
      await client.query(
        `INSERT INTO pending_registrations
           (id, email, password_hash, display_name, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO UPDATE SET
           password_hash = EXCLUDED.password_hash,
           display_name = EXCLUDED.display_name,
           token_hash = EXCLUDED.token_hash,
           expires_at = EXCLUDED.expires_at,
           updated_at = now()`,
        [uuidv7(), email, passwordHash, displayName, tokenHash, expiresAt],
      );
    });
  } catch (err) {
    if (err && err.code === '23505') {
      throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
    }
    throw err;
  }
}

async function login({ email, password }) {
  const { rows } = await getPool().query(
    `SELECT id, email, password_hash, display_name, role, status, email_verified_at,
            token_version, failed_login_count, locked_until, created_at
     FROM users WHERE lower(email) = $1`,
    [email],
  );
  const user = rows[0];

  if (!user) {
    await verifyDummyPassword(password);
    throw invalidCredentials();
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    throw new AppError('ACCOUNT_LOCKED', 429, 'Account is temporarily locked after failed logins.');
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    const { login: loginPolicy } = getConfig();
    const attempts = Number(user.failed_login_count || 0) + 1;
    if (attempts >= loginPolicy.maxAttempts) {
      const lockedUntil = new Date(Date.now() + loginPolicy.lockMinutes * 60 * 1000);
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

  return withTransaction((client) => createSession(client, user));
}

async function refresh({ refreshToken }) {
  const { jwt } = getConfig();
  const tokenHash = sha256Hex(refreshToken);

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
  return outcome.auth;
}

async function logout(user, { refreshToken }) {
  await getPool().query(
    `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now())
     WHERE token_hash = $1 AND user_id = $2`,
    [sha256Hex(refreshToken), user.id],
  );
}

async function resetPassword({ token, newPassword }) {
  const passwordHash = await hashPassword(newPassword);
  const tokenHash = sha256Hex(token);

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
}

async function verifyEmail({ token }) {
  const tokenHash = sha256Hex(token);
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
}

async function updateMe(user, { displayName, email }) {
  const emailChanged = email !== undefined && email !== user.email;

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
    return serializeUser(user);
  }
  sets.push('updated_at = now()');
  const idParam = add(user.id);

  let outcome;
  try {
    outcome = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = ${idParam} RETURNING ${USER_RETURNING}`,
        params,
      );
      if (emailChanged) {
        await client.query(
          `UPDATE one_time_tokens SET used_at = now()
           WHERE user_id = $1 AND purpose = 'email_verification' AND used_at IS NULL`,
          [user.id],
        );
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = now()
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [user.id],
        );
      }
      return { user: rows[0] };
    });
  } catch (err) {
    if (err && err.code === '23505') {
      throw new AppError('EMAIL_ALREADY_REGISTERED', 409, 'Email is already registered.');
    }
    throw err;
  }

  return serializeUser(outcome.user);
}

async function changePassword(user, { currentPassword, newPassword }) {
  if (newPassword === user.email || newPassword === user.display_name) {
    throw validationError('Password must not equal your email or display name.', { field: 'newPassword' });
  }

  const valid = await verifyPassword(currentPassword, user.password_hash);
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
      [passwordHash, user.id],
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id],
    );
  });
}

function getMe(user) {
  return serializeUser(user);
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  resetPassword,
  verifyEmail,
  updateMe,
  changePassword,
  getMe,
};
