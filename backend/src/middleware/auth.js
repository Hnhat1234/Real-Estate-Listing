const { AppError } = require('../lib/errors');
const { verifyAccessToken } = require('../lib/jwt');
const { getPool } = require('../lib/db');

const USER_COLUMNS =
  'id, email, password_hash, display_name, role, status, email_verified_at, token_version, failed_login_count, locked_until, created_at';

async function requireAuth(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    if (!header.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED', 401, 'Missing or invalid Authorization header.');
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('UNAUTHORIZED', 401, 'Missing or invalid Authorization header.');
    }

    let claims;
    try {
      claims = await verifyAccessToken(token);
    } catch (err) {
      if (err && (err.code === 'ERR_JWT_EXPIRED' || err.name === 'JWTExpired')) {
        throw new AppError('TOKEN_EXPIRED', 401, 'Access token has expired.');
      }
      throw new AppError('TOKEN_INVALID', 401, 'Invalid access token.');
    }

    const { rows } = await getPool().query(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
      [claims.userId],
    );
    const user = rows[0];
    if (!user) {
      throw new AppError('UNAUTHORIZED', 401, 'Invalid access token.');
    }
    if (user.status === 'disabled') {
      throw new AppError('ACCOUNT_DISABLED', 403, 'Account is disabled.');
    }
    if (!user.email_verified_at) {
      throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Email address has not been verified.');
    }
    if (user.token_version !== claims.ver) {
      throw new AppError('TOKEN_REVOKED', 401, 'Token has been revoked.');
    }

    req.user = user;
    req.auth = claims;
    next();
  } catch (err) {
    next(err);
  }
}

async function optionalAuth(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    if (!header.startsWith('Bearer ')) {
      next();
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next();
      return;
    }

    let claims;
    try {
      claims = await verifyAccessToken(token);
    } catch {
      next();
      return;
    }

    const { rows } = await getPool().query(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
      [claims.userId],
    );
    const user = rows[0];
    if (!user || user.status === 'disabled' || !user.email_verified_at ||
        user.token_version !== claims.ver) {
      next();
      return;
    }

    req.user = user;
    req.auth = claims;
    next();
  } catch (err) {
    next(err);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      next(new AppError('UNAUTHORIZED', 401, 'Missing or invalid Authorization header.'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError('FORBIDDEN', 403, 'You do not have permission to perform this action.'));
      return;
    }
    next();
  };
}

module.exports = { requireAuth, optionalAuth, requireRole, USER_COLUMNS };
