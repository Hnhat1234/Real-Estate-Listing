const { runMigrations, getMigrationStatus } = require('./src/db/migrate');
const { initAdmin } = require('./src/db/init-admin');
const { closePool } = require('./src/lib/db');

const DEFAULT_ACTION = 'migrate';

function parsePayload(event) {
  if (event === undefined || event === null) return {};
  if (Buffer.isBuffer(event)) return parsePayload(event.toString('utf8'));
  if (typeof event !== 'string') return event;

  const trimmed = event.trim();
  if (!trimmed) return {};

  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`Invalid JSON payload: ${err.message}`);
  }
}

function resolveAction(payload = {}) {
  const requested = payload.action ?? payload.direction ?? DEFAULT_ACTION;

  if (requested === 'up' || requested === 'init') return DEFAULT_ACTION;
  return requested;
}

async function handler(event) {
  let action;
  try {
    action = resolveAction(parsePayload(event));

    if (action === 'migrate') {
      const results = await runMigrations();
      return { ok: true, action, results };
    }

    if (action === 'status') {
      const migrations = await getMigrationStatus();
      return { ok: true, action, migrations };
    }

    if (action === 'init-admin') {
      const result = await initAdmin();
      return { ok: true, action, result };
    }

    return { ok: false, error: `Unknown action: ${action}` };
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'migration failed',
        action,
        error: err.message,
        stack: err.stack,
      }),
    );
    return { ok: false, action, error: err.message };
  } finally {
    await closePool().catch(() => {});
  }
}

module.exports = { handler, parsePayload, resolveAction };
