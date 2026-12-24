import Link from "next/link";
import { buttonGhost, buttonPrimary } from "@/lib/ui";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-16 sm:px-8 sm:py-24">
      <p className="text-xs font-medium uppercase tracking-[0.18em] text-accent">Error 404</p>
      <h1 className="font-display text-4xl leading-tight text-ink sm:text-5xl">
        This page could not be found
      </h1>
      <p className="max-w-[58ch] text-base leading-relaxed text-ink-soft">
        The address may be outdated, or the listing you are looking for is no longer available.
      </p>
      <div className="flex flex-wrap gap-3 pt-2">
        <Link href="/" className={buttonPrimary}>
          Browse listings
        </Link>
        <Link href="/contact" className={buttonGhost}>
          Contact support
        </Link>
      </div>
    </div>
  );
}
