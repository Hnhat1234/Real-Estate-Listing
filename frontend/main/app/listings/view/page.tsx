"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ListingStatusBadge } from "@/components/ListingStatusBadge";
import { ApiError, apiRequest } from "@/lib/api";
import { formatAddress, formatPrice } from "@/lib/format";
import type { ListingDetail } from "@/lib/types";

function ListingDetailContent() {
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

  if (!id) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-12">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Listing ID is missing.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-6 py-12">
        <Link href="/" className="text-sm hover:underline">
          Back to listings
        </Link>
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      </div>
    );
  }

  if (!listing) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-12">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading listing...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <Link href="/" className="text-sm hover:underline">
        Back to listings
      </Link>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[2fr_1fr]">
        <article className="flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold">{listing.title}</h1>
              <p className="mt-1 text-lg font-medium">
                {formatPrice(listing.priceAmount, listing.currency)}
              </p>
            </div>
            <ListingStatusBadge status={listing.status} />
          </div>

          <div className="flex flex-col gap-6 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            {listing.images.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">No images.</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {listing.images.map((image, index) => (
                  <div
                    key={image.id}
                    className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-100 text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                  >
                    {image.url ? (
                      <img
                        src={image.url}
                        alt={`${listing.title} photo ${index + 1}`}
                        className="h-full w-full rounded-lg object-cover"
                      />
                    ) : (
                      "No image"
                    )}
                  </div>
                ))}
              </div>
            )}

            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-medium">Description</h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                {listing.description || "—"}
              </p>
            </section>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <section className="flex flex-col gap-2">
                <h2 className="text-lg font-medium">Property details</h2>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Type</dt>
                    <dd className="capitalize">{listing.propertyType}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Bedrooms</dt>
                    <dd>{listing.bedrooms ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Bathrooms</dt>
                    <dd>{listing.bathrooms ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">Area</dt>
                    <dd>{listing.areaSqm != null ? `${listing.areaSqm} m²` : "—"}</dd>
                  </div>
                </dl>
              </section>

              <section className="flex flex-col gap-2">
                <h2 className="text-lg font-medium">Address</h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {formatAddress(listing.address)}
                </p>
              </section>
            </div>
          </div>
        </article>

        {listing.agent && (
          <aside>
            <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <h2 className="text-lg font-medium">Contact</h2>
              <div>
                {listing.agent.displayName && (
                  <p className="font-medium">{listing.agent.displayName}</p>
                )}
                <a
                  href={`mailto:${listing.agent.email}`}
                  className="text-sm text-zinc-600 hover:underline dark:text-zinc-400"
                >
                  {listing.agent.email}
                </a>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function ListingDetailPage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>}>
      <ListingDetailContent />
    </Suspense>
  );
}
