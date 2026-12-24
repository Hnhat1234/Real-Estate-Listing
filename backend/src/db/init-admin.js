const { getConfig } = require('../lib/config');
const { closePool, getPool } = require('../lib/db');
const { hashPassword, verifyPassword } = require('../lib/password');
const { uuidv7 } = require('../lib/tokens');

const ADMIN_USERNAME = 'admin';
const ADMIN_DISPLAY_NAME = 'admin';

function validatePassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('ADMIN_PASSWORD is required.');
  }
  const { password: policy } = getConfig();
  if (password.length < policy.minLength || password.length > policy.maxLength) {
    throw new Error(
      `ADMIN_PASSWORD must be between ${policy.minLength} and ${policy.maxLength} characters.`,
    );
  }
  if (password === ADMIN_USERNAME || password === ADMIN_DISPLAY_NAME) {
    throw new Error('ADMIN_PASSWORD must not equal the admin name.');
  }
  return password;
}

async function initAdmin({ pool = getPool(), env = process.env, log = console.log } = {}) {
  const password = validatePassword(env.ADMIN_PASSWORD);

  const { rows } = await pool.query(
    'SELECT id, role, status, password_hash FROM users WHERE lower(email) = $1',
    [ADMIN_USERNAME],
  );
  const existing = rows[0];

  if (existing) {
    const passwordMatches = await verifyPassword(password, existing.password_hash);
    if (existing.role === 'admin' && existing.status === 'active' && passwordMatches) {
      return { created: false, updated: false, id: existing.id, username: ADMIN_USERNAME };
    }

    const passwordHash = passwordMatches ? existing.password_hash : await hashPassword(password);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE users
         SET role = 'admin', status = 'active', password_hash = $2,
             email_verified_at = COALESCE(email_verified_at, now()),
             token_version = token_version + 1, updated_at = now()
         WHERE id = $1`,
        [existing.id, passwordHash],
      );
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [existing.id],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    log(`Admin account updated: ${ADMIN_USERNAME}`);
    return { created: false, updated: true, id: existing.id, username: ADMIN_USERNAME };
  }

  const id = uuidv7();
  const passwordHash = await hashPassword(password);
  await pool.query(
    `INSERT INTO users (id, email, password_hash, display_name, role, status, email_verified_at)
     VALUES ($1, $2, $3, $4, 'admin', 'active', now())`,
    [id, ADMIN_USERNAME, passwordHash, ADMIN_DISPLAY_NAME],
  );
  log(`Admin account initialized: ${ADMIN_USERNAME}`);
  return { created: true, updated: false, id, username: ADMIN_USERNAME };
}

async function main() {
  try {
    await initAdmin();
  } catch (err) {
    console.error(`admin initialization failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

if (require.main === module) {
  main();
}

module.exports = { initAdmin };
