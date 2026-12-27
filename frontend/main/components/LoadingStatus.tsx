export function LoadingStatus({
  message,
  className = "",
}: {
  message: string;
  className?: string;
}) {
  return (
    <p
      role="status"
      className={`glass-panel flex items-center gap-3 rounded-[22px] px-4 py-3 text-sm text-ink-soft ${className}`}
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
      />
      {message}
    </p>
  );
}
