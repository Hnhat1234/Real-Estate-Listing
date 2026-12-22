"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { Menu } from "./Menu";

export function Header() {
  const { status } = useAuth();

  return (
    <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3">
        <div className="flex items-center gap-6">
          <Link href="/" className="text-lg font-semibold">
            Real Estate Portal
          </Link>
          <nav className="flex items-center gap-4 text-sm" aria-label="Primary">
            <Link href="/" className="hover:underline">
              Home
            </Link>
            <Link href="/about" className="hover:underline">
              About
            </Link>
          </nav>
        </div>
        {status === "loading" ? (
          <span className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</span>
        ) : status === "authenticated" ? (
          <Menu />
        ) : (
          <nav className="flex items-center gap-4 text-sm" aria-label="Account">
            <Link href="/login" className="hover:underline">
              Login
            </Link>
            <Link
              href="/register"
              className="rounded-md bg-zinc-900 px-3 py-1 text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
            >
              Register
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
