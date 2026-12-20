const { getPool, withTransaction } = require('../../lib/db');
const { forbiddenError, notFoundError, conflictError } = require('../../lib/errors');

const PUBLIC_COLUMNS = 'id, email, display_name, role, status, email_verified_at, created_at, updated_at';
const ADMIN_CHANGE_LOCK = 4922;

function assertAdminAccess(currentActor, actor) {
  if (!currentActor || currentActor.role !== 'admin' || currentActor.status !== 'active' ||
      currentActor.token_version !== actor.token_version) {
    throw forbiddenError('FORBIDDEN', 'Administrator access changed. Sign in again.');
  }
}

function serializeAccount(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    emailVerified: Boolean(row.email_verified_at),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function listUsers(query) {
  const params = [];
  const conditions = [];
  function add(value) {
    params.push(value);
    return `$${params.length}`;
  }
  if (query.q) {
    const search = add(query.q.toLowerCase());
    conditions.push(`(strpos(lower(email), ${search}) > 0 OR strpos(lower(COALESCE(display_name, '')), ${search}) > 0)`);
  }
  if (query.role) conditions.push(`role = ${add(query.role)}`);
  if (query.status) conditions.push(`status = ${add(query.status)}`);
  if (query.before) conditions.push(`id < ${add(query.before)}::uuid`);
  const limit = add(query.limit + 1);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await getPool().query(
    `SELECT ${PUBLIC_COLUMNS} FROM users ${where} ORDER BY id DESC LIMIT ${limit}`, params,
  );
  const page = rows.slice(0, query.limit);
  const nextCursor = rows.length > query.limit
    ? Buffer.from(JSON.stringify({ id: page[page.length - 1].id })).toString('base64url')
    : null;
  return { data: page.map(serializeAccount), nextCursor };
}

async function getUser(id) {
  const { rows } = await getPool().query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  if (!rows[0]) throw notFoundError('USER_NOT_FOUND', 'User not found.');
  return serializeAccount(rows[0]);
}

async function changeUser(actor, id, field, change, requestId) {
  // Both assignments come from this module's fixed route wrappers.
  const column = field === 'role' ? 'role' : 'status';
  return withTransaction(async (client) => {
    // Serialize administrative mutations, including concurrent last-admin checks.
    await client.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_CHANGE_LOCK]);
    const { rows } = await client.query(
      `SELECT ${PUBLIC_COLUMNS}, token_version FROM users
       WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [[actor.id, id]],
    );
    const currentActor = rows.find((row) => row.id === actor.id);
    assertAdminAccess(currentActor, actor);
    const target = rows.find((row) => row.id === id);
    if (!target) throw notFoundError('USER_NOT_FOUND', 'User not found.');
    if (target[column] === change.value) return serializeAccount(target);

    const removesActiveAdmin = target.role === 'admin' && target.status === 'active' &&
      (column === 'role' || change.value === 'disabled');
    if (removesActiveAdmin) {
      const admins = await client.query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
      if (admins.rows.length <= 1) {
        throw conflictError('LAST_ACTIVE_ADMIN', 'The last active administrator must remain active.');
      }
    }

    const updated = await client.query(
      `UPDATE users SET ${column} = $2, token_version = token_version + 1, updated_at = now()
       WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`, [id, change.value],
    );
    await client.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id],
    );
    await client.query(
      `INSERT INTO account_admin_audit (actor_id, user_id, field, previous_value, new_value, reason, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [actor.id, id, column, target[column], change.value, change.reason, requestId],
    );
    return serializeAccount(updated.rows[0]);
  });
}

const changeRole = (actor, id, change, requestId) => changeUser(actor, id, 'role', change, requestId);
const changeStatus = (actor, id, change, requestId) => changeUser(actor, id, 'status', change, requestId);

module.exports = { listUsers, getUser, changeRole, changeStatus, assertAdminAccess };
