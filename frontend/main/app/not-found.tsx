import Link from "next/link";
import { Icon } from "@/components/icons";
import { buttonGhost } from "@/lib/ui";

export default function NotFound() {
  return (
    <div className="glass-panel glass-stagger mx-auto my-12 flex w-[calc(100%-2.5rem)] max-w-2xl flex-col gap-5 rounded-[28px] p-6 sm:my-20 sm:p-12">
      <p className="text-xs font-medium uppercase tracking-[0.18em] text-accent">404</p>
      <h1 className="text-balance text-4xl font-medium leading-[1.07] tracking-[-0.045em] text-ink sm:text-5xl">
        Page not found
      </h1>
      <p className="max-w-[58ch] text-base leading-relaxed text-ink-soft">
        The link may be out of date, or the agent may have removed the listing.
      </p>
      <div className="flex flex-wrap gap-3 pt-2">
        <Link href="/" className="glass-cta">
          Browse listings
          <span className="cta-dot"><Icon name="arrow" /></span>
        </Link>
        <Link href="/contact" className={buttonGhost}>
          Contact support
        </Link>
      </div>
    </div>
  );
}
