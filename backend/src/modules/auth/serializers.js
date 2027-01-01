const USER_RETURNING =
  'id, email, display_name, role, status, email_verified_at, token_version, created_at';

function serializeUser(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name ?? null,
    role: row.role,
    emailVerified: Boolean(row.email_verified_at),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

module.exports = { USER_RETURNING, serializeUser };
