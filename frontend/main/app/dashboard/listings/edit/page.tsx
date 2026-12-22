"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ListingForm } from "@/components/ListingForm";
import { ListingImageManager } from "@/components/ListingImageManager";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import type { ListingDetail, UserRole } from "@/lib/types";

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
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Edit listing</h1>
        <Link href="/dashboard" className="text-sm hover:underline">
          Back to dashboard
        </Link>
      </div>

      {!id ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Listing ID is missing.
        </p>
      ) : error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : !listing ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading listing...</p>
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
        <Suspense fallback={<p className="p-8 text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>}>
          <EditListingContent />
        </Suspense>
      </RequireRole>
    </RequireAuth>
  );
}
