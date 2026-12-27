"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { ListingCard } from "@/components/ListingCard";
import { ListingSkeletonGrid } from "@/components/ListingSkeletonGrid";
import { LoadingStatus } from "@/components/LoadingStatus";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { ListingSummary, Page, UserRole } from "@/lib/types";
import {
  alertErrorClass,
  buttonDangerSmall,
  buttonGhostSmall,
  buttonPrimarySmall,
} from "@/lib/ui";

const DASHBOARD_ROLES: UserRole[] = ["agent", "admin"];

const PUBLISH_REQUIREMENTS: Record<string, string> = {
  title: "a title of at least 5 characters",
  propertyType: "a property type",
  priceAmount: "a price above zero",
  currency: "a currency",
  "address.city": "a city",
  "address.country": "a country code",
  location: "the property’s location",
  image: "at least one approved photo",
};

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
          const requirements = details.missing.map((key) => PUBLISH_REQUIREMENTS[key] ?? key);
          const missing = new Intl.ListFormat("en").format(requirements);
          setActionError(`To publish this listing, you need ${missing}.`);
        } else {
          setActionError(err.message);
        }
      } else {
        setActionError("We couldn’t update this listing. Please try again.");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-5 py-10 sm:px-8 sm:py-14">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Dashboard</h1>
        <Link href="/dashboard/listings/new" className={buttonPrimarySmall}>
          New listing
        </Link>
      </div>

      {error && (
        <p role="alert" className={alertErrorClass}>
          {error}
        </p>
      )}
      {actionError && (
        <p role="alert" className={alertErrorClass}>
          {actionError}
        </p>
      )}

      {error ? null : listings === null ? (
        <>
          <LoadingStatus message="Loading your listings..." className="self-start" />
          <ListingSkeletonGrid className="sm:grid-cols-2 lg:grid-cols-3" />
        </>
      ) : listings.length === 0 ? (
        <div className="glass-panel flex flex-col items-start gap-3 rounded-[22px] p-5 sm:p-8">
          <p className="font-display text-2xl text-ink">No listings yet</p>
          <p className="text-sm text-ink-soft">
            Select New listing to save your first draft.
          </p>
        </div>
      ) : (
        <div className="glass-stagger grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              actions={
                <>
                  <Link
                    href={`/listings/view?id=${listing.id}`}
                    className={buttonGhostSmall}
                  >
                    View
                  </Link>
                  <Link
                    href={`/dashboard/listings/edit?id=${listing.id}`}
                    className={buttonGhostSmall}
                  >
                    Edit
                  </Link>
                  {listing.status === "draft" && (
                    <button
                      type="button"
                      disabled={busyId === listing.id}
                      onClick={() => runAction(listing, "publish")}
                      className={buttonPrimarySmall}
                    >
                      Publish
                    </button>
                  )}
                  {listing.status === "published" && (
                    <button
                      type="button"
                      disabled={busyId === listing.id}
                      onClick={() => runAction(listing, "archive")}
                      className={buttonGhostSmall}
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === listing.id}
                    onClick={() => runAction(listing, "delete")}
                    className={buttonDangerSmall}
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

const ADMIN_CARDS = [
  {
    href: "/dashboard/users",
    title: "Users",
    description: "Review roles and enable or disable accounts.",
  },
  {
    href: "/dashboard/listings",
    title: "Listings",
    description: "Archive listings or restore them as drafts.",
  },
];

function AdminDashboard() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Dashboard</h1>
      <AdminNav />
      <div className="glass-stagger grid gap-4 sm:grid-cols-2">
        {ADMIN_CARDS.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="glass-panel glass-action flex flex-col gap-2 rounded-[22px] p-6 hover:text-accent"
          >
            <span className="font-display text-2xl leading-none text-ink">{card.title}</span>
            <span className="text-sm text-ink-soft">{card.description}</span>
          </Link>
        ))}
      </div>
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
