const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const {
  validateChange, parseUserQuery, parseAdminListingQuery, validateModerationReason,
  parseAdminImageQuery, validateModerationDecision,
} = require('../src/modules/admin/validation');

test('admin input validation rejects unsafe or ambiguous input', () => {
  for (const body of [null, [], { role: 'owner', reason: 'test' },
    { role: 'agent', reason: ' ' }, { role: 'admin', reason: 'test', email: 'x' }]) {
    assert.throws(() => validateChange(body, 'role'), { code: 'VALIDATION_FAILED' });
  }
  assert.deepEqual(validateChange({ status: 'disabled', reason: ' Review ' }, 'status'),
    { value: 'disabled', reason: 'Review' });
  for (const query of [{ limit: '1.5' }, { limit: '' }, { limit: '101' },
    { role: ['user', 'admin'] }, { status: 'locked' }, { cursor: '%%%' }, { unknown: 'x' }]) {
    assert.throws(() => parseUserQuery(query), { code: 'VALIDATION_FAILED' });
  }
});

test('admin listing input validation enforces filters and a moderation reason', () => {
  for (const query of [{ status: 'deleted' }, { ownerId: 'invalid' },
    { q: ['x', 'y'] }, { status: ['draft', 'published'] }, { cursor: 'bad' }, { role: 'user' }]) {
    assert.throws(() => parseAdminListingQuery(query), { code: 'VALIDATION_FAILED' });
  }
  for (const body of [null, [], {}, { reason: '' }, { reason: 'x'.repeat(1001) },
    { reason: 'Review', status: 'published' }]) {
    assert.throws(() => validateModerationReason(body), { code: 'VALIDATION_FAILED' });
  }
  assert.equal(validateModerationReason({ reason: ' Reviewed ' }), 'Reviewed');
});

test('admin image validation accepts only supported decisions and filters', () => {
  for (const query of [{ status: 'approved' }, { listingId: 'invalid' }, { q: 'photo' }]) {
    assert.throws(() => parseAdminImageQuery(query), { code: 'VALIDATION_FAILED' });
  }
  for (const body of [{ decision: 'ready', reason: 'x' }, { decision: 'approve' },
    { decision: 'reject', reason: 'x', status: 'ready' }]) {
    assert.throws(() => validateModerationDecision(body), { code: 'VALIDATION_FAILED' });
  }
});

describe('admin account and listing APIs with PostgreSQL', { skip: process.env.RUN_ADMIN_DB_TESTS !== '1' }, () => {
  let control;
  let db;
  let handler;
  let signAccessToken;
  let schema;
  let admin;
  let user;

  before(async () => {
    schema = `admin_test_${randomUUID().replaceAll('-', '')}`;
    control = new Pool();
    await control.query(`CREATE SCHEMA ${schema}`);
    process.env.PGOPTIONS = `-c search_path=${schema},public`;
    process.env.AUTH_JWT_SECRET = 'admin-integration-test-secret-only';
    db = require('../src/lib/db').getPool();
    // Simulate separate Lambda connections for concurrent mutation tests.
    db.options.max = 4;
    const baseline = fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8');
    const users = baseline.slice(baseline.indexOf('CREATE TABLE users'), baseline.indexOf('CREATE TABLE one_time_tokens'));
    await db.query("CREATE TYPE user_role AS ENUM ('user', 'agent', 'admin')");
    await db.query("CREATE TYPE user_status AS ENUM ('active', 'disabled')");
    // The baseline's optional trigram index requires an extension unrelated to these APIs.
    await db.query(users.replace('CREATE INDEX users_email_trgm_idx ON users USING GIN (email gin_trgm_ops);', ''));
    await db.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/0001_account_admin_audit.sql'), 'utf8'));
    await db.query("CREATE TYPE listing_status AS ENUM ('draft', 'published', 'archived')");
    await db.query("CREATE TYPE property_type AS ENUM ('apartment', 'house', 'land', 'office')");
    const listingSchema = baseline.slice(baseline.indexOf('CREATE TABLE listings'), baseline.indexOf('CREATE INDEX listings_location_gix'));
    // Admin moderation operates on metadata; spatial queries are tested separately.
    await db.query(listingSchema.replace(/^.*location\s+geography.*\r?\n/m, ''));
    await db.query("CREATE TYPE listing_type AS ENUM ('for_rent', 'for_sale', 'transfer')");
    await db.query("ALTER TABLE listings ADD COLUMN listing_type listing_type NOT NULL DEFAULT 'for_sale'");
    await db.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/0002_listing_admin_audit.sql'), 'utf8'));
    await db.query("CREATE TYPE image_status AS ENUM ('pending','ready','rejected')");
    await db.query(baseline.slice(baseline.indexOf('CREATE TABLE listing_images'), baseline.indexOf('CREATE TABLE locations')));
    await db.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/0003_image_moderation.sql'), 'utf8'));
    handler = require('../lambda').handler;
    signAccessToken = require('../src/lib/jwt').signAccessToken;
  });

  after(async () => {
    await require('../src/lib/db').closePool();
    if (control) {
      if (schema) await control.query(`DROP SCHEMA ${schema} CASCADE`);
      await control.end();
    }
    delete process.env.PGOPTIONS;
  });

  async function addUser(role, email) {
    const { rows } = await db.query(
      `INSERT INTO users (id,email,password_hash,display_name,role,email_verified_at)
       VALUES ($1,$2,'secret-hash-for-test',$3,$4,now()) RETURNING *`,
      [randomUUID(), email, email.split('@')[0], role],
    );
    return rows[0];
  }

  beforeEach(async () => {
    await db.query('TRUNCATE account_admin_audit, refresh_tokens, users CASCADE');
    admin = await addUser('admin', 'admin@example.test');
    user = await addUser('user', 'user@example.test');
  });

  async function request(actor, method, url, body, prefix = '') {
    const [pathname, query = ''] = url.split('?');
    const headers = { 'content-type': 'application/json' };
    if (actor) headers.authorization = `Bearer ${await signAccessToken(actor, randomUUID())}`;
    const result = await handler({
      version: '2.0', rawPath: prefix + pathname, rawQueryString: query, headers,
      requestContext: { http: { method, path: prefix + pathname }, requestId: 'admin-test' },
      body: body === undefined ? undefined : JSON.stringify(body), isBase64Encoded: false,
    });
    return { status: result.statusCode, body: JSON.parse(result.body) };
  }

  async function addListing(status, title = 'Test apartment', ownerId = user.id) {
    const { rows } = await db.query(
      `INSERT INTO listings (id,owner_id,title,property_type,status,price_amount,currency,city,country,published_at)
       VALUES ($1,$2,$3,'apartment',$4,2500000000,'VND','Ho Chi Minh City','VN',$5) RETURNING *`,
      [randomUUID(), ownerId, title, status, status === 'draft' ? null : new Date()],
    );
    return rows[0];
  }

  async function addImage(status = 'pending') {
    const listing = await addListing('published');
    const imageId = randomUUID();
    const key = `listings/${listing.id}/${imageId}.jpg`;
    const { rows } = await db.query(`INSERT INTO listing_images (id,listing_id,s3_key,status,content_type,size_bytes)
      VALUES ($1,$2,$3,$4,'image/jpeg',100) RETURNING *`, [imageId, listing.id, key, status]);
    return rows[0];
  }

  function mockImageStorage(t) {
    const s3 = require('../src/lib/s3');
    t.mock.method(s3, 'headObject', async () => ({ contentType: 'image/jpeg', contentLength: 100 }));
    t.mock.method(s3, 'getObjectBytes', async () => ({ contentType: 'image/jpeg', contentLength: 100, bytes: Buffer.alloc(100) }));
    t.mock.method(s3, 'presignGetUrl', async () => 'https://private-image.example.test/signed');
    return s3;
  }

  test('image administration enforces role checks and supports filters, labels and missing source detail', async (t) => {
    const s3 = mockImageStorage(t);
    const image = await addImage('rejected');
    await addImage('ready');
    await db.query("INSERT INTO image_labels(image_id,name,confidence) VALUES ($1,'Room',95)", [image.id]);
    assert.equal((await request(null, 'GET', '/admin/images')).status, 401);
    assert.equal((await request(user, 'GET', '/admin/images')).status, 403);
    assert.equal((await request(user, 'PATCH', `/admin/images/${image.id}/moderation`,
      { decision: 'approve', reason: 'Test' })).status, 403);
    const filtered = await request(admin, 'GET', `/admin/images?listingId=${image.listing_id}&status=rejected`);
    assert.deepEqual(filtered.body.data.map((row) => row.id), [image.id]);
    const first = await request(admin, 'GET', '/admin/images?limit=1');
    const second = await request(admin, 'GET', `/admin/images?limit=1&cursor=${first.body.nextCursor}`);
    assert.notEqual(first.body.data[0].id, second.body.data[0].id);
    const detail = await request(admin, 'GET', `/admin/images/${image.id}`, undefined, '/v1');
    assert.equal(detail.status, 200);
    assert.equal(detail.body.sourceAvailable, true);
    assert.deepEqual(detail.body.labels, [{ name: 'Room', confidence: 95 }]);
    t.mock.method(s3, 'headObject', async () => { throw Object.assign(new Error('missing'), { name: 'NotFound' }); });
    const missing = await request(admin, 'GET', `/admin/images/${image.id}`);
    assert.equal(missing.body.sourceAvailable, false);
    assert.equal(missing.body.url, null);
    assert.equal((await request(admin, 'PATCH', `/admin/images/${image.id}/moderation`,
      { decision: 'approve', reason: 'Review' })).body.error.code, 'IMAGE_SOURCE_MISSING');
    assert.equal((await request(admin, 'POST', `/admin/images/${image.id}/reprocess`,
      { reason: 'Review' })).body.error.code, 'IMAGE_SOURCE_MISSING');
    assert.equal((await request(admin, 'GET', `/admin/images/${randomUUID()}`)).status, 404);
    await db.query('UPDATE listings SET deleted_at=now() WHERE id=$1', [image.listing_id]);
    assert.equal((await request(admin, 'GET', `/admin/images/${image.id}`)).status, 404);
  });

  test('manual decisions retain the private source and block delayed automatic events', async (t) => {
    const s3 = mockImageStorage(t);
    const deleteSpy = t.mock.method(s3, 'deleteObject', async () => {});
    const image = await addImage();
    const rejected = await request(admin, 'PATCH', `/admin/images/${image.id}/moderation`,
      { decision: 'reject', reason: 'Manual review' });
    assert.equal(rejected.body.status, 'rejected');
    const processing = require('../src/lib/image-processing');
    const skipped = await processing.processImage(image.id, image.processing_version);
    assert.equal(skipped.skipped, true);
    const approved = await request(admin, 'PATCH', `/admin/images/${image.id}/moderation`,
      { decision: 'approve', reason: 'Review complete' });
    assert.equal(approved.body.status, 'ready');
    assert.equal((await processing.processImage(image.id)).skipped, true);
    assert.equal(deleteSpy.mock.callCount(), 0);
    const audit = await db.query('SELECT action,reason FROM image_admin_audit WHERE image_id=$1 ORDER BY id', [image.id]);
    assert.deepEqual(audit.rows.map((row) => row.action), ['reject', 'approve']);
    assert.equal((await request(admin, 'PATCH', `/admin/images/${image.id}/moderation`,
      { decision: 'ready', reason: 'Invalid' })).status, 400);
  });

  test('reprocess retries reuse the generation and the ingester replaces labels once', async (t) => {
    mockImageStorage(t);
    const jobs = require('../src/lib/image-jobs');
    let payload;
    const enqueue = t.mock.method(jobs, 'enqueueImage', async (imageId, processingVersion) => {
      payload = { imageId, processingVersion };
    });
    const rekognition = require('../src/lib/rekognition');
    const analyze = t.mock.method(rekognition, 'analyzeImage', async () => ({
      labels: [{ name: 'Room', confidence: 99, parentName: null, taxonomyLevel: null }], blocked: false,
    }));
    const image = await addImage('rejected');
    await db.query("INSERT INTO image_labels(image_id,name,confidence) VALUES ($1,'Old',90)", [image.id]);
    const queued = await request(admin, 'POST', `/admin/images/${image.id}/reprocess`, { reason: 'Analyze again' });
    assert.equal(queued.status, 202);
    const retried = await request(admin, 'POST', `/admin/images/${image.id}/reprocess`, { reason: 'Retry delivery' });
    assert.equal(retried.body.processingVersion, queued.body.processingVersion);
    assert.equal(enqueue.mock.callCount(), 2);
    const ingester = require('../ingester');
    assert.equal((await ingester.handler(payload)).status, 'ready');
    assert.equal((await ingester.handler(payload)).skipped, true);
    assert.equal(analyze.mock.callCount(), 1);
    assert.deepEqual((await db.query('SELECT name FROM image_labels WHERE image_id=$1', [image.id])).rows, [{ name: 'Room' }]);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM image_admin_audit WHERE image_id=$1', [image.id])).rows[0].n, 1);
  });

  test('queue failure is recoverable and stale jobs cannot overwrite a manual decision', async (t) => {
    mockImageStorage(t);
    const { AppError } = require('../src/lib/errors');
    const jobs = require('../src/lib/image-jobs');
    const enqueue = t.mock.method(jobs, 'enqueueImage', async () => {
      throw new AppError('IMAGE_PROCESSOR_UNAVAILABLE', 503, 'Retry later');
    });
    const image = await addImage('ready');
    assert.equal((await request(admin, 'POST', `/admin/images/${image.id}/reprocess`, { reason: 'Retry' })).status, 503);
    const pending = (await db.query('SELECT * FROM listing_images WHERE id=$1', [image.id])).rows[0];
    assert.equal(pending.status, 'pending');
    enqueue.mock.mockImplementation(async () => {});
    const retry = await request(admin, 'POST', `/admin/images/${image.id}/reprocess`, { reason: 'Retry' });
    assert.equal(retry.status, 202);
    assert.equal(retry.body.processingVersion, pending.processing_version);
    await request(admin, 'PATCH', `/admin/images/${image.id}/moderation`, { decision: 'reject', reason: 'Manual' });
    assert.equal((await require('../ingester').handler({ imageId: image.id, processingVersion: pending.processing_version })).skipped, true);
  });

  test('manual approval completes during image analysis and the stale worker cannot overwrite it', async (t) => {
    mockImageStorage(t);
    const image = await addImage();
    let release;
    let entered;
    const analyzing = new Promise((resolve) => { entered = resolve; });
    const barrier = new Promise((resolve) => { release = resolve; });
    t.mock.method(require('../src/lib/rekognition'), 'analyzeImage', async () => {
      entered(); await barrier; return { labels: [], blocked: true };
    });
    const worker = require('../src/lib/image-processing').processImage(image.id, image.processing_version);
    await analyzing;
    try {
      // NOWAIT fails immediately if analysis still holds an image row lock.
      await db.query('SELECT id FROM listing_images WHERE id=$1 FOR UPDATE NOWAIT', [image.id]);
      const manual = await request(admin, 'PATCH', `/admin/images/${image.id}/moderation`, { decision: 'approve', reason: 'Reviewed' });
      assert.equal(manual.status, 200);
    } finally {
      release();
    }
    assert.equal((await worker).skipped, true);
    const final = (await db.query('SELECT status,moderation_decision FROM listing_images WHERE id=$1', [image.id])).rows[0];
    assert.deepEqual(final, { status: 'ready', moderation_decision: 'approve' });
  });

  test('a new reprocessing generation supersedes an analysis already in flight', async (t) => {
    mockImageStorage(t);
    const image = await addImage();
    let release;
    let entered;
    const analyzing = new Promise((resolve) => { entered = resolve; });
    const barrier = new Promise((resolve) => { release = resolve; });
    const analyze = t.mock.method(require('../src/lib/rekognition'), 'analyzeImage', async () => {
      entered(); await barrier;
      return { labels: [{ name: 'Old generation', confidence: 90 }], blocked: false };
    });
    t.mock.method(require('../src/lib/image-jobs'), 'enqueueImage', async () => {});
    const processing = require('../src/lib/image-processing');
    const oldWorker = processing.processImage(image.id, image.processing_version);
    await analyzing;
    let queued;
    try {
      await db.query('SELECT id FROM listing_images WHERE id=$1 FOR UPDATE NOWAIT', [image.id]);
      queued = await request(admin, 'POST', `/admin/images/${image.id}/reprocess`, { reason: 'Use a new generation' });
      assert.equal(queued.status, 202);
      assert.notEqual(queued.body.processingVersion, image.processing_version);
    } finally {
      release();
    }
    assert.equal((await oldWorker).skipped, true);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM image_labels WHERE image_id=$1', [image.id])).rows[0].n, 0);
    analyze.mock.mockImplementation(async () => ({ labels: [{ name: 'New generation', confidence: 99 }], blocked: false }));
    assert.equal((await processing.processImage(image.id, queued.body.processingVersion)).status, 'ready');
    assert.deepEqual((await db.query('SELECT name FROM image_labels WHERE image_id=$1', [image.id])).rows, [{ name: 'New generation' }]);
  });

  test('image audit failure rolls back manual status and generation changes', async (t) => {
    mockImageStorage(t);
    const image = await addImage();
    await db.query(`CREATE FUNCTION reject_image_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'test image audit failure'; END $$`);
    await db.query(`CREATE TRIGGER reject_image_audit BEFORE INSERT ON image_admin_audit
      FOR EACH ROW EXECUTE FUNCTION reject_image_audit()`);
    try {
      await assert.rejects(require('../src/modules/admin/images-service')
        .moderateImage(admin, image.id, 'approve', 'Rollback', 'test'), /test image audit failure/);
      const current = (await db.query('SELECT * FROM listing_images WHERE id=$1', [image.id])).rows[0];
      assert.equal(current.status, 'pending');
      assert.equal(current.processing_version, image.processing_version);
      assert.equal(current.moderation_decision, null);
    } finally {
      await db.query('DROP TRIGGER reject_image_audit ON image_admin_audit');
      await db.query('DROP FUNCTION reject_image_audit()');
    }
  });

  test('concurrent workers commit one result for the same image generation', async (t) => {
    mockImageStorage(t);
    const image = await addImage();
    t.mock.method(require('../src/lib/rekognition'), 'analyzeImage', async () => ({
      labels: [{ name: 'Room', confidence: 99 }], blocked: false,
    }));
    const { processImage } = require('../src/lib/image-processing');
    const results = await Promise.all([
      processImage(image.id, image.processing_version),
      processImage(image.id, image.processing_version),
    ]);
    assert.ok(results.every((result) => result.status === 'ready'));
    assert.equal(results.filter((result) => result.skipped).length, 1);
    const labels = await db.query('SELECT name,confidence FROM image_labels WHERE image_id=$1', [image.id]);
    assert.deepEqual(labels.rows, [{ name: 'Room', confidence: '99.00' }]);
  });

  test('failed result persistence keeps the pending generation and previous labels intact', async (t) => {
    mockImageStorage(t);
    const image = await addImage();
    await db.query("INSERT INTO image_labels(image_id,name,confidence) VALUES($1,'Previous',90)", [image.id]);
    t.mock.method(require('../src/lib/rekognition'), 'analyzeImage', async () => ({
      labels: [{ name: 'Invalid confidence', confidence: 101 }], blocked: false,
    }));
    await assert.rejects(require('../src/lib/image-processing').processImage(image.id, image.processing_version),
      { code: '23514' });
    const current = (await db.query('SELECT status,processing_version FROM listing_images WHERE id=$1', [image.id])).rows[0];
    assert.equal(current.status, 'pending');
    assert.equal(current.processing_version, image.processing_version);
    assert.deepEqual((await db.query('SELECT name FROM image_labels WHERE image_id=$1', [image.id])).rows, [{ name: 'Previous' }]);
  });

  test('public listing detail excludes pending and rejected images', async (t) => {
    mockImageStorage(t);
    // Listing detail's spatial projection is outside this metadata-only fixture.
    const image = await addImage('ready');
    for (const status of ['pending', 'rejected']) {
      await db.query(`INSERT INTO listing_images(id,listing_id,s3_key,status,content_type)
        VALUES ($1,$2,$3,$4,'image/jpeg')`, [randomUUID(), image.listing_id, `private/${status}.jpg`, status]);
    }
    const originalQuery = db.query.bind(db);
    t.mock.method(db, 'query', async (sql, params) => {
      if (sql.includes('ST_Y(l.location::geometry)') && sql.includes('WHERE l.id = $1')) {
        const result = await originalQuery('SELECT *,0 AS lat,0 AS lng FROM listings WHERE id=$1', params);
        return result;
      }
      return originalQuery(sql, params);
    });
    const listings = require('../src/modules/listings/service');
    const publicDetail = await listings.getListingDetail(null, image.listing_id);
    assert.equal(publicDetail.images.length, 1);
    assert.equal(publicDetail.images[0].status, 'ready');
    assert.equal(Object.hasOwn(publicDetail.images[0], 'moderationReason'), false);
    const ownerDetail = await listings.getListingDetail(user, image.listing_id);
    assert.equal(ownerDetail.images.length, 3);
    assert.ok(ownerDetail.images.filter((row) => row.status !== 'ready').every((row) => row.url === null));
  });

  test('automatic processing rejects empty objects without violating stored metadata constraints', async (t) => {
    const s3 = mockImageStorage(t);
    const image = await addImage();
    t.mock.method(s3, 'getObjectBytes', async () => ({ bytes: Buffer.alloc(0), contentLength: 0 }));
    const analyze = t.mock.method(require('../src/lib/rekognition'), 'analyzeImage', async () => {
      throw new Error('Unsupported input must not reach Rekognition');
    });
    const result = await require('../src/lib/image-processing').processImage(image.id);
    assert.equal(result.status, 'rejected');
    assert.equal(analyze.mock.callCount(), 0);
    const row = (await db.query('SELECT status,size_bytes,content_type FROM listing_images WHERE id=$1', [image.id])).rows[0];
    assert.equal(row.status, 'rejected');
    assert.equal(row.size_bytes, '100');
    assert.equal(row.content_type, 'image/jpeg');
  });

  test('listing administration requires Admin access on both route prefixes', async () => {
    const listing = await addListing('published');
    const agent = await addUser('agent', 'agent@example.test');
    assert.equal((await request(null, 'GET', '/admin/listings')).status, 401);
    for (const actor of [user, agent]) {
      assert.equal((await request(actor, 'GET', '/admin/listings')).status, 403);
      assert.equal((await request(actor, 'POST', `/admin/listings/${listing.id}/archive`,
        { reason: 'Review' }, '/v1')).status, 403);
    }
    assert.equal((await request(admin, 'GET', '/admin/listings', undefined, '/v1')).status, 200);
    assert.equal((await request(admin, 'POST', '/admin/listings/invalid/archive', { reason: 'Review' })).status, 400);
    assert.equal((await request(admin, 'POST', `/admin/listings/${randomUUID()}/archive`, { reason: 'Review' })).status, 404);
    assert.equal((await request(admin, 'POST', `/admin/listings/${listing.id}/archive`, {})).status, 400);
  });

  test('Admin listing search includes every live state and supports filters and pagination', async () => {
    const draft = await addListing('draft', 'Draft apartment');
    await addListing('published', 'Public apartment');
    await addListing('archived', 'Archived apartment', admin.id);
    const deleted = await addListing('published', 'Deleted apartment');
    await db.query('UPDATE listings SET deleted_at=now() WHERE id=$1', [deleted.id]);
    const all = await request(admin, 'GET', '/admin/listings');
    assert.equal(all.body.data.length, 3);
    assert.deepEqual(all.body.data.map((row) => row.status).sort(), ['archived', 'draft', 'published']);
    const result = await request(admin, 'GET', `/admin/listings?q=DRAFT&ownerId=${user.id}&status=draft`);
    assert.deepEqual(result.body.data.map((row) => row.id), [draft.id]);
    assert.deepEqual((await request(admin, 'GET', '/admin/listings?q=%25')).body.data, []);
    let cursor = null;
    const ids = [];
    do {
      const page = await request(admin, 'GET', `/admin/listings?limit=1${cursor ? `&cursor=${cursor}` : ''}`);
      assert.equal(page.status, 200);
      ids.push(...page.body.data.map((row) => row.id));
      cursor = page.body.nextCursor;
    } while (cursor);
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    assert.ok(!ids.includes(deleted.id));
  });

  test('Admin archives another owner listing and restores it only to draft with audit', async () => {
    const listing = await addListing('published');
    const archived = await request(admin, 'POST', `/admin/listings/${listing.id}/archive`, { reason: 'Needs review' });
    assert.equal(archived.status, 200);
    assert.equal(archived.body.status, 'archived');
    assert.equal(archived.body.ownerId, user.id);
    const restored = await request(admin, 'POST', `/admin/listings/${listing.id}/unarchive`, { reason: 'Review complete' }, '/v1');
    assert.equal(restored.status, 200);
    assert.equal(restored.body.status, 'draft');
    assert.equal(restored.body.publishedAt, archived.body.publishedAt);
    assert.equal((await request(admin, 'POST', `/admin/listings/${listing.id}/unarchive`, { reason: 'Retry' })).status, 409);
    assert.equal((await request(admin, 'POST', `/admin/listings/${listing.id}/archive`, { reason: 'Draft' })).status, 409);
    const audit = await db.query('SELECT * FROM listing_admin_audit WHERE listing_id=$1 ORDER BY id', [listing.id]);
    assert.deepEqual(audit.rows.map((row) => [row.previous_status, row.new_status]),
      [['published', 'archived'], ['archived', 'draft']]);
    assert.equal(audit.rows[0].actor_id, admin.id);
    assert.equal(audit.rows[0].reason, 'Needs review');
    await db.query('UPDATE listings SET deleted_at=now() WHERE id=$1', [listing.id]);
    assert.equal((await request(admin, 'POST', `/admin/listings/${listing.id}/unarchive`, { reason: 'Deleted' })).status, 404);
  });

  test('concurrent archive requests commit one transition and one audit record', async () => {
    const listing = await addListing('published');
    const results = await Promise.all([1, 2].map(() => request(admin, 'POST',
      `/admin/listings/${listing.id}/archive`, { reason: 'Concurrent review' })));
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    const audit = await db.query('SELECT count(*)::int AS n FROM listing_admin_audit WHERE listing_id=$1', [listing.id]);
    assert.equal(audit.rows[0].n, 1);
  });

  test('listing audit failure rolls back the transition', async () => {
    const listing = await addListing('published');
    await db.query(`CREATE FUNCTION reject_listing_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'test listing audit failure'; END $$`);
    await db.query(`CREATE TRIGGER reject_listing_audit BEFORE INSERT ON listing_admin_audit
      FOR EACH ROW EXECUTE FUNCTION reject_listing_audit()`);
    try {
      const listings = require('../src/modules/admin/listings-service');
      await assert.rejects(listings.archiveListing(admin, listing.id, 'Rollback test', 'test'), /test listing audit failure/);
      const current = await db.query('SELECT status FROM listings WHERE id=$1', [listing.id]);
      assert.equal(current.rows[0].status, 'published');
    } finally {
      await db.query('DROP TRIGGER reject_listing_audit ON listing_admin_audit');
      await db.query('DROP FUNCTION reject_listing_audit()');
    }
  });

  test('listing mutations recheck a revoked Admin session inside the transaction', async () => {
    const listing = await addListing('published');
    await db.query('UPDATE users SET token_version=token_version+1 WHERE id=$1', [admin.id]);
    await assert.rejects(require('../src/modules/admin/listings-service')
      .archiveListing(admin, listing.id, 'Stale session', 'test'), { code: 'FORBIDDEN' });
    assert.equal((await db.query('SELECT status FROM listings WHERE id=$1', [listing.id])).rows[0].status, 'published');
  });

  test('normal and versioned entry points enforce admin authorization', async () => {
    assert.equal((await request(null, 'GET', '/admin/users')).status, 401);
    assert.equal((await request(user, 'GET', '/admin/users')).status, 403);
    assert.equal((await request(user, 'PATCH', `/admin/users/${user.id}/role`,
      { role: 'admin', reason: 'Self promotion' }, '/v1')).status, 403);
    const result = await request(admin, 'GET', `/admin/users/${user.id}`, undefined, '/v1');
    assert.equal(result.status, 200);
    assert.equal(result.body.id, user.id);
    for (const key of ['password_hash', 'passwordHash', 'token_version', 'refreshToken']) {
      assert.equal(Object.hasOwn(result.body, key), false);
    }
    assert.equal((await request(admin, 'GET', `/admin/users/${randomUUID()}`)).status, 404);
    assert.equal((await request(admin, 'GET', '/admin/users/invalid')).status, 400);
  });

  test('listing accounts supports filters, literal search and stable pagination', async () => {
    const first = await request(admin, 'GET', '/admin/users?limit=1');
    assert.equal(first.status, 200);
    assert.equal(first.body.data.length, 1);
    const next = await request(admin, 'GET', `/admin/users?limit=1&cursor=${first.body.nextCursor}`);
    assert.equal(next.body.data.length, 1);
    assert.notEqual(next.body.data[0].id, first.body.data[0].id);
    assert.equal(next.body.nextCursor, null);
    const filtered = await request(admin, 'GET', '/admin/users?q=USER&role=user&status=active');
    assert.deepEqual(filtered.body.data.map((row) => row.id), [user.id]);
    assert.deepEqual((await request(admin, 'GET', '/admin/users?q=%25')).body.data, []);
    assert.equal((await request(admin, 'GET', '/admin/users?limit=1&limit=2')).status, 400);
  });

  test('role changes revoke sessions and persist an audit record; retries are idempotent', async () => {
    const refreshToken = 'existing-test-session';
    const hash = require('../src/lib/tokens').sha256Hex(refreshToken);
    await db.query(`INSERT INTO refresh_tokens (id,user_id,family_id,token_hash,expires_at)
      VALUES ($1,$2,$3,$4,now()+interval '1 day')`, [randomUUID(), user.id, randomUUID(), hash]);
    const change = { role: 'agent', reason: 'Approved seller' };
    assert.equal((await request(admin, 'PATCH', `/admin/users/${user.id}/role`, change)).body.role, 'agent');
    assert.equal((await request(user, 'GET', '/me')).status, 401);
    const refreshed = await request(null, 'POST', '/auth/refresh', { refreshToken });
    assert.equal(refreshed.status, 401);
    assert.equal(refreshed.body.error.code, 'TOKEN_REVOKED');
    const tokens = await db.query('SELECT revoked_at FROM refresh_tokens WHERE user_id=$1', [user.id]);
    assert.ok(tokens.rows[0].revoked_at);
    const audit = await db.query('SELECT * FROM account_admin_audit');
    assert.equal(audit.rows[0].actor_id, admin.id);
    assert.equal(audit.rows[0].previous_value, 'user');
    assert.equal(audit.rows[0].new_value, 'agent');
    assert.equal(audit.rows[0].reason, change.reason);
    assert.equal((await request(admin, 'PATCH', `/admin/users/${user.id}/role`, change)).status, 200);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM account_admin_audit')).rows[0].n, 1);
  });

  test('disabled accounts stay revoked after reactivation', async () => {
    assert.equal((await request(admin, 'PATCH', `/admin/users/${user.id}/status`,
      { status: 'disabled', reason: 'Under review' })).status, 200);
    assert.equal((await request(user, 'GET', '/me')).status, 403);
    assert.equal((await request(admin, 'PATCH', `/admin/users/${user.id}/status`,
      { status: 'active', reason: 'Review complete' })).status, 200);
    assert.equal((await request(user, 'GET', '/me')).status, 401);
  });

  test('audit failure rolls back the account change and session revocation', async () => {
    await db.query(`INSERT INTO refresh_tokens (id,user_id,family_id,token_hash,expires_at)
      VALUES ($1,$2,$3,$4,now()+interval '1 day')`, [randomUUID(), user.id, randomUUID(), 'b'.repeat(64)]);
    await db.query(`CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$`);
    await db.query(`CREATE TRIGGER reject_audit BEFORE INSERT ON account_admin_audit
      FOR EACH ROW EXECUTE FUNCTION reject_audit()`);
    try {
      const actor = { ...admin };
      const accounts = require('../src/modules/admin/service');
      await assert.rejects(accounts.changeRole(actor, user.id,
        { value: 'agent', reason: 'Rollback test' }, 'test'), /test audit failure/);
      const current = await db.query('SELECT role, token_version FROM users WHERE id=$1', [user.id]);
      assert.equal(current.rows[0].role, 'user');
      assert.equal(current.rows[0].token_version, 1);
      const tokens = await db.query('SELECT revoked_at FROM refresh_tokens WHERE user_id=$1', [user.id]);
      assert.equal(tokens.rows[0].revoked_at, null);
    } finally {
      await db.query('DROP TRIGGER reject_audit ON account_admin_audit');
      await db.query('DROP FUNCTION reject_audit()');
    }
  });

  test('the last active administrator cannot be demoted or disabled', async () => {
    for (const [field, value] of [['role', 'user'], ['status', 'disabled']]) {
      const result = await request(admin, 'PATCH', `/admin/users/${admin.id}/${field}`,
        { [field]: value, reason: 'Test last admin guard' });
      assert.equal(result.status, 409);
      assert.equal(result.body.error.code, 'LAST_ACTIVE_ADMIN');
    }
  });

  test('concurrent cross-demotions preserve an active administrator', async () => {
    const second = await addUser('admin', 'second@example.test');
    const results = await Promise.all([
      request(admin, 'PATCH', `/admin/users/${second.id}/role`, { role: 'user', reason: 'Change' }),
      request(second, 'PATCH', `/admin/users/${admin.id}/role`, { role: 'user', reason: 'Change' }),
    ]);
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    assert.ok(results.some((result) => [401, 403, 409].includes(result.status)));
    const remaining = await db.query("SELECT id FROM users WHERE role='admin' AND status='active'");
    assert.equal(remaining.rows.length, 1);
  });

  test('concurrent self-disabling requests cannot disable every administrator', async () => {
    const second = await addUser('admin', 'second@example.test');
    const results = await Promise.all([admin, second].map((actor) =>
      request(actor, 'PATCH', `/admin/users/${actor.id}/status`,
        { status: 'disabled', reason: 'Concurrent self-disable' })));
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    const conflict = results.find((result) => result.status === 409);
    assert.equal(conflict.body.error.code, 'LAST_ACTIVE_ADMIN');
    const remaining = await db.query("SELECT id FROM users WHERE role='admin' AND status='active'");
    assert.equal(remaining.rows.length, 1);
  });
});
