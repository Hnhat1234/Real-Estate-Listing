import type { ReactNode } from "react";

const ICONS: Record<string, ReactNode> = {
  sparkles: <path d="M9 4c.8 6.1 2 7.4 8 8.5-6 1-7.2 2.4-8 8.5-1-6.1-2.2-7.5-8-8.5C6.8 11.4 8 10.1 9 4ZM18 2c.5 3.1 1.2 4 4 4.5-2.8.5-3.5 1.4-4 4.5-.5-3.1-1.2-4-4-4.5 2.8-.5 3.5-1.4 4-4.5Z" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  diagonal: <path d="M6 18 18 6M6 6h12v12" />,
  pin: (
    <>
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  bed: (
    <path d="M3 19V5m0 10h18v4m-18-8h18v4M5 11V7h6v4m0 0V7h8a2 2 0 0 1 2 2v2" />
  ),
  bath: (
    <path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5Zm3 0V5a3 3 0 0 1 6 0m-3 0h6M7 20v2m10-2v2" />
  ),
  area: (
    <path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5M4 4l5 5m11-5-5 5m5 11-5-5M4 20l5-5" />
  ),
  heart: <path d="M20 5c-3-3-7-1-8 2-1-3-5-5-8-2-5 5 8 15 8 15S25 10 20 5Z" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  flag: <path d="M5 21V4c6-5 8 5 15 0v11c-7 5-9-5-15 0" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
};

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  className = "h-6 w-6",
}: {
  name: IconName;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {ICONS[name]}
    </svg>
  );
}
