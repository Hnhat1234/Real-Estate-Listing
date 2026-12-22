"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { ListingSummary, Page, UserRole } from "@/lib/types";

const DASHBOARD_ROLES: UserRole[] = ["agent", "admin"];

function AgentDashboard() {
  const [listings, setListings] = useState<ListingSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Page<ListingSummary>>("/me/listings")
      .then((result) => {
        if (!cancelled) setListings(result.data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Unable to load your listings.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link
          href="/dashboard/listings/new"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          New listing
        </Link>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {listings === null && !error ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
      ) : listings && listings.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No listings yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {listings?.map((listing) => (
            <li
              key={listing.id}
              className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <p className="font-medium">{listing.title}</p>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                {listing.status} · {listing.priceAmount} {listing.currency} ·{" "}
                {listing.address.city}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdminDashboard() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <AdminNav />
    </div>
  );
}

function DashboardContent() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === "admin" ? <AdminDashboard /> : <AgentDashboard />;
}

export default function DashboardPage() {
  return (
    <RequireAuth>
      <RequireRole roles={DASHBOARD_ROLES}>
        <DashboardContent />
      </RequireRole>
    </RequireAuth>
  );
}
