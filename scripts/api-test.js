const { randomUUID, randomBytes } = require('node:crypto');

const BASE_URL = proccess.env.BASE_URL;

const TIMEOUT_MS = Number(process.env.API_TEST_TIMEOUT_MS) || 20000;
const USER_EMAIL = process.env.API_TEST_EMAIL;
const USER_PASSWORD = process.env.API_TEST_PASSWORD;
const ADMIN_EMAIL = process.env.API_TEST_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.API_TEST_ADMIN_PASSWORD;

const results = [];

class SkipError extends Error {}

function skip(reason) {
  throw new SkipError(reason);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function preview(res) {
  const text = res.text ?? '';
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

function assertStatus(res, expected, name = '') {
  assert(
    res.status === expected,
    `${name}expected HTTP ${expected}, got ${res.status}: ${preview(res)}`,
  );
}

function assertError(res, status, code, name = '') {
  assert(res.status === status, `${name}expected HTTP ${status}, got ${res.status}: ${preview(res)}`);
  const err = res.body && res.body.error;
  assert(err && typeof err === 'object', `${name}expected error envelope, got: ${preview(res)}`);
  assert(err.code === code, `${name}expected error code ${code}, got ${err.code}: ${preview(res)}`);
  assert(typeof err.message === 'string' && err.message.length > 0, `${name}error.message missing`);
  assert(typeof err.requestId === 'string' && err.requestId.length > 0, `${name}error.requestId missing`);
}

function assertUnauthorized(res, code) {
  if (code) {
    assertError(res, 401, code);
    return;
  }
  assert(res.status === 401, `expected HTTP 401, got ${res.status}: ${preview(res)}`);
}

async function request(method, path, { token, body, headers = {} } = {}) {
  const url = `${BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  const requestHeaders = { ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
    if (Buffer.isBuffer(body) || body instanceof Uint8Array) {
      payload = body;
    } else if (typeof body === 'string') {
      payload = body;
      requestHeaders['Content-Type'] = requestHeaders['Content-Type'] || 'application/json';
    } else {
      payload = JSON.stringify(body);
      requestHeaders['Content-Type'] = requestHeaders['Content-Type'] || 'application/json';
    }
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: payload,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`${method} ${path} request failed: ${err.message}`);
  }

  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  return { status: response.status, headers: response.headers, body: json, text };
}

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, status: 'PASS' });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    if (err instanceof SkipError) {
      results.push({ name, status: 'SKIP', reason: err.message });
      console.log(`  SKIP  ${name} (${err.message})`);
    } else {
      results.push({ name, status: 'FAIL', error: err.message });
      console.log(`  FAIL  ${name}\n        ${err.message}`);
    }
  }
}

function section(title) {
  console.log(`\n== ${title} ==`);
}

function uniqueEmail(prefix) {
  return `${prefix}-${Date.now()}-${randomBytes(4).toString('hex')}@example.com`;
}

function listingPayload(stamp) {
  return {
    title: `API test listing ${stamp}`,
    description: 'Created by scripts/api-test.js',
    propertyType: 'apartment',
    priceAmount: 250000,
    currency: 'USD',
    bedrooms: 2,
    bathrooms: 1.5,
    areaSqm: 78,
    address: {
      line1: '12 Nguyen Van Huong',
      city: 'District 2',
      state: 'Ho Chi Minh City',
      postalCode: '700000',
      country: 'VN',
    },
    lat: 10.7876,
    lng: 106.7342,
  };
}

async function publicReadTests() {
  section('Health and public reads');

  await test('GET /health returns 200 with status ok', async () => {
    const res = await request('GET', '/health');
    assertStatus(res, 200);
    assert(res.body && res.body.status === 'ok', `unexpected body: ${preview(res)}`);
  });

  await test('GET unknown route returns 404 NOT_FOUND', async () => {
    const res = await request('GET', '/definitely-not-a-route');
    assertError(res, 404, 'NOT_FOUND');
  });

  await test('GET /listings returns paginated data', async () => {
    const res = await request('GET', '/listings');
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
    assert(
      res.body?.nextCursor === null || typeof res.body?.nextCursor === 'string',
      'nextCursor must be null or string',
    );
    for (const item of res.body.data.slice(0, 5)) {
      assert(typeof item.id === 'string', 'listing.id missing');
      assert(typeof item.title === 'string', 'listing.title missing');
      assert(item.status === 'published', `public listing status must be published, got ${item.status}`);
      assert(typeof item.priceAmount === 'number', 'listing.priceAmount missing');
    }
  });

  await test('GET /listings respects limit and sort', async () => {
    const res = await request('GET', '/listings?limit=5&sort=newest');
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
    assert(res.body.data.length <= 5, 'limit=5 must return at most 5 items');
  });

  await test('GET /listings accepts filters and comma-separated propertyType', async () => {
    const res = await request(
      'GET',
      '/listings?propertyType=apartment,house&sort=price_asc&bedrooms=2&limit=10',
    );
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
  });

  await test('GET /listings full-text query returns 200', async () => {
    const res = await request('GET', '/listings?q=apartment&limit=10');
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
  });

  await test('GET /listings with valid price filter + currency returns 200', async () => {
    const res = await request('GET', '/listings?minPrice=100000&maxPrice=400000&currency=USD');
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
  });

  await test('GET /listings rejects limit=0', async () => {
    const res = await request('GET', '/listings?limit=0');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings rejects limit=101', async () => {
    const res = await request('GET', '/listings?limit=101');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings rejects unknown query parameter', async () => {
    const res = await request('GET', '/listings?unknown=1');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings rejects sort=distance without lat/lng', async () => {
    const res = await request('GET', '/listings?sort=distance');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings rejects price filter without currency', async () => {
    const res = await request('GET', '/listings?minPrice=100000');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings rejects partial geo parameters', async () => {
    const res = await request('GET', '/listings?lat=10.7&lng=106.7');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings/{id} returns 404 for missing listing', async () => {
    const res = await request('GET', `/listings/${randomUUID()}`);
    assertError(res, 404, 'LISTING_NOT_FOUND');
  });

  await test('GET /listings/{id} returns 404 for malformed id', async () => {
    const res = await request('GET', '/listings/not-a-uuid');
    assertError(res, 404, 'LISTING_NOT_FOUND');
  });

  await test('GET /locations/suggest returns matches array', async () => {
    const res = await request('GET', '/locations/suggest?q=ho&limit=5');
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
    assert(res.body.data.length <= 5, 'limit=5 must return at most 5 items');
    for (const item of res.body.data) {
      assert(typeof item.city === 'string', 'location.city missing');
      assert(typeof item.country === 'string', 'location.country missing');
      assert(typeof item.lat === 'number', 'location.lat missing');
      assert(typeof item.lng === 'number', 'location.lng missing');
    }
  });

  await test('GET /locations/suggest requires q', async () => {
    const res = await request('GET', '/locations/suggest');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /locations/suggest rejects limit above 20', async () => {
    const res = await request('GET', '/locations/suggest?q=ho&limit=50');
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /locations/suggest rejects unknown query parameter', async () => {
    const res = await request('GET', '/locations/suggest?q=ho&extra=1');
    assertError(res, 400, 'VALIDATION_FAILED');
  });
}

async function publicAuthTests() {
  section('Public auth validation');

  await test('POST /auth/register rejects short password', async () => {
    const res = await request('POST', '/auth/register', {
      body: { email: uniqueEmail('short'), password: 'short', displayName: 'Test User' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/register rejects unknown fields', async () => {
    const res = await request('POST', '/auth/register', {
      body: {
        email: uniqueEmail('unknown'),
        password: 'correct horse battery staple',
        displayName: 'Test User',
        role: 'admin',
      },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/register rejects password equal to email', async () => {
    const email = uniqueEmail('same');
    const res = await request('POST', '/auth/register', {
      body: { email, password: email, displayName: 'Test User' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/register accepts a valid pending registration', async () => {
    const res = await request('POST', '/auth/register', {
      body: {
        email: uniqueEmail('pending'),
        password: 'correct horse battery staple',
        displayName: 'Test User',
      },
    });
    assertStatus(res, 202);
    assert(
      typeof res.body?.message === 'string' && res.body.message.length > 0,
      `expected message: ${preview(res)}`,
    );
  });

  await test('POST /auth/login rejects unknown credentials', async () => {
    const res = await request('POST', '/auth/login', {
      body: { email: uniqueEmail('missing'), password: 'correct horse battery staple' },
    });
    assertError(res, 401, 'INVALID_CREDENTIALS');
  });

  await test('POST /auth/login rejects unknown fields', async () => {
    const res = await request('POST', '/auth/login', {
      body: { email: uniqueEmail('login'), password: 'correct horse battery staple', extra: true },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/login rejects empty password', async () => {
    const res = await request('POST', '/auth/login', {
      body: { email: uniqueEmail('empty'), password: '' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/refresh rejects unknown refresh token', async () => {
    const res = await request('POST', '/auth/refresh', {
      body: { refreshToken: randomBytes(32).toString('base64url') },
    });
    assertError(res, 401, 'TOKEN_INVALID');
  });

  await test('POST /auth/refresh rejects unknown fields', async () => {
    const res = await request('POST', '/auth/refresh', {
      body: { refreshToken: 'token', extra: true },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/verify-email rejects unknown token', async () => {
    const res = await request('POST', '/auth/verify-email', {
      body: { token: randomBytes(32).toString('base64url') },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /auth/reset-password rejects unknown token', async () => {
    const res = await request('POST', '/auth/reset-password', {
      body: { token: randomBytes(32).toString('base64url'), newPassword: 'a different long password' },
    });
    assertError(res, 400, 'INVALID_RESET_TOKEN');
  });

  await test('POST /emails/send rejects invalid purpose', async () => {
    const res = await request('POST', '/emails/send', {
      body: { email: uniqueEmail('email'), purpose: 'invalid_purpose' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /emails/send returns 202 for unknown email', async () => {
    const res = await request('POST', '/emails/send', {
      body: { email: uniqueEmail('nobody'), purpose: 'password_reset' },
    });
    assertStatus(res, 202);
    assert(
      typeof res.body?.message === 'string' && res.body.message.length > 0,
      `expected generic message: ${preview(res)}`,
    );
  });
}

async function unauthenticatedAccessTests() {
  section('Unauthenticated protected routes');

  const missingCases = [
    ['GET', '/me'],
    ['GET', '/me/listings'],
    ['POST', '/listings'],
    ['PATCH', `/listings/${randomUUID()}`],
    ['DELETE', `/listings/${randomUUID()}`],
    ['POST', `/listings/${randomUUID()}/publish`],
    ['POST', `/listings/${randomUUID()}/archive`],
    ['POST', '/auth/logout'],
    ['GET', '/admin/users'],
    ['GET', '/admin/listings'],
    ['GET', '/admin/images'],
  ];

  for (const [method, path] of missingCases) {
    await test(`${method} ${path} without token returns 401 UNAUTHORIZED`, async () => {
      const res = await request(method, path, {
        body: method === 'POST' || method === 'PATCH' ? {} : undefined,
      });
      assertUnauthorized(res, 'UNAUTHORIZED');
    });
  }

  await test('GET /me with invalid token returns 401 TOKEN_INVALID', async () => {
    const res = await request('GET', '/me', { token: 'not-a-valid-jwt' });
    assertUnauthorized(res, 'TOKEN_INVALID');
  });

  await test('GET /admin/users with invalid token returns 401 TOKEN_INVALID', async () => {
    const res = await request('GET', '/admin/users', { token: 'not-a-valid-jwt' });
    assertUnauthorized(res, 'TOKEN_INVALID');
  });
}

async function authenticatedTests() {
  section('Authenticated user flow');

  const state = {
    accessToken: null,
    refreshToken: null,
    user: null,
    listingId: null,
  };

  await test('POST /auth/login returns tokens', async () => {
    const res = await request('POST', '/auth/login', {
      body: { email: USER_EMAIL, password: USER_PASSWORD },
    });
    assertStatus(res, 200);
    assert(typeof res.body?.accessToken === 'string', 'accessToken missing');
    assert(typeof res.body?.refreshToken === 'string', 'refreshToken missing');
    assert(res.body?.tokenType === 'Bearer', 'tokenType must be Bearer');
    assert(typeof res.body?.expiresIn === 'number', 'expiresIn missing');
    assert(res.body?.user && typeof res.body.user.id === 'string', 'user.id missing');
    assert(res.body.user.email.toLowerCase() === USER_EMAIL.toLowerCase(), 'user email mismatch');
    state.accessToken = res.body.accessToken;
    state.refreshToken = res.body.refreshToken;
    state.user = res.body.user;
  });

  await test('GET /me returns the signed-in profile', async () => {
    if (!state.accessToken) skip('login failed');
    const res = await request('GET', '/me', { token: state.accessToken });
    assertStatus(res, 200);
    assert(res.body?.id === state.user.id, 'profile id mismatch');
    assert(typeof res.body?.email === 'string', 'email missing');
    assert(typeof res.body?.role === 'string', 'role missing');
    assert(typeof res.body?.emailVerified === 'boolean', 'emailVerified missing');
  });

  await test('GET /me/listings returns owned listings for agent/admin', async () => {
    if (!state.accessToken) skip('login failed');
    const res = await request('GET', '/me/listings', { token: state.accessToken });
    if (!['agent', 'admin'].includes(state.user.role)) {
      assertError(res, 403, 'FORBIDDEN');
      return;
    }
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
  });

  await test('PATCH /me rejects unknown fields', async () => {
    if (!state.accessToken) skip('login failed');
    const res = await request('PATCH', '/me', {
      token: state.accessToken,
      body: { role: 'admin' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('PATCH /me/password rejects wrong current password', async () => {
    if (!state.accessToken) skip('login failed');
    const res = await request('PATCH', '/me/password', {
      token: state.accessToken,
      body: { currentPassword: 'definitely-wrong-password', newPassword: 'another long password 123' },
    });
    assertError(res, 401, 'INVALID_CREDENTIALS');
  });

  await test('GET /admin/users forbids non-admin account', async () => {
    if (!state.accessToken) skip('login failed');
    if (state.user.role === 'admin') skip('account is admin');
    const res = await request('GET', '/admin/users', { token: state.accessToken });
    assertError(res, 403, 'FORBIDDEN');
  });

  await test('POST /auth/refresh rotates the refresh token', async () => {
    if (!state.refreshToken) skip('login failed');
    const res = await request('POST', '/auth/refresh', { body: { refreshToken: state.refreshToken } });
    assertStatus(res, 200);
    assert(typeof res.body?.accessToken === 'string', 'accessToken missing');
    assert(typeof res.body?.refreshToken === 'string', 'refreshToken missing');
    assert(res.body.refreshToken !== state.refreshToken, 'refresh token was not rotated');
    state.oldRefreshToken = state.refreshToken;
    state.revokedRefreshToken = res.body.refreshToken;
    state.accessToken = res.body.accessToken;
  });

  await test('POST /auth/refresh detects reuse and revokes the family', async () => {
    if (!state.oldRefreshToken) skip('refresh test failed');
    const res = await request('POST', '/auth/refresh', {
      body: { refreshToken: state.oldRefreshToken },
    });
    assertError(res, 401, 'TOKEN_REVOKED');
  });

  await test('POST /auth/refresh rejects the revoked family token', async () => {
    if (!state.revokedRefreshToken) skip('refresh test failed');
    const res = await request('POST', '/auth/refresh', {
      body: { refreshToken: state.revokedRefreshToken },
    });
    assertError(res, 401, 'TOKEN_REVOKED');
  });

  await test('POST /auth/login creates a fresh session', async () => {
    const res = await request('POST', '/auth/login', {
      body: { email: USER_EMAIL, password: USER_PASSWORD },
    });
    assertStatus(res, 200);
    assert(typeof res.body?.accessToken === 'string', 'accessToken missing');
    assert(typeof res.body?.refreshToken === 'string', 'refreshToken missing');
    state.accessToken = res.body.accessToken;
    state.refreshToken = res.body.refreshToken;
  });

  await test('POST /listings creates a draft listing for agent/admin', async () => {
    if (!state.accessToken) skip('login failed');
    if (!['agent', 'admin'].includes(state.user.role)) skip('account role is not agent/admin');
    const res = await request('POST', '/listings', {
      token: state.accessToken,
      body: listingPayload(Date.now()),
    });
    assertStatus(res, 201);
    assert(typeof res.body?.id === 'string', 'listing.id missing');
    assert(res.body?.status === 'draft', `expected draft, got ${res.body?.status}`);
    state.listingId = res.body.id;
  });

  await test('POST /listings rejects unknown fields', async () => {
    if (!state.accessToken) skip('login failed');
    if (!['agent', 'admin'].includes(state.user.role)) skip('account role is not agent/admin');
    const res = await request('POST', '/listings', {
      token: state.accessToken,
      body: { ...listingPayload(Date.now()), status: 'published' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /listings/{id} returns the owned draft', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('GET', `/listings/${state.listingId}`, { token: state.accessToken });
    assertStatus(res, 200);
    assert(res.body?.id === state.listingId, 'listing id mismatch');
  });

  await test('PATCH /listings/{id} updates title', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('PATCH', `/listings/${state.listingId}`, {
      token: state.accessToken,
      body: { title: `API test updated ${Date.now()}` },
    });
    assertStatus(res, 200);
    assert(res.body?.title.startsWith('API test updated'), 'title was not updated');
  });

  await test('PATCH /listings/{id} rejects direct status changes', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('PATCH', `/listings/${state.listingId}`, {
      token: state.accessToken,
      body: { status: 'published' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /listings/{id}/publish requires a ready image', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('POST', `/listings/${state.listingId}/publish`, {
      token: state.accessToken,
    });
    assertError(res, 409, 'INVALID_STATE_TRANSITION');
    assert(
      Array.isArray(res.body.error.details?.missing) && res.body.error.details.missing.includes('image'),
      `expected missing image detail: ${preview(res)}`,
    );
  });

  await test('POST /listings/{id}/archive requires published state', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('POST', `/listings/${state.listingId}/archive`, {
      token: state.accessToken,
    });
    assertError(res, 409, 'INVALID_STATE_TRANSITION');
  });

  await test('POST /listings/{id}/images rejects invalid content type', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('POST', `/listings/${state.listingId}/images`, {
      token: state.accessToken,
      body: { contentType: 'image/gif', sizeBytes: 1024 },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /listings/{id}/images creates a presigned upload', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('POST', `/listings/${state.listingId}/images`, {
      token: state.accessToken,
      body: { contentType: 'image/jpeg', sizeBytes: 1024 },
    });
    assertStatus(res, 201);
    assert(typeof res.body?.imageId === 'string', 'imageId missing');
    assert(typeof res.body?.uploadUrl === 'string', 'uploadUrl missing');
    assert(res.body?.method === 'PUT', 'method must be PUT');
    assert(typeof res.body?.expiresAt === 'string', 'expiresAt missing');
    state.imageId = res.body.imageId;
  });

  await test('DELETE /listings/{id}/images/{imageId} removes the image', async () => {
    if (!state.listingId || !state.imageId) skip('image not created');
    const res = await request('DELETE', `/listings/${state.listingId}/images/${state.imageId}`, {
      token: state.accessToken,
    });
    assertStatus(res, 204);
  });

  await test('DELETE /listings/{id}/images/{imageId} returns 404 for missing image', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('DELETE', `/listings/${state.listingId}/images/${randomUUID()}`, {
      token: state.accessToken,
    });
    assertError(res, 404, 'IMAGE_NOT_FOUND');
  });

  await test('DELETE /listings/{id} soft-deletes the listing', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('DELETE', `/listings/${state.listingId}`, {
      token: state.accessToken,
    });
    assertStatus(res, 204);
  });

  await test('GET /listings/{id} returns 404 after deletion', async () => {
    if (!state.listingId) skip('listing not created');
    const res = await request('GET', `/listings/${state.listingId}`, { token: state.accessToken });
    assertError(res, 404, 'LISTING_NOT_FOUND');
  });

  await test('POST /auth/logout revokes the refresh token', async () => {
    if (!state.accessToken || !state.refreshToken) skip('login failed');
    const res = await request('POST', '/auth/logout', {
      token: state.accessToken,
      body: { refreshToken: state.refreshToken },
    });
    assertStatus(res, 204);
    state.loggedOut = true;
  });

  await test('POST /auth/refresh fails after logout', async () => {
    if (!state.refreshToken) skip('login failed');
    if (!state.loggedOut) skip('logout failed');
    const res = await request('POST', '/auth/refresh', {
      body: { refreshToken: state.refreshToken },
    });
    assertError(res, 401, 'TOKEN_REVOKED');
  });
}

async function adminTests() {
  section('Admin flow');

  const state = { token: null, user: null };

  await test('Admin login succeeds', async () => {
    const res = await request('POST', '/auth/login', {
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    assertStatus(res, 200);
    assert(typeof res.body?.accessToken === 'string', 'accessToken missing');
    assert(res.body?.user?.role === 'admin', `expected admin role, got ${res.body?.user?.role}`);
    state.token = res.body.accessToken;
    state.user = res.body.user;
  });

  await test('GET /admin/users lists accounts', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('GET', '/admin/users?limit=5', { token: state.token });
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
    assert(
      res.body?.nextCursor === null || typeof res.body?.nextCursor === 'string',
      'nextCursor must be null or string',
    );
  });

  await test('GET /admin/users rejects invalid limit', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('GET', '/admin/users?limit=0', { token: state.token });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('GET /admin/users/{id} returns 404 for missing account', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('GET', `/admin/users/${randomUUID()}`, { token: state.token });
    assertError(res, 404, 'USER_NOT_FOUND');
  });

  await test('GET /admin/listings lists all listings', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('GET', '/admin/listings?limit=5', { token: state.token });
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
  });

  await test('POST /admin/listings/{id}/archive rejects missing reason', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('POST', `/admin/listings/${randomUUID()}/archive`, {
      token: state.token,
      body: {},
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });

  await test('POST /admin/listings/{id}/archive returns 404 for missing listing', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('POST', `/admin/listings/${randomUUID()}/archive`, {
      token: state.token,
      body: { reason: 'API test archive check' },
    });
    assertError(res, 404, 'LISTING_NOT_FOUND');
  });

  await test('GET /admin/images lists images', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('GET', '/admin/images?limit=5', { token: state.token });
    assertStatus(res, 200);
    assert(Array.isArray(res.body?.data), 'data must be an array');
  });

  await test('GET /admin/images/{id} returns 404 for missing image', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('GET', `/admin/images/${randomUUID()}`, { token: state.token });
    assertError(res, 404, 'IMAGE_NOT_FOUND');
  });

  await test('PATCH /admin/images/{id}/moderation rejects invalid decision', async () => {
    if (!state.token) skip('admin login failed');
    const res = await request('PATCH', `/admin/images/${randomUUID()}/moderation`, {
      token: state.token,
      body: { decision: 'maybe', reason: 'API test' },
    });
    assertError(res, 400, 'VALIDATION_FAILED');
  });
}

async function main() {
  console.log(`API test target: ${BASE_URL}`);

  await publicReadTests();
  await publicAuthTests();
  await unauthenticatedAccessTests();

  if (USER_EMAIL && USER_PASSWORD) {
    await authenticatedTests();
  } else {
    section('Authenticated user flow');
    console.log('  SKIP  set API_TEST_EMAIL and API_TEST_PASSWORD to enable');
  }

  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    await adminTests();
  } else {
    section('Admin flow');
    console.log('  SKIP  set API_TEST_ADMIN_EMAIL and API_TEST_ADMIN_PASSWORD to enable');
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const skipped = results.filter((r) => r.status === 'SKIP').length;

  console.log(`\nResult: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  process.exitCode = failed > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(`Fatal: ${err.message}`);
  process.exitCode = 1;
});
