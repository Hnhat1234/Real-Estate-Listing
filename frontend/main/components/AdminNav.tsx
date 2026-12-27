"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GlidePane } from "./GlidePane";

const TABS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/users", label: "Users" },
  { href: "/dashboard/listings", label: "Listings" },
];

export function AdminNav() {
  const pathname = usePathname().replace(/\/$/, "");

  return (
    <nav
      className="glass-panel relative isolate flex w-fit flex-wrap items-center gap-1 rounded-full p-1 text-sm"
      aria-label="Admin sections"
    >
      <GlidePane />
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className="rounded-full px-3 py-2 text-ink-soft transition-colors hover:text-ink aria-[current=page]:font-medium aria-[current=page]:text-accent"
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
