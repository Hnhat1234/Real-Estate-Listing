"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ListingLabels } from "@/components/ListingLabels";
import { ListingStatusBadge } from "@/components/ListingStatusBadge";
import { LoadingStatus } from "@/components/LoadingStatus";
import { ApiError, apiRequest } from "@/lib/api";
import { formatAddress, formatListingType, formatPrice } from "@/lib/format";
import { alertErrorClass } from "@/lib/ui";
import type { ListingDetail } from "@/lib/types";

const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

function ListingDetailLoading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 sm:px-8 sm:py-14">
      <LoadingStatus message="Loading listing..." className="self-start" />
      <div aria-hidden="true" className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="h-10 w-2/3 animate-pulse rounded-lg bg-wash motion-reduce:animate-none" />
          <div className="h-8 w-40 animate-pulse rounded-lg bg-wash motion-reduce:animate-none" />
        </div>
        <div className="glass-panel aspect-[16/9] rounded-[24px] p-1.5">
          <div className="h-full animate-pulse rounded-[19px] bg-wash motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}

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
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-12 sm:px-8">
        <Link
          href="/"
          className="text-sm text-ink-soft transition-colors hover:text-ink"
        >
          Back to listings
        </Link>
        <p role="alert" className={alertErrorClass}>
          Choose a property from the listings to see its details.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-12 sm:px-8">
        <Link
          href="/"
          className="text-sm text-ink-soft transition-colors hover:text-ink"
        >
          Back to listings
        </Link>
        <p role="alert" className={alertErrorClass}>
          {error}
        </p>
      </div>
    );
  }

  if (!listing) {
    return <ListingDetailLoading />;
  }

  const [coverImage, ...moreImages] = listing.images;
  const hasLabels =
    (listing.labels.Property?.length ?? 0) + (listing.labels.Room?.length ?? 0) > 0;
  const specs = [
    { label: "Type", value: listing.propertyType },
    { label: "Listing type", value: formatListingType(listing.listingType) },
    { label: "Bedrooms", value: listing.bedrooms ?? "—" },
    { label: "Bathrooms", value: listing.bathrooms ?? "—" },
    { label: "Area", value: listing.areaSqm != null ? `${listing.areaSqm} m²` : "—" },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
      <Link href="/" className="text-sm text-ink-soft transition-colors hover:text-ink">
        Back to listings
      </Link>

      <header className="flex flex-col gap-4 border-b border-line pb-7">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
            {listing.title}
          </h1>
          <ListingStatusBadge status={listing.status} />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p className="font-display text-3xl leading-none text-ink">
            {formatPrice(listing.priceAmount, listing.currency)}
          </p>
          <p className="text-sm text-ink-soft">{formatAddress(listing.address)}</p>
        </div>
      </header>

      <section aria-label="Photos" className="flex flex-col gap-2">
        {listing.images.length === 0 ? (
          <div className="glass-panel flex aspect-[16/9] items-center justify-center rounded-[22px] p-5 text-sm text-ink-soft sm:p-8">
            No photos yet
          </div>
        ) : (
          <>
            <figure className="glass-panel aspect-[16/9] overflow-hidden rounded-[24px] p-1.5">
              {coverImage.url ? (
                <img
                  src={coverImage.url}
                  alt={`${listing.title} photo 1`}
                  className="h-full w-full rounded-[19px] object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-sm text-ink-soft">
                  Photo unavailable
                </div>
              )}
            </figure>
            {moreImages.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {moreImages.map((image, index) => (
                  <figure
                    key={image.id}
                    className="glass-panel aspect-[4/3] overflow-hidden rounded-[22px] p-1.5"
                  >
                    {image.url ? (
                      <img
                        src={image.url}
                        alt={`${listing.title} photo ${index + 2}`}
                        loading="lazy"
                        className="h-full w-full rounded-[17px] object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-ink-soft">
                        Photo unavailable
                      </div>
                    )}
                  </figure>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="flex flex-col gap-8">
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">Description</h2>
            <p className="max-w-[65ch] whitespace-pre-line text-sm leading-relaxed text-ink-soft">
              {listing.description || "No description provided."}
            </p>
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">Property details</h2>
            <dl className="glass-panel grid grid-cols-2 overflow-hidden rounded-[22px] sm:grid-cols-4">
              {specs.map((spec) => (
                <div key={spec.label} className="p-4">
                  <dt className="text-xs text-ink-soft">{spec.label}</dt>
                  <dd className="mt-1 text-sm font-medium capitalize text-ink">
                    {spec.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {hasLabels && (
            <section className="flex flex-col gap-3">
              <h2 className="text-base font-semibold text-ink">Features</h2>
              <ListingLabels labels={listing.labels} />
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">Address</h2>
            <p className="max-w-[65ch] text-sm text-ink-soft">
              {formatAddress(listing.address)}
            </p>
          </section>

          {GOOGLE_MAPS_API_KEY && (
            <section className="flex flex-col gap-3">
              <h2 className="text-base font-semibold text-ink">Map</h2>
              <div className="glass-panel aspect-[16/9] overflow-hidden rounded-[22px] p-1.5">
                <iframe
                  title={`Map showing ${listing.title}`}
                  src={`https://www.google.com/maps/embed/v1/place?key=${GOOGLE_MAPS_API_KEY}&q=${listing.location.lat},${listing.location.lng}`}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                  className="h-full w-full rounded-[17px] border-0 bg-wash"
                />
              </div>
            </section>
          )}
        </article>

        {listing.agent && (
          <aside className="h-fit lg:sticky lg:top-28">
            <div className="glass-panel flex flex-col gap-4 rounded-[22px] p-5">
              <h2 className="text-base font-semibold text-ink">Contact</h2>
              <div className="flex flex-col gap-1">
                {listing.agent.displayName && (
                  <p className="font-medium text-ink">{listing.agent.displayName}</p>
                )}
                <a
                  href={`mailto:${listing.agent.email}`}
                  className="break-all text-sm text-accent underline-offset-4 hover:underline"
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
    <Suspense fallback={<ListingDetailLoading />}>
      <ListingDetailContent />
    </Suspense>
  );
}
