"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import { buttonGhostSmall } from "@/lib/ui";
import { GlidePane } from "./GlidePane";

const itemClass =
  "flex w-full items-center rounded-xl px-3 py-2.5 text-left text-sm transition-colors";

export function Menu({ onNavigate }: { onNavigate?: () => void }) {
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

  function closeMenu() {
    setOpen(false);
    onNavigate?.();
  }

  async function handleLogout() {
    closeMenu();
    await logout();
    router.push("/login");
  }

  return (
    <div className="relative max-lg:w-full" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`${buttonGhostSmall} min-h-10 gap-2 max-lg:w-full`}
      >
        <span className="max-w-32 truncate xl:max-w-40">{accountLabel}</span>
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
          className="glass-popup relative isolate z-30 mt-2 rounded-[18px] p-1.5 text-sm lg:absolute lg:right-0 lg:mt-5 lg:w-56"
        >
          <GlidePane />
          <Link
            href="/profile"
            role="menuitem"
            onClick={closeMenu}
            className={`${itemClass} text-ink`}
          >
            Profile
          </Link>
          {canSeeDashboard && (
            <Link
              href="/dashboard"
              role="menuitem"
              onClick={closeMenu}
              className={`${itemClass} text-ink`}
            >
              Dashboard
            </Link>
          )}
          <Link
            href="/settings"
            role="menuitem"
            onClick={closeMenu}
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
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
