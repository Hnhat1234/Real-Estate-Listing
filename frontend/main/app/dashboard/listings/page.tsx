"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import type { AdminListing, Page, UserRole } from "@/lib/types";

const ADMIN_ROLES: UserRole[] = ["admin"];

function AdminListingsContent() {
  const [listings, setListings] = useState<AdminListing[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiRequest<Page<AdminListing>>("/admin/listings")
      .then((result) => setListings(result.data))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Unable to load listings."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function moderate(listing: AdminListing, action: "archive" | "unarchive") {
    const reason = window.prompt(`Reason to ${action} "${listing.title}":`);
    if (!reason) return;
    setBusyId(listing.id);
    setError(null);
    try {
      await apiRequest(`/admin/listings/${listing.id}/${action}`, {
        method: "POST",
        body: { reason },
      });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update listing.");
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
      {listings === null && !error ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
      ) : listings && listings.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No listings found.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {listings?.map((listing) => (
            <li
              key={listing.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800"
            >
              <div>
                <p className="font-medium">{listing.title}</p>
                <p className="text-zinc-500 dark:text-zinc-400">
                  {listing.status} · {listing.priceAmount} {listing.currency} · {listing.city}
                </p>
              </div>
              {listing.status === "published" && (
                <button
                  type="button"
                  disabled={busyId === listing.id}
                  onClick={() => moderate(listing, "archive")}
                  className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  Archive
                </button>
              )}
              {listing.status === "archived" && (
                <button
                  type="button"
                  disabled={busyId === listing.id}
                  onClick={() => moderate(listing, "unarchive")}
                  className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  Unarchive
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AdminListingsPage() {
  return (
    <RequireAuth>
      <RequireRole roles={ADMIN_ROLES}>
        <AdminListingsContent />
      </RequireRole>
    </RequireAuth>
  );
}
