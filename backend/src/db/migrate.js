const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getPool, closePool } = require('../lib/db');

const BASELINE_NAME = '0000_schema.sql';
const MIGRATION_FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/;
const MIGRATION_LOCK_ID = 4921;
const DEFAULT_DATABASE_DIR = resolveDatabaseDir();

function resolveDatabaseDir() {
  const candidates = [
    path.resolve(__dirname, '../../../database'),
    path.resolve(__dirname, '../../database'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'schema.sql'))) || candidates[0];
}

const TRANSACTION_CONTROL = /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;/m;
const NO_TRANSACTION = /^\s*--\s*migrate:no-transaction\b/m;

const CREATE_MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name       text PRIMARY KEY,
  checksum   char(64) NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

function checksumSql(sql) {
  return crypto.createHash('sha256').update(sql).digest('hex');
}

function readEntry(filePath, name) {
  const sql = fs.readFileSync(filePath, 'utf8');
  return { name, filePath, sql, checksum: checksumSql(sql) };
}

function loadMigrations(databaseDir = DEFAULT_DATABASE_DIR) {
  const schemaPath = path.join(databaseDir, 'schema.sql');
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Schema file not found: ${schemaPath}`);
  }
  const entries = [readEntry(schemaPath, BASELINE_NAME)];

  const migrationsDir = path.join(databaseDir, 'migrations');
  if (fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (!MIGRATION_FILE_PATTERN.test(file)) {
        throw new Error(
          `Invalid migration filename "${file}". Use NNNN_description.sql, e.g. 0001_add_image_labels.sql.`,
        );
      }
      entries.push(readEntry(path.join(migrationsDir, file), file));
    }
  }

  return entries;
}

async function executeMigrationSql(client, sql) {
  const ownsTransaction = !NO_TRANSACTION.test(sql) && !TRANSACTION_CONTROL.test(sql);

  if (!ownsTransaction) {
    try {
      await client.query(sql);
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore: the connection may already be outside a transaction
      }
      throw err;
    }
    return;
  }

  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failures so the original error surfaces
    }
    throw err;
  }
}

async function runMigrations({
  pool = getPool(),
  databaseDir = DEFAULT_DATABASE_DIR,
  log = console.log,
} = {}) {
  const entries = loadMigrations(databaseDir);
  const client = await pool.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(CREATE_MIGRATIONS_TABLE);

    const { rows } = await client.query(
      'SELECT name, checksum, applied_at FROM schema_migrations',
    );
    const applied = new Map(rows.map((row) => [row.name, row.checksum.trim()]));

    const results = [];
    for (const entry of entries) {
      const recordedChecksum = applied.get(entry.name);
      if (recordedChecksum !== undefined) {
        if (recordedChecksum !== entry.checksum) {
          throw new Error(
            `Checksum mismatch for applied migration ${entry.name}. ` +
              `Do not edit applied schema or migrations; add a new file under ${path.join(databaseDir, 'migrations')}.`,
          );
        }
        continue;
      }

      if (entry.name === BASELINE_NAME && applied.size === 0) {
        const { rows: existing } = await client.query(
          `SELECT to_regclass('public.users') AS table_name`,
        );
        if (existing[0].table_name) {
          await client.query(
            'INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)',
            [entry.name, entry.checksum],
          );
          log(`adopted existing schema as ${entry.name}`);
          results.push({ name: entry.name, action: 'adopted' });
          continue;
        }
      }

      await executeMigrationSql(client, entry.sql);
      await client.query(
        'INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)',
        [entry.name, entry.checksum],
      );
      log(`applied ${entry.name}`);
      results.push({ name: entry.name, action: 'applied' });
    }

    return results;
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]);
    } catch {
      // connection may already be broken; releasing the client drops the lock anyway
    }
    client.release();
  }
}

async function getMigrationStatus({
  pool = getPool(),
  databaseDir = DEFAULT_DATABASE_DIR,
} = {}) {
  const entries = loadMigrations(databaseDir);
  const client = await pool.connect();

  try {
    const { rows: tableRows } = await client.query(
      `SELECT to_regclass('public.schema_migrations') AS table_name`,
    );
    let applied = new Map();
    if (tableRows[0].table_name) {
      const { rows } = await client.query(
        'SELECT name, checksum, applied_at FROM schema_migrations',
      );
      applied = new Map(rows.map((row) => [row.name, row]));
    }

    return entries.map((entry) => {
      const record = applied.get(entry.name);
      if (!record) {
        return { name: entry.name, status: 'pending', appliedAt: null };
      }
      const modified = record.checksum.trim() !== entry.checksum;
      return {
        name: entry.name,
        status: modified ? 'modified' : 'applied',
        appliedAt: record.applied_at,
      };
    });
  } finally {
    client.release();
  }
}

async function main(argv = process.argv.slice(2)) {
  const command = argv[0] || 'migrate';

  try {
    if (command === 'migrate' || command === 'init') {
      const results = await runMigrations();
      if (results.length === 0) {
        console.log('database is up to date');
      }
      return;
    }

    if (command === 'status') {
      const rows = await getMigrationStatus();
      for (const row of rows) {
        const detail =
          row.status === 'applied' ? ` (${new Date(row.appliedAt).toISOString()})` : '';
        console.log(`${row.name.padEnd(40)} ${row.status}${detail}`);
      }
      return;
    }

    console.error('Usage: node src/db/migrate.js [migrate|init|status]');
    process.exitCode = 1;
  } catch (err) {
    console.error(`migration failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  BASELINE_NAME,
  MIGRATION_LOCK_ID,
  loadMigrations,
  executeMigrationSql,
  runMigrations,
  getMigrationStatus,
};
