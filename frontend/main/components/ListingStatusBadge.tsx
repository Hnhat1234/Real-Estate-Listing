const STATUS_STYLES: Record<string, string> = {
  published: "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300",
  draft: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  archived: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
};

export function ListingStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium capitalize ${
        STATUS_STYLES[status] ?? STATUS_STYLES.draft
      }`}
    >
      {status}
    </span>
  );
}
