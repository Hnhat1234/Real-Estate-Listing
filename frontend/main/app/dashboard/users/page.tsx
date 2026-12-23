"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import type { AdminAccount, Page, UserRole } from "@/lib/types";
import { alertErrorClass, buttonGhostSmall } from "@/lib/ui";

const ADMIN_ROLES: UserRole[] = ["admin"];

const STATUS_BADGE: Record<string, string> = {
  active: "bg-accent-soft text-accent-soft-ink",
  disabled: "bg-danger-soft text-danger",
};

function UsersContent() {
  const [users, setUsers] = useState<AdminAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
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
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Dashboard</h1>
      <AdminNav />
      {error && (
        <p role="alert" className={alertErrorClass}>
          {error}
        </p>
      )}
      {users === null && !error ? (
        <p className="text-sm text-ink-soft" role="status">
          Loading...
        </p>
      ) : users && users.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface p-8">
          <p className="text-sm text-ink-soft">No users found.</p>
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {users?.map((user) => (
            <li
              key={user.id}
              className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 text-sm"
            >
              <div className="flex min-w-0 flex-col gap-1.5">
                <p className="break-all font-medium text-ink">{user.email}</p>
                <div className="flex flex-wrap items-center gap-3 text-ink-soft">
                  <span>{user.displayName ?? "—"}</span>
                  <span
                    className={`inline-flex items-center rounded-xs px-2 py-0.5 text-[11px] font-medium capitalize ${
                      STATUS_BADGE[user.status] ?? ""
                    }`}
                  >
                    {user.status}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={user.role}
                  disabled={busyId === user.id}
                  onChange={(event) => updateUser(user, "role", event.target.value)}
                  aria-label={`Role for ${user.email}`}
                  className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink"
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
                  className={buttonGhostSmall}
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
