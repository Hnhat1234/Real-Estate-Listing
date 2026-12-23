const STATUS_STYLES: Record<string, string> = {
  published: "bg-accent-soft text-accent-soft-ink",
  draft: "bg-wash text-ink-soft",
  archived: "bg-warn-soft text-warn",
};

export function ListingStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-xs px-2 py-0.5 text-[11px] font-medium capitalize ${
        STATUS_STYLES[status] ?? STATUS_STYLES.draft
      }`}
    >
      {status}
    </span>
  );
}
