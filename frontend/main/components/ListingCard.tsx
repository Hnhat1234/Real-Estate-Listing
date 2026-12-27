import Link from "next/link";
import type { ReactNode } from "react";
import { ListingLabels } from "@/components/ListingLabels";
import { ListingStatusBadge } from "@/components/ListingStatusBadge";
import { formatAddress, formatDistance, formatListingType, formatPrice } from "@/lib/format";
import type { ListingSummary } from "@/lib/types";

interface ListingCardProps {
  listing: ListingSummary;
  actions?: ReactNode;
}

export function ListingCard({ listing, actions }: ListingCardProps) {
  const specs = [
    { label: "Beds", value: listing.bedrooms != null ? String(listing.bedrooms) : "—" },
    { label: "Baths", value: listing.bathrooms != null ? String(listing.bathrooms) : "—" },
    { label: "Area", value: listing.areaSqm != null ? `${listing.areaSqm} m²` : "—" },
  ];

  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-line-strong">
      <Link href={`/listings/view?id=${listing.id}`} className="flex flex-1 flex-col">
        <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-wash">
          {listing.coverImageUrl ? (
            <img
              src={listing.coverImageUrl}
              alt={listing.title}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-sm text-ink-soft">
              No image
            </div>
          )}
          <span className="absolute left-3 top-3">
            <ListingStatusBadge status={listing.status} />
          </span>
          <span className="absolute right-3 top-3 rounded-xs bg-surface/90 px-2 py-0.5 text-[11px] font-medium text-ink">
            {formatListingType(listing.listingType)}
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-xl leading-snug text-ink underline-offset-4 group-hover:underline">
              {listing.title}
            </h2>
            <p className="text-sm text-ink-soft">
              {formatAddress(listing.address)}
              {listing.distanceMeters != null && (
                <span className="text-accent">
                  {" "}
                  · {formatDistance(listing.distanceMeters)} away
                </span>
              )}
            </p>
          </div>
          <ListingLabels labels={listing.labels} />
          <p className="mt-auto font-display text-xl leading-none text-ink">
            {formatPrice(listing.priceAmount, listing.currency)}
          </p>
          <dl className="grid grid-cols-3 border-t border-line pt-3 text-sm">
            {specs.map((spec, index) => (
              <div key={spec.label} className={index > 0 ? "border-l border-line pl-3" : ""}>
                <dt className="text-[11px] text-ink-soft">{spec.label}</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{spec.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Link>
      {actions && (
        <div className="flex flex-wrap gap-2 border-t border-line p-3">{actions}</div>
      )}
    </article>
  );
}
