"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";

const itemClass =
  "block w-full rounded px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900";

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
        className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
      >
        Menu
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-10 mt-2 w-48 rounded-md border border-zinc-200 bg-white p-1 text-sm shadow-md dark:border-zinc-800 dark:bg-zinc-950"
        >
          <Link href="/profile" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
            Profile
          </Link>
          {canSeeDashboard && (
            <Link
              href="/dashboard"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={itemClass}
            >
              Dashboard
            </Link>
          )}
          <Link href="/settings" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              toggleTheme();
              setOpen(false);
            }}
            className={itemClass}
          >
            Theme: {theme === "dark" ? "Dark" : "Light"}
          </button>
          <button type="button" role="menuitem" onClick={handleLogout} className={itemClass}>
            Logout
          </button>
        </div>
      )}
    </div>
  );
}
