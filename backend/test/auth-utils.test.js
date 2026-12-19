const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword } = require('../src/lib/password');
const { signAccessToken, verifyAccessToken } = require('../src/lib/jwt');
const { uuidv7, randomToken, sha256Hex } = require('../src/lib/tokens');

test('scrypt password hash round trips and rejects wrong password', async () => {
  const hash = await hashPassword('correct horse battery staple');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyPassword('correct horse battery staple', hash), true);
  assert.equal(await verifyPassword('wrong password value', hash), false);
});

test('HS256 access token carries claims and verifies', async () => {
  process.env.AUTH_JWT_SECRET = 'test-secret-value-for-unit-tests';
  const user = { id: uuidv7(), role: 'agent', token_version: 3 };
  const token = await signAccessToken(user, uuidv7());
  const claims = await verifyAccessToken(token);
  assert.equal(claims.userId, user.id);
  assert.equal(claims.role, 'agent');
  assert.equal(claims.ver, 3);
});

test('token helpers produce expected formats', () => {
  const id = uuidv7();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const token = randomToken();
  assert.equal(sha256Hex(token).length, 64);
});
