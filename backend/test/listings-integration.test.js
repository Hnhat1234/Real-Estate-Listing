const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

describe('listing APIs with PostgreSQL/PostGIS', { skip: process.env.RUN_LISTING_DB_TESTS !== '1' }, () => {
  const schema = `listing_test_${randomUUID().replaceAll('-', '')}`;
  let control;
  let db;
  let handler;
  let token;
  let agent;

  before(async () => {
    control = new Pool();
    await control.query('CREATE EXTENSION IF NOT EXISTS postgis');
    await control.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await control.query(`CREATE SCHEMA ${schema}`);
    process.env.PGOPTIONS = `-c search_path=${schema},public`;
    process.env.AUTH_JWT_SECRET = 'listing-integration-test-secret-only';
    db = require('../src/lib/db').getPool();
    const databasePath = path.join(__dirname, '../../database');
    await db.query(fs.readFileSync(path.join(databasePath, 'schema.sql'), 'utf8'));
    for (const file of fs.readdirSync(path.join(databasePath, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
      await db.query(fs.readFileSync(path.join(databasePath, 'migrations', file), 'utf8'));
    }
    handler = require('../lambda').handler;
  });

  after(async () => {
    await require('../src/lib/db').closePool();
    if (control) {
      await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await control.end();
    }
    delete process.env.PGOPTIONS;
  });

  beforeEach(async () => {
    await db.query('TRUNCATE users CASCADE');
    agent = (await db.query(`INSERT INTO users(id,email,password_hash,role,email_verified_at)
      VALUES($1,'agent@example.test','unused-test-hash','agent',now()) RETURNING *`, [randomUUID()])).rows[0];
    token = await require('../src/lib/jwt').signAccessToken(agent, randomUUID());
  });

  async function request(method, url, body, authenticated = true) {
    const [pathname, query = ''] = url.split('?');
    const headers = { 'content-type': 'application/json' };
    if (authenticated) headers.authorization = `Bearer ${token}`;
    const response = await handler({
      version: '2.0', rawPath: pathname, rawQueryString: query, headers,
      requestContext: { http: { method, path: pathname }, requestId: 'listing-integration-test' },
      body: body === undefined ? undefined : JSON.stringify(body), isBase64Encoded: false,
    });
    return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
  }

  function listingBody(priceAmount = 100) {
    return {
      title: 'Fixture riverside apartment', propertyType: 'apartment', priceAmount, currency: 'USD',
      areaSqm: 80, address: { city: 'Fixture City', country: 'ZZ' }, lat: 10, lng: 20,
    };
  }

  async function addListing({ time = '2026-12-01T00:00:00.123100Z', price = 100, status = 'published' } = {}) {
    const id = randomUUID();
    await db.query(`INSERT INTO listings(id,owner_id,title,property_type,status,price_amount,currency,
      area_sqm,city,country,location,created_at,published_at)
      VALUES($1,$2,'Fixture riverside apartment','apartment',$3::listing_status,$4,'USD',80,'Fixture City','ZZ',
        ST_SetSRID(ST_MakePoint(20,10),4326)::geography,$5,CASE WHEN $3::listing_status='published' THEN $5::timestamptz ELSE NULL END)`,
    [id, agent.id, status, price, time]);
    return id;
  }

  async function collectPages(url, expectedPages) {
    const ids = [];
    let cursor;
    for (let page = 0; page < expectedPages; page += 1) {
      const response = await request('GET', `${url}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.data.length, 1);
      ids.push(response.body.data[0].id);
      cursor = response.body.nextCursor;
      if (page < expectedPages - 1) assert.ok(cursor);
    }
    assert.equal(cursor, null);
    return ids;
  }

  test('newest pagination preserves microseconds and UUID ties across both route prefixes', async () => {
    for (const time of ['2026-12-01T00:00:00.123100Z', '2026-12-01T00:00:00.123200Z',
      '2026-12-01T07:00:00.123200+07:00']) await addListing({ time });
    const expected = (await db.query('SELECT id FROM listings ORDER BY published_at DESC,id DESC')).rows.map((r) => r.id);
    for (const prefix of ['', '/v1']) {
      assert.deepEqual(await collectPages(`${prefix}/listings?sort=newest&limit=1`, 3), expected);
    }
  });

  test('owned listing pagination preserves microseconds for unpublished drafts', async () => {
    for (const time of ['2026-12-01T00:00:00.123100Z', '2026-12-01T00:00:00.123200Z',
      '2026-12-01T00:00:00.123200Z']) await addListing({ time, status: 'draft' });
    const expected = (await db.query('SELECT id FROM listings ORDER BY created_at DESC,id DESC')).rows.map((r) => r.id);
    assert.deepEqual(await collectPages('/me/listings?limit=1', 3), expected);
  });

  test('create and update reject overflowing prices, and accept the database maximum exactly', async () => {
    const id = await addListing({ status: 'draft' });
    for (const price of [1000000000000, 1e20]) {
      for (const response of [await request('POST', '/listings', listingBody(price)),
        await request('PATCH', `/listings/${id}`, { priceAmount: price })]) {
        assert.equal(response.status, 400);
        assert.equal(response.body.error.code, 'VALIDATION_FAILED');
        assert.equal(response.body.error.details.field, 'priceAmount');
      }
    }
    for (const price of [999999999999.99, 999999999999.29, 19.99]) {
      const response = await request('POST', '/listings', listingBody(price));
      assert.equal(response.status, 201);
      assert.equal(response.body.priceAmount, price);
      assert.equal((await db.query('SELECT price_amount FROM listings WHERE id=$1', [response.body.id])).rows[0].price_amount, price.toFixed(2));
    }
  });

  test('public filters and numeric sort cursors remain consistent', async () => {
    for (const price of [300, 100, 200]) await addListing({ price });
    const asc = (await db.query('SELECT id FROM listings ORDER BY price_amount ASC,id ASC')).rows.map((r) => r.id);
    assert.deepEqual(await collectPages('/listings?sort=price_asc&limit=1', 3), asc);
    assert.deepEqual(await collectPages('/listings?sort=price_desc&limit=1', 3), asc.toReversed());
    const response = await request('GET', '/listings?q=riverside&lat=10&lng=20&radiusKm=1&minPrice=150&maxPrice=250&currency=USD&minArea=70&maxArea=90&sort=distance', undefined, false);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.length, 1);
    assert.equal(response.body.data[0].priceAmount, 200);
    assert.equal(response.body.data[0].distanceMeters, 0);
  });

  test('listing and image routes preserve the create, publish, edit, archive, and delete flow', async (t) => {
    const s3 = require('../src/lib/s3');
    t.mock.method(s3, 'presignPutUrl', async () => 'https://storage.example.test/upload');
    t.mock.method(s3, 'headObject', async () => ({ contentType: 'image/jpeg', contentLength: 100 }));
    t.mock.method(s3, 'getObjectBytes', async () => ({ contentType: 'image/jpeg', contentLength: 100, bytes: Buffer.alloc(100) }));
    t.mock.method(s3, 'resolveMediaUrl', async (key) => key ? `https://storage.example.test/${key}` : null);
    const deleteImage = t.mock.method(s3, 'deleteObject', async () => {});
    t.mock.method(require('../src/lib/rekognition'), 'analyzeImage', async () => ({
      labels: [{ name: 'Room', confidence: 99 }], blocked: false,
    }));
    const created = await request('POST', '/listings', listingBody());
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'draft');
    const id = created.body.id;
    assert.equal((await request('POST', `/listings/${id}/publish`)).status, 409);
    const upload = await request('POST', `/listings/${id}/images`, { contentType: 'image/jpeg', sizeBytes: 100 });
    assert.equal(upload.status, 201);
    const imageId = upload.body.imageId;
    const completed = await request('POST', `/listings/${id}/images/${imageId}/complete`);
    assert.equal(completed.status, 200);
    assert.equal(completed.body.status, 'ready');
    const published = await request('POST', `/listings/${id}/publish`);
    assert.equal(published.status, 200);
    assert.equal(published.body.status, 'published');
    assert.equal(published.body.images[0].labels[0].name, 'Room');
    assert.equal((await request('GET', `/listings/${id}`, undefined, false)).body.images.length, 1);
    const edited = await request('PATCH', `/listings/${id}`, { title: 'Updated fixture property' });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.title, 'Updated fixture property');
    assert.equal((await request('PATCH', `/listings/${id}/images/order`, { imageIds: [imageId] })).status, 200);
    assert.equal((await request('POST', `/listings/${id}/archive`)).body.status, 'archived');
    assert.equal((await request('GET', `/listings/${id}`, undefined, false)).status, 404);
    assert.equal((await request('DELETE', `/listings/${id}/images/${imageId}`)).status, 204);
    assert.equal(deleteImage.mock.callCount(), 1);
    assert.equal((await request('DELETE', `/listings/${id}`)).status, 204);
    assert.equal((await request('GET', `/listings/${id}`)).status, 404);
  });

  test('registration stays pending until email verification, then creates the verified account', async () => {
    const email = 'new-user@example.test';
    const password = 'correct horse battery staple';
    const registered = await request('POST', '/auth/register', {
      email, password, displayName: 'New User',
    }, false);
    assert.equal(registered.status, 202);
    assert.equal(typeof registered.body.message, 'string');
    assert.equal(Object.hasOwn(registered.body, 'accessToken'), false);

    assert.equal((await db.query('SELECT id FROM users WHERE lower(email)=$1', [email])).rows.length, 0);
    const pending = (await db.query(
      'SELECT id, token_hash FROM pending_registrations WHERE email=$1', [email],
    )).rows[0];
    assert.ok(pending.token_hash);
    assert.equal((await db.query(
      'SELECT count(*)::int AS count FROM email_jobs WHERE recipient_email=$1', [email],
    )).rows[0].count, 0);

    const loginBefore = await request('POST', '/auth/login', { email, password }, false);
    assert.equal(loginBefore.status, 401);
    assert.equal(loginBefore.body.error.code, 'INVALID_CREDENTIALS');

    const prepared = await handler({
      operation: 'email.prepare', email, purpose: 'email_verification',
    });
    const verificationToken = decodeURIComponent(prepared.job.text.match(/verify-email\?token=([^\s]+)/)[1]);
    const job = (await db.query(
      'SELECT user_id, pending_registration_id, status FROM email_jobs WHERE id=$1',
      [prepared.job.jobId],
    )).rows[0];
    assert.equal(job.user_id, null);
    assert.equal(job.pending_registration_id, pending.id);
    assert.equal(job.status, 'queued');

    const verified = await request('POST', '/auth/verify-email', { token: verificationToken }, false);
    assert.equal(verified.status, 204);
    assert.equal((await db.query('SELECT id FROM pending_registrations WHERE id=$1', [pending.id])).rows.length, 0);
    const created = (await db.query(
      'SELECT id, email_verified_at FROM users WHERE lower(email)=$1', [email],
    )).rows[0];
    assert.ok(created.email_verified_at);
    const linked = (await db.query(
      'SELECT user_id, pending_registration_id FROM email_jobs WHERE recipient_email=$1', [email],
    )).rows[0];
    assert.equal(linked.user_id, created.id);
    assert.equal(linked.pending_registration_id, null);

    const login = await request('POST', '/auth/login', { email, password }, false);
    assert.equal(login.status, 200);
    assert.ok(login.body.accessToken);
    assert.equal((await request('POST', '/auth/verify-email', { token: verificationToken }, false)).status, 204);

    const { hashPassword } = require('../src/lib/password');
    const unverified = (await db.query(
      `INSERT INTO users (id,email,password_hash,display_name) VALUES ($1,$2,$3,'Legacy')
       RETURNING *`,
      [randomUUID(), 'legacy@example.test', await hashPassword(password)],
    )).rows[0];
    const previousToken = token;
    token = await require('../src/lib/jwt').signAccessToken(unverified, randomUUID());
    const me = await request('GET', '/me');
    assert.equal(me.status, 403);
    assert.equal(me.body.error.code, 'EMAIL_NOT_VERIFIED');
    token = previousToken;
    const blockedLogin = await request('POST', '/auth/login', {
      email: 'legacy@example.test', password,
    }, false);
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.body.error.code, 'EMAIL_NOT_VERIFIED');

    const preparedLegacy = await handler({
      operation: 'email.prepare', email: 'legacy@example.test', purpose: 'email_verification',
    });
    const legacyToken = decodeURIComponent(
      preparedLegacy.job.text.match(/verify-email\?token=([^\s]+)/)[1],
    );
    const legacyJob = (await db.query(
      'SELECT user_id, pending_registration_id FROM email_jobs WHERE id=$1',
      [preparedLegacy.job.jobId],
    )).rows[0];
    assert.equal(legacyJob.user_id, unverified.id);
    assert.equal(legacyJob.pending_registration_id, null);
    const legacyVerified = await request('POST', '/auth/verify-email', {
      token: legacyToken,
    }, false);
    assert.equal(legacyVerified.status, 204);
    assert.ok((await db.query('SELECT email_verified_at FROM users WHERE id=$1', [unverified.id])).rows[0].email_verified_at);
  });
});
