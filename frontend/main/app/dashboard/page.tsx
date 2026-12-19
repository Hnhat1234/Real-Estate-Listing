"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { RequireAuth } from "@/components/RequireAuth";

function DashboardContent() {
  const router = useRouter();
  const { user, logout } = useAuth();
  if (!user) return null;

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  const canManageListings = user.role === "agent" || user.role === "admin";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Welcome, {user.displayName ?? user.email}.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
        >
          Logout
        </button>
      </div>

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="text-lg font-medium">Account</h2>
        <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-zinc-500">Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Display name</dt>
            <dd>{user.displayName ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Role</dt>
            <dd className="capitalize">{user.role}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Email verified</dt>
            <dd>{user.emailVerified ? "Yes" : "No"}</dd>
          </div>
        </dl>
      </section>

      <section className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="text-lg font-medium">Listings</h2>
        {canManageListings ? (
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Agent tools for creating and managing listings will be available here.
          </p>
        ) : (
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Your account has the user role. Ask an admin to promote you to agent to create
            listings.
          </p>
        )}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <RequireAuth>
      <DashboardContent />
    </RequireAuth>
  );
}
