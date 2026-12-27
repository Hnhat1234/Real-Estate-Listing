"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { buttonPrimarySmall } from "@/lib/ui";
import { Icon } from "./icons";
import { Menu } from "./Menu";

const NAV_LINKS = [
  { href: "/#homes", label: "Find a home" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#faq", label: "A few answers" },
];

const outlineButton =
  "inline-flex min-h-[46px] items-center justify-center gap-4 rounded-[12px] border border-line-strong px-4 py-2.5 text-base font-medium text-ink transition-colors hover:border-accent hover:bg-surface";

export function Header() {
  const { status } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function handleScroll() {
      setScrolled(window.scrollY > 12);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  const solid = scrolled || menuOpen;

  return (
    <header
      className={`sticky top-0 z-40 transition-[background-color,box-shadow] ${
        solid ? "bg-surface shadow-[0_4px_20px_rgba(36,35,59,0.03)]" : "bg-canvas"
      }`}
    >
      <div className="mx-auto flex h-20 w-full max-w-[1440px] items-center justify-between gap-5 px-5 sm:px-9 lg:h-[92px] lg:px-[clamp(22px,5vw,76px)]">
        <Link
          href="/"
          onClick={() => setMenuOpen(false)}
          className="flex items-center gap-2.5 font-semibold leading-none tracking-[-0.055em] text-ink"
          aria-label="Real Estate Portal home"
        >
          <img
            src="/nookwell/nookwell-mark.svg"
            width={38}
            height={38}
            alt=""
            className="h-[34px] w-[34px] shrink-0 sm:h-[38px] sm:w-[38px]"
          />
          <span className="text-[22px] sm:text-[28px] lg:text-[31px]">
            Real Estate Portal<span className="text-accent">.</span>
          </span>
        </Link>

        <nav
          className="hidden items-center gap-7 text-base lg:flex"
          aria-label="Main navigation"
        >
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="py-[15px] text-ink transition-colors hover:text-accent"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3 sm:gap-4">
          <Link href="/contact" className={`hidden lg:inline-flex ${outlineButton}`}>
            Let&apos;s talk
            <Icon name="diagonal" className="h-[18px] w-[18px]" />
          </Link>

          <div className="hidden items-center gap-4 text-base lg:flex">
            {status === "loading" ? (
              <span className="text-ink-soft">Loading...</span>
            ) : status === "authenticated" ? (
              <Menu />
            ) : (
              <>
                <Link
                  href="/login"
                  className="text-ink transition-colors hover:text-accent"
                >
                  Login
                </Link>
                <Link href="/register" className={buttonPrimarySmall}>
                  Register
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((current) => !current)}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            className="flex h-11 w-11 items-center justify-center rounded-[13px] border border-line-strong text-ink transition-colors hover:border-accent hover:text-accent lg:hidden"
          >
            <Icon name={menuOpen ? "close" : "menu"} className="h-5 w-5" />
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          id="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
          className="fixed inset-0 top-16 z-30 min-h-screen overflow-y-auto bg-lilac lg:hidden"
        >
          <div className="mx-auto w-full max-w-[1440px] px-5 pb-10 pt-6 sm:px-9">
            <p className="text-base text-ink-soft">A good place to begin.</p>
            <nav className="my-6 grid" aria-label="Mobile navigation">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-between gap-5 border-b border-line py-[18px] text-2xl leading-tight text-ink sm:text-[34px]"
                >
                  {item.label}
                  <Icon name="diagonal" className="h-[22px] w-[22px]" />
                </Link>
              ))}
            </nav>
            <Link
              href="/contact"
              onClick={() => setMenuOpen(false)}
              className={`w-full ${outlineButton}`}
            >
              Let&apos;s talk
              <Icon name="diagonal" className="h-[18px] w-[18px]" />
            </Link>
            <div className="mt-6 flex items-center gap-4 text-base">
              {status === "loading" ? (
                <span className="text-ink-soft">Loading...</span>
              ) : status === "authenticated" ? (
                <Menu />
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setMenuOpen(false)}
                    className="text-ink transition-colors hover:text-accent"
                  >
                    Login
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMenuOpen(false)}
                    className={buttonPrimarySmall}
                  >
                    Register
                  </Link>
                </>
              )}
            </div>
            <p className="mt-8 text-base text-ink-soft">
              Homes with a little more life.
              <br />
              People who help you find them.
            </p>
          </div>
        </div>
      )}
    </header>
  );
}
