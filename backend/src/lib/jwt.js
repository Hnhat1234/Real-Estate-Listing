const { getConfig } = require('./config');

let josePromise;

function loadJose() {
  if (!josePromise) {
    josePromise = import('jose');
  }
  return josePromise;
}

function getSigningKey() {
  const { jwt } = getConfig();
  if (!jwt.secret) {
    throw new Error('AUTH_JWT_SECRET is not configured.');
  }
  return new TextEncoder().encode(jwt.secret);
}

async function signAccessToken(user, sid) {
  const { SignJWT } = await loadJose();
  const { jwt } = getConfig();
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role: user.role, sid, ver: user.token_version })
    .setProtectedHeader({ alg: 'HS256', kid: jwt.kid, typ: 'JWT' })
    .setIssuer(jwt.issuer)
    .setAudience(jwt.audience)
    .setSubject(user.id)
    .setIssuedAt(now)
    .setExpirationTime(now + jwt.accessTtlSeconds)
    .sign(getSigningKey());
}

async function verifyAccessToken(token) {
  const { jwtVerify } = await loadJose();
  const { jwt } = getConfig();
  const { payload } = await jwtVerify(token, getSigningKey(), {
    algorithms: ['HS256'],
    issuer: jwt.issuer,
    audience: jwt.audience,
  });
  return {
    userId: payload.sub,
    role: payload.role,
    sid: payload.sid,
    ver: payload.ver,
  };
}

module.exports = { signAccessToken, verifyAccessToken };
