import type { LabelGroups } from "@/lib/types";

const GROUP_ORDER: (keyof LabelGroups)[] = ["Property", "Room"];

export function ListingLabels({
  labels,
  className = "",
}: {
  labels?: LabelGroups | null;
  className?: string;
}) {
  const groups = GROUP_ORDER.map((group) => ({
    group,
    values: labels?.[group] ?? [],
  })).filter((entry) => entry.values.length > 0);

  if (groups.length === 0) return null;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {groups.map(({ group, values }) => (
        <div key={group} className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-ink-soft">{group}:</span>
          {values.map((value) => (
            <span
              key={value}
              className="rounded-xs border border-line px-1.5 py-0.5 text-[11px] text-ink-soft"
            >
              {value}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
