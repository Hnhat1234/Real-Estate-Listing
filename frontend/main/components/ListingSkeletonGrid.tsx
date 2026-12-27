export function ListingSkeletonGrid({
  count = 6,
  className = "",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={`grid grid-cols-1 gap-5 ${className}`}>
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="glass-panel min-w-0 overflow-hidden rounded-[22px]">
          <div className="m-1.5 mb-0 aspect-[4/3] animate-pulse rounded-[17px] bg-wash motion-reduce:animate-none" />
          <div className="flex flex-col gap-3 p-5">
            <div className="h-5 w-3/4 animate-pulse rounded bg-wash motion-reduce:animate-none" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-wash motion-reduce:animate-none" />
            <div className="h-6 w-1/3 animate-pulse rounded bg-wash motion-reduce:animate-none" />
            <div className="h-px w-full bg-line" />
            <div className="grid grid-cols-3 gap-3">
              <div className="h-8 animate-pulse rounded bg-wash motion-reduce:animate-none" />
              <div className="h-8 animate-pulse rounded bg-wash motion-reduce:animate-none" />
              <div className="h-8 animate-pulse rounded bg-wash motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
