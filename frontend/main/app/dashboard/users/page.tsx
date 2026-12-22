"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import type { AdminAccount, Page, UserRole } from "@/lib/types";

const ADMIN_ROLES: UserRole[] = ["admin"];

function UsersContent() {
  const [users, setUsers] = useState<AdminAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiRequest<Page<AdminAccount>>("/admin/users")
      .then((result) => setUsers(result.data))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Unable to load users."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function updateUser(user: AdminAccount, field: "role" | "status", value: string) {
    const reason = window.prompt(`Reason for updating ${user.email}:`);
    if (!reason) return;
    setBusyId(user.id);
    setError(null);
    try {
      await apiRequest(`/admin/users/${user.id}/${field}`, {
        method: "PATCH",
        body: { [field]: value, reason },
      });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update user.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <AdminNav />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {users === null && !error ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
      ) : users && users.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No users found.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {users?.map((user) => (
            <li
              key={user.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800"
            >
              <div>
                <p className="font-medium">{user.email}</p>
                <p className="text-zinc-500 dark:text-zinc-400">
                  {user.displayName ?? "—"} · {user.status}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={user.role}
                  disabled={busyId === user.id}
                  onChange={(event) => updateUser(user, "role", event.target.value)}
                  aria-label={`Role for ${user.email}`}
                  className="rounded-md border border-zinc-300 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="user">user</option>
                  <option value="agent">agent</option>
                  <option value="admin">admin</option>
                </select>
                <button
                  type="button"
                  disabled={busyId === user.id}
                  onClick={() =>
                    updateUser(user, "status", user.status === "active" ? "disabled" : "active")
                  }
                  className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  {user.status === "active" ? "Disable" : "Enable"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <RequireAuth>
      <RequireRole roles={ADMIN_ROLES}>
        <UsersContent />
      </RequireRole>
    </RequireAuth>
  );
}
