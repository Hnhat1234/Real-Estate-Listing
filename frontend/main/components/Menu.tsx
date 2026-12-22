"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import { buttonGhostSmall } from "@/lib/ui";

const itemClass =
  "flex w-full items-center rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-wash";

export function Menu() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (!user) return null;

  const canSeeDashboard = user.role === "agent" || user.role === "admin";
  const accountLabel = user.displayName || user.email;

  async function handleLogout() {
    setOpen(false);
    await logout();
    router.push("/login");
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`${buttonGhostSmall} gap-2`}
      >
        <span className="max-w-40 truncate">{accountLabel}</span>
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className={`h-3.5 w-3.5 text-ink-soft transition-transform ${
            open ? "rotate-180" : ""
          }`}
        >
          <path
            d="M4 6l4 4 4-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-2 w-56 rounded-lg border border-line bg-surface p-1.5 text-sm shadow-lg"
        >
          <Link
            href="/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className={`${itemClass} text-ink`}
          >
            Profile
          </Link>
          {canSeeDashboard && (
            <Link
              href="/dashboard"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={`${itemClass} text-ink`}
            >
              Dashboard
            </Link>
          )}
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className={`${itemClass} text-ink`}
          >
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              toggleTheme();
              setOpen(false);
            }}
            className={`${itemClass} text-ink`}
          >
            Switch to {theme === "dark" ? "light" : "dark"} theme
          </button>
          <div role="separator" className="my-1.5 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            className={`${itemClass} text-danger hover:bg-danger-soft`}
          >
            Logout
          </button>
        </div>
      )}
    </div>
  );
}
