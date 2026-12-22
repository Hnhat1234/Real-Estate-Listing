"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/dashboard/users", label: "Users" },
  { href: "/dashboard/listings", label: "Listings" },
  { href: "/dashboard/images", label: "Images" },
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-wrap gap-2 text-sm">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={
              active
                ? "rounded-md border border-zinc-900 bg-zinc-900 px-3 py-1 text-white dark:border-white dark:bg-white dark:text-black"
                : "rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
