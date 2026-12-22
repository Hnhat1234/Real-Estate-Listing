"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { ListingCard } from "@/components/ListingCard";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { ListingSummary, Page, UserRole } from "@/lib/types";

const DASHBOARD_ROLES: UserRole[] = ["agent", "admin"];
const actionButtonClass =
  "rounded-md border border-zinc-300 px-3 py-1 text-xs hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

function AgentDashboard() {
  const [listings, setListings] = useState<ListingSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Page<ListingSummary>>("/me/listings?limit=100")
      .then((result) => {
        if (cancelled) return;
        setListings(result.data);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Unable to load your listings.");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadVersion]);

  async function runAction(listing: ListingSummary, action: "publish" | "archive" | "delete") {
    if (action === "delete" && !window.confirm(`Delete "${listing.title}"?`)) {
      return;
    }
    setBusyId(listing.id);
    setActionError(null);
    try {
      if (action === "delete") {
        await apiRequest(`/listings/${listing.id}`, { method: "DELETE" });
        setListings((current) =>
          current ? current.filter((item) => item.id !== listing.id) : current,
        );
      } else {
        await apiRequest(`/listings/${listing.id}/${action}`, { method: "POST" });
      }
      setReloadVersion((current) => current + 1);
    } catch (err) {
      if (err instanceof ApiError) {
        const details = err.details as { missing?: string[] } | null;
        if (
          action === "publish" &&
          details &&
          Array.isArray(details.missing) &&
          details.missing.length > 0
        ) {
          setActionError(`${err.message} Missing: ${details.missing.join(", ")}.`);
        } else {
          setActionError(err.message);
        }
      } else {
        setActionError("Something went wrong. Please try again.");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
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
      {actionError && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {actionError}
        </p>
      )}

      {error ? null : listings === null ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
      ) : listings.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No listings yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              actions={
                <>
                  <Link
                    href={`/listings/view?id=${listing.id}`}
                    className={actionButtonClass}
                  >
                    View
                  </Link>
                  <Link
                    href={`/dashboard/listings/edit?id=${listing.id}`}
                    className={actionButtonClass}
                  >
                    Edit
                  </Link>
                  {listing.status === "draft" && (
                    <button
                      type="button"
                      disabled={busyId === listing.id}
                      onClick={() => runAction(listing, "publish")}
                      className={actionButtonClass}
                    >
                      Publish
                    </button>
                  )}
                  {listing.status === "published" && (
                    <button
                      type="button"
                      disabled={busyId === listing.id}
                      onClick={() => runAction(listing, "archive")}
                      className={actionButtonClass}
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === listing.id}
                    onClick={() => runAction(listing, "delete")}
                    className={actionButtonClass}
                  >
                    Delete
                  </button>
                </>
              }
            />
          ))}
        </div>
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
