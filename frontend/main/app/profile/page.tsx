"use client";

import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/lib/auth-context";

function ProfileContent() {
  const { user } = useAuth();
  if (!user) return null;

  const fields = [
    { label: "Email", value: user.email },
    { label: "Display name", value: user.displayName ?? "—" },
    { label: "Role", value: user.role, capitalize: true },
    { label: "Email verified", value: user.emailVerified ? "Yes" : "No" },
  ];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Profile</h1>
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2">
        {fields.map((field) => (
          <div key={field.label} className="bg-surface p-4">
            <dt className="text-xs text-ink-soft">{field.label}</dt>
            <dd className={`mt-1 text-sm font-medium text-ink ${field.capitalize ? "capitalize" : ""}`}>
              {field.value}
            </dd>
          </div>
        ))}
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
