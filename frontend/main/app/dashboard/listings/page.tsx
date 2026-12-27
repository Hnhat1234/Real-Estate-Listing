"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { ListingStatusBadge } from "@/components/ListingStatusBadge";
import { LoadingStatus } from "@/components/LoadingStatus";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import type { AdminListing, Page, UserRole } from "@/lib/types";
import { alertErrorClass, buttonGhostSmall } from "@/lib/ui";

const ADMIN_ROLES: UserRole[] = ["admin"];

function AdminListingsContent() {
  const [listings, setListings] = useState<AdminListing[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    apiRequest<Page<AdminListing>>("/admin/listings")
      .then((result) => setListings(result.data))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Unable to load listings."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function moderate(listing: AdminListing, action: "archive" | "unarchive") {
    const reason = window.prompt(
      action === "archive"
        ? `Why are you archiving “${listing.title}”?`
        : `Why are you restoring “${listing.title}” as a draft?`,
    );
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
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Dashboard</h1>
      <AdminNav />
      {error && (
        <p role="alert" className={alertErrorClass}>
          {error}
        </p>
      )}
      {listings === null && !error ? (
        <LoadingStatus message="Loading listings..." />
      ) : listings && listings.length === 0 ? (
        <div className="glass-panel rounded-[22px] p-5 sm:p-8">
          <p className="text-sm text-ink-soft">No listings found.</p>
        </div>
      ) : (
        <ul className="glass-panel glass-stagger divide-y divide-line overflow-hidden rounded-[22px]">
          {listings?.map((listing) => (
            <li
              key={listing.id}
              className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 text-sm"
            >
              <div className="flex min-w-0 flex-col gap-1.5">
                <p className="font-medium text-ink">{listing.title}</p>
                <div className="flex flex-wrap items-center gap-3 text-ink-soft">
                  <ListingStatusBadge status={listing.status} />
                  <span className="tabular-nums">
                    {formatPrice(listing.priceAmount, listing.currency)}
                  </span>
                  <span>{listing.city}</span>
                </div>
              </div>
              {listing.status === "published" && (
                <button
                  type="button"
                  disabled={busyId === listing.id}
                  onClick={() => moderate(listing, "archive")}
                  className={buttonGhostSmall}
                >
                  Archive
                </button>
              )}
              {listing.status === "archived" && (
                <button
                  type="button"
                  disabled={busyId === listing.id}
                  onClick={() => moderate(listing, "unarchive")}
                  className={buttonGhostSmall}
                >
                  Restore as draft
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
