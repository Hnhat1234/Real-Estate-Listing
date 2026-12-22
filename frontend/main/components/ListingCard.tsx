import { ListingStatusBadge } from "@/components/ListingStatusBadge";
import { formatAddress, formatPrice } from "@/lib/format";
import type { ListingSummary } from "@/lib/types";

export function ListingCard({ listing }: { listing: ListingSummary }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex aspect-[4/3] items-center justify-center bg-zinc-100 text-sm text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
        {listing.coverImageUrl ? (
          <img
            src={listing.coverImageUrl}
            alt={listing.title}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          "No image"
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4 text-sm">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium">{listing.title}</p>
          <ListingStatusBadge status={listing.status} />
        </div>
        <p className="text-zinc-500 dark:text-zinc-400">{formatAddress(listing.address)}</p>
        <p className="font-medium">{formatPrice(listing.priceAmount, listing.currency)}</p>
      </div>
    </article>
  );
}
