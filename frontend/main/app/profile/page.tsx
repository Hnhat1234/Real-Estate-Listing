"use client";

import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/lib/auth-context";

function ProfileContent() {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Profile</h1>
      <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-zinc-500 dark:text-zinc-400">Email</dt>
          <dd>{user.email}</dd>
        </div>
        <div>
          <dt className="text-zinc-500 dark:text-zinc-400">Display name</dt>
          <dd>{user.displayName ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-zinc-500 dark:text-zinc-400">Role</dt>
          <dd className="capitalize">{user.role}</dd>
        </div>
        <div>
          <dt className="text-zinc-500 dark:text-zinc-400">Email verified</dt>
          <dd>{user.emailVerified ? "Yes" : "No"}</dd>
        </div>
      </dl>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <RequireAuth>
      <ProfileContent />
    </RequireAuth>
  );
}
