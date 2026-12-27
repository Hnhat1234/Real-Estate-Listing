import Link from "next/link";
import { GlidePane } from "./GlidePane";
import { Icon } from "./icons";

const LINKS = [
  { href: "/#homes", label: "Listings" },
  { href: "/about", label: "About us" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
];

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
];

export function Footer() {
  return (
    <footer className="glass-panel pb-6 pt-10 sm:pt-14">
      <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-9 lg:px-[clamp(22px,5vw,76px)]">
        <div className="flex flex-wrap items-center justify-between gap-8">
          <div>
            <Link
              href="/"
              className="flex items-center gap-2.5 font-semibold leading-none tracking-[-0.055em] text-ink"
              aria-label="Real Estate Portal home"
            >
              <img
                src="/nookwell/nookwell-mark.svg"
                width={38}
                height={38}
                alt=""
                className="h-[34px] w-[34px] sm:h-[38px] sm:w-[38px]"
              />
              <span className="text-[28px] sm:text-[31px]">
                Real Estate Portal<span className="text-accent">.</span>
              </span>
            </Link>
          </div>
          <nav
            aria-label="Footer navigation"
            className="relative isolate -mx-2.5 grid grid-cols-2 gap-1 text-[15px] min-[410px]:flex min-[410px]:flex-wrap sm:mx-0 sm:ml-auto"
          >
            <GlidePane />
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full px-2.5 py-2 text-ink transition-colors hover:text-accent sm:px-3"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <a
            href="#main"
            aria-label="Back to top"
            className="glass-button hidden size-[46px] shrink-0 items-center justify-center rounded-full text-accent sm:flex"
          >
            <Icon name="arrow" className="h-6 w-6 -rotate-90" />
          </a>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-line pt-5 text-xs text-ink-soft sm:flex-row sm:justify-between">
          <span>
            © {new Date().getFullYear()} Real Estate Portal. All rights reserved.
          </span>
          <span className="flex gap-4">
            {LEGAL_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent"
              >
                {link.label}
              </Link>
            ))}
          </span>
        </div>
      </div>
    </footer>
  );
}
