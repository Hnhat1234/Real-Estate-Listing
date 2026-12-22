"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { buttonPrimarySmall } from "@/lib/ui";
import { Menu } from "./Menu";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
];

export function Header() {
  const { status } = useAuth();
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-canvas">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-3 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-display text-xl leading-none text-ink"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="h-6 w-6 shrink-0 text-accent"
            >
              <rect
                x="2"
                y="2"
                width="20"
                height="20"
                rx="2"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="M2 9h20M9 9v13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <circle cx="15.5" cy="15.5" r="2" fill="currentColor" />
            </svg>
            Real Estate Portal
          </Link>
          <nav className="flex items-center gap-5 text-sm" aria-label="Primary">
            {NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`transition-colors ${
                    active
                      ? "font-medium text-ink underline decoration-accent decoration-2 underline-offset-[10px]"
                      : "text-ink-soft hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {status === "loading" ? (
          <span className="text-sm text-ink-soft">Loading...</span>
        ) : status === "authenticated" ? (
          <Menu />
        ) : (
          <nav className="flex items-center gap-4 text-sm" aria-label="Account">
            <Link
              href="/login"
              className="text-ink-soft transition-colors hover:text-ink"
            >
              Login
            </Link>
            <Link href="/register" className={buttonPrimarySmall}>
              Register
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
