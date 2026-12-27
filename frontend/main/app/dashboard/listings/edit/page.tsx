"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ListingForm } from "@/components/ListingForm";
import { ListingImageManager } from "@/components/ListingImageManager";
import { LoadingStatus } from "@/components/LoadingStatus";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import type { ListingDetail, UserRole } from "@/lib/types";
import { alertErrorClass } from "@/lib/ui";

const LISTING_ROLES: UserRole[] = ["agent", "admin"];

function EditListingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const [listing, setListing] = useState<ListingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    apiRequest<ListingDetail>(`/listings/${id}`)
      .then((result) => {
        if (!cancelled) setListing(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Unable to load listing.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-5 py-10 sm:px-8 sm:py-14">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
          Edit listing
        </h1>
        <Link href="/dashboard" className="text-sm text-ink-soft transition-colors hover:text-ink">
          Back to dashboard
        </Link>
      </div>

      {!id ? (
        <p role="alert" className={alertErrorClass}>
          Open a listing from your dashboard to edit it.
        </p>
      ) : error ? (
        <p role="alert" className={alertErrorClass}>
          {error}
        </p>
      ) : !listing ? (
        <LoadingStatus message="Loading listing..." />
      ) : (
        <>
          <ListingForm
            initial={listing}
            submitLabel="Save changes"
            pendingLabel="Saving..."
            onSubmit={async (data) => {
              await apiRequest(`/listings/${listing.id}`, { method: "PATCH", body: data });
              router.replace("/dashboard");
            }}
          />
          <ListingImageManager listingId={listing.id} initialImages={listing.images} />
        </>
      )}
    </div>
  );
}

export default function EditListingPage() {
  return (
    <RequireAuth>
      <RequireRole roles={LISTING_ROLES}>
        <Suspense
          fallback={
            <LoadingStatus
              message="Loading listing..."
              className="mx-auto my-10 w-[calc(100%-2.5rem)] max-w-3xl"
            />
          }
        >
          <EditListingContent />
        </Suspense>
      </RequireRole>
    </RequireAuth>
  );
}
