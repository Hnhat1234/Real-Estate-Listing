const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  BASELINE_NAME,
  loadMigrations,
  executeMigrationSql,
} = require('../src/db/migrate');
const { handler, parsePayload, resolveAction } = require('../migrate');

function makeFixture(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-migrations-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, relativePath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  return dir;
}

test('loadMigrations puts schema.sql first and sorts migrations by filename', (t) => {
  const schemaSql = 'CREATE TABLE users (id uuid PRIMARY KEY);';
  const dir = makeFixture(t, {
    'schema.sql': schemaSql,
    'migrations/0010_late.sql': 'SELECT 10;',
    'migrations/0001_early.sql': 'SELECT 1;',
    'migrations/.gitkeep': '',
  });

  const entries = loadMigrations(dir);
  assert.deepEqual(
    entries.map((entry) => entry.name),
    [BASELINE_NAME, '0001_early.sql', '0010_late.sql'],
  );
  assert.equal(entries[0].filePath, path.join(dir, 'schema.sql'));
  assert.equal(
    entries[0].checksum,
    crypto.createHash('sha256').update(schemaSql).digest('hex'),
  );
});

test('loadMigrations rejects misnamed migration files', (t) => {
  const dir = makeFixture(t, {
    'schema.sql': 'SELECT 1;',
    'migrations/add-labels.sql': 'SELECT 2;',
  });

  assert.throws(() => loadMigrations(dir), /Invalid migration filename/);
});

test('executeMigrationSql wraps plain SQL in a transaction', async () => {
  const queries = [];
  const client = { query: async (sql) => queries.push(sql) };

  await executeMigrationSql(client, 'CREATE TABLE t (id int);');
  assert.deepEqual(queries, ['BEGIN', 'CREATE TABLE t (id int);', 'COMMIT']);
});

test('executeMigrationSql rolls back a wrapped migration on failure', async () => {
  const queries = [];
  const client = {
    query: async (sql) => {
      queries.push(sql);
      if (sql === 'BROKEN;') throw new Error('boom');
    },
  };

  await assert.rejects(() => executeMigrationSql(client, 'BROKEN;'), /boom/);
  assert.deepEqual(queries, ['BEGIN', 'BROKEN;', 'ROLLBACK']);
});

test('executeMigrationSql leaves self-transactional and no-transaction SQL unwrapped', async () => {
  const queries = [];
  const client = { query: async (sql) => queries.push(sql) };

  await executeMigrationSql(client, 'BEGIN; CREATE TABLE a (id int); COMMIT;');
  await executeMigrationSql(client, '-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY i ON a (id);');

  assert.deepEqual(queries, [
    'BEGIN; CREATE TABLE a (id int); COMMIT;',
    '-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY i ON a (id);',
  ]);
});

test('migrate Lambda handler parses actions and rejects unknown actions', async () => {
  assert.deepEqual(parsePayload('{"direction":"up"}'), { direction: 'up' });
  assert.equal(resolveAction({ direction: 'up' }), 'migrate');
  assert.equal(resolveAction({}), 'migrate');

  const result = await handler({ action: 'unknown' });
  assert.deepEqual(result, { ok: false, error: 'Unknown action: unknown' });
});
