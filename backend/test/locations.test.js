const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { parseLocationQuery } = require('../src/modules/locations/validation');

test('location query validation trims input and enforces single bounded parameters', () => {
  assert.deepEqual(parseLocationQuery({ q: '  Harbour  ' }), { q: 'Harbour', limit: 10 });
  assert.deepEqual(parseLocationQuery({ q: 'x', limit: '20' }), { q: 'x', limit: 20 });
  for (const query of [{}, { q: '' }, { q: ' ' }, { q: ['x', 'y'] }, { q: 'x'.repeat(201) },
    { q: 'x', limit: '' }, { q: 'x', limit: '0' }, { q: 'x', limit: '21' },
    { q: 'x', limit: '1.5' }, { q: 'x', limit: ['1', '2'] }, { q: 'x', unknown: 'y' }]) {
    assert.throws(() => parseLocationQuery(query), { code: 'VALIDATION_FAILED', status: 400 });
  }
});

describe('location suggestion API with PostGIS', { skip: process.env.RUN_LOCATION_DB_TESTS !== '1' }, () => {
  let control;
  let db;
  let handler;
  const schema = `location_test_${randomUUID().replaceAll('-', '')}`;

  before(async () => {
    control = new Pool();
    await control.query('CREATE EXTENSION IF NOT EXISTS postgis');
    await control.query(`CREATE SCHEMA ${schema}`);
    process.env.PGOPTIONS = `-c search_path=${schema},public`;
    db = require('../src/lib/db').getPool();
    const baseline = fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8');
    await db.query(baseline.slice(baseline.indexOf('CREATE TABLE locations'), baseline.lastIndexOf('COMMIT;')));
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
    await db.query('TRUNCATE locations RESTART IDENTITY');
    // Fictional places keep the fixture independent of a production location dataset.
    for (const [city, state, population, lat, lng] of [
      ['Harbour Town', 'Coastal Province', 100, 10.5, 20.5],
      ['New Harbour', 'Inland Province', 10000, -12.5, 80.25],
      ['Harbour Village', null, null, 30, -45],
      ['Harbour City', 'Coastal Province', 500, 40, 60],
    ]) {
      await db.query(`INSERT INTO locations(city,state,country,population,location)
        VALUES ($1,$2,'ZZ',$3,ST_SetSRID(ST_MakePoint($4,$5),4326)::geography)`,
      [city, state, population, lng, lat]);
    }
  });

  async function request(query, prefix = '') {
    const url = `${prefix}/locations/suggest`;
    const response = await handler({
      version: '2.0', rawPath: url, rawQueryString: query, headers: {},
      requestContext: { http: { method: 'GET', path: url }, requestId: 'locations-test' },
      isBase64Encoded: false,
    });
    return { status: response.statusCode, body: JSON.parse(response.body) };
  }

  test('public routes rank prefix matches before population and return correct coordinates', async () => {
    const result = await request('q=hArBoUr');
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.map((row) => row.city),
      ['Harbour City', 'Harbour Town', 'Harbour Village', 'New Harbour']);
    assert.deepEqual(result.body.data[1],
      { city: 'Harbour Town', state: 'Coastal Province', country: 'ZZ', lat: 10.5, lng: 20.5 });
    assert.equal(result.body.data[2].state, null);
    const versioned = await request('q=harbour&limit=1', '/v1');
    assert.equal(versioned.status, 200);
    assert.equal(versioned.body.data.length, 1);
  });

  test('suggestions match state/country and interpret SQL wildcard characters literally', async () => {
    assert.equal((await request('q=Coastal')).body.data.length, 2);
    assert.equal((await request('q=zz')).body.data.length, 4);
    for (const query of ['q=missing', 'q=%25', 'q=_', 'q=%27%20OR%201%3D1--']) {
      assert.deepEqual((await request(query)).body, { data: [] });
    }
  });

  test('invalid HTTP queries use the standard validation envelope', async () => {
    for (const query of ['', 'q=%20', 'q=x&q=y', 'q=x&limit=1&limit=2',
      'q=x&limit=21', 'q=x&extra=y']) {
      const result = await request(query);
      assert.equal(result.status, 400);
      assert.equal(result.body.error.code, 'VALIDATION_FAILED');
      assert.ok(result.body.error.requestId);
    }
  });

  test('an empty lookup returns an empty list', async () => {
    await db.query('TRUNCATE locations');
    assert.deepEqual((await request('q=Harbour')).body, { data: [] });
  });
});
