const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

function docker(args) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `docker ${args[0]} failed`);
  return result.stdout.trim();
}

async function main() {
  const name = `real-estate-api-tests-${randomUUID()}`;
  const password = randomUUID();
  try {
    console.log('Starting an isolated PostgreSQL/PostGIS test database...');
    docker(['run', '--detach', '--name', name, '--publish', '127.0.0.1::5432',
      '--env', `POSTGRES_PASSWORD=${password}`, 'postgis/postgis:16-3.4']);
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      // The image uses a temporary Unix-only server while its extensions initialize.
      const probe = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']);
      if (probe.status === 0) { ready = true; break; }
      await delay(500);
    }
    if (!ready) throw new Error('Test PostgreSQL did not become ready.');
    const port = docker(['port', name, '5432/tcp']).split('\n')[0].split(':').at(-1);
    const env = {
      ...process.env, NODE_ENV: 'test', PGOPTIONS: '',
      RUN_ADMIN_DB_TESTS: '1', RUN_LOCATION_DB_TESTS: '1', RUN_LISTING_DB_TESTS: '1',
      PGHOST: '127.0.0.1', PGPORT: port, PGUSER: 'postgres', PGPASSWORD: password, PGDATABASE: 'postgres',
      DB_HOST: '127.0.0.1', DB_PORT: port, DB_USER: 'postgres', DB_PASSWORD: password, DB_NAME: 'postgres', DB_SSL: 'false',
    };
    const result = spawnSync(process.execPath, ['--test'], {
      cwd: path.join(__dirname, '..'), env, stdio: 'inherit', timeout: 120000,
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    // Only remove the uniquely named container created by this run.
    const cleanup = spawnSync('docker', ['rm', '--force', '--volumes', name], { encoding: 'utf8' });
    if (cleanup.error || cleanup.status !== 0) {
      console.error(`Could not remove test container ${name}.`);
      process.exitCode = 1;
    } else {
      console.log('Isolated test database removed.');
    }
  }
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });
