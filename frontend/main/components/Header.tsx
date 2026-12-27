"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { GlidePane } from "./GlidePane";
import { LiquidGlass } from "./LiquidGlass";
import { Icon } from "./icons";
import { Menu } from "./Menu";

const NAV_LINKS = [
  { href: "/#homes", label: "Listings" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#faq", label: "FAQ" },
];

const outlineButton =
  "glass-button inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-ink";

function RegisterLink({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/register" onClick={onClick} className="glass-cta">
      Sign up
      <span className="cta-dot"><Icon name="arrow" /></span>
    </Link>
  );
}

function GlassPreference() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    function syncPreference() {
      const active = localStorage.getItem("rel-liquid") === "on";
      document.documentElement.classList.toggle("liquid-enabled", active);
      setEnabled(active);
    }
    syncPreference();
    window.addEventListener("storage", syncPreference);
    return () => window.removeEventListener("storage", syncPreference);
  }, []);

  function toggleEffects() {
    document.documentElement.classList.toggle("liquid-enabled", !enabled);
    localStorage.setItem("rel-liquid", enabled ? "off" : "on");
    setEnabled(!enabled);
  }

  return (
    <button
      type="button"
      className="glass-preference glass-button size-10 shrink-0 items-center justify-center rounded-full"
      aria-label="Liquid glass effects"
      aria-pressed={enabled}
      title={enabled ? "Use system effects settings" : "Enable liquid glass and motion"}
      onClick={toggleEffects}
    >
      <Icon name="sparkles" className="size-5" />
    </button>
  );
}

export function Header() {
  const { status } = useAuth();
  const pathname = usePathname();
  const menuButton = useRef<HTMLButtonElement>(null);
  const [activeSection, setActiveSection] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (pathname !== "/") return;
    const sections = NAV_LINKS.map(({ href }) => document.getElementById(href.slice(2)));
    function updateSection() {
      const marker = window.innerHeight * 0.35;
      const current = sections.find((section) => {
        const rect = section?.getBoundingClientRect();
        return rect && rect.top <= marker && rect.bottom > marker;
      });
      setActiveSection(current?.id ?? "");
    }
    updateSection();
    window.addEventListener("scroll", updateSection, { passive: true });
    window.addEventListener("resize", updateSection);
    return () => {
      window.removeEventListener("scroll", updateSection);
      window.removeEventListener("resize", updateSection);
    };
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }
    const desktop = matchMedia("(min-width: 64rem)");
    const closeMenu = () => setMenuOpen(false);
    desktop.addEventListener("change", closeMenu);
    document.addEventListener("keydown", handleKey);
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      desktop.removeEventListener("change", closeMenu);
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  return (
    <header className="site-header sticky z-40 mx-auto">
      <div className="relative isolate flex h-16 items-center justify-between gap-2 rounded-full py-2 pl-4 pr-2.5 sm:pl-6 lg:h-[72px] lg:pr-4">
        <LiquidGlass />
        <Link
          href="/"
          onClick={() => setMenuOpen(false)}
          className="flex items-center gap-2 font-semibold leading-none tracking-[-0.055em] text-ink"
          aria-label="Real Estate Portal home"
        >
          <img
            src="/nookwell/nookwell-mark.svg"
            width={38}
            height={38}
            alt=""
            className="size-8 shrink-0 sm:size-9"
          />
          <span className="whitespace-nowrap text-[clamp(16px,5.1vw,23px)] xl:text-[28px]">
            Real Estate Portal<span className="text-accent">.</span>
          </span>
        </Link>

        <nav
          className="relative isolate hidden items-center gap-1 text-sm lg:flex xl:text-base"
          aria-label="Main navigation"
        >
          <GlidePane />
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={pathname === "/" && item.href === "/#" + activeSection ? "location" : undefined}
              className="whitespace-nowrap rounded-full px-3 py-2.5 text-ink transition-colors hover:text-accent focus-visible:text-accent aria-[current=location]:text-accent xl:px-4"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3 xl:gap-4">
          <GlassPreference />
          <Link href="/contact" className={`max-lg:hidden ${outlineButton}`}>
            Contact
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
                  Sign in
                </Link>
                <RegisterLink />
              </>
            )}
          </div>

          <button
            ref={menuButton}
            type="button"
            onClick={() => setMenuOpen((current) => !current)}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            className="glass-button flex size-11 items-center justify-center rounded-full text-ink hover:text-accent lg:hidden"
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
          className="glass-popup absolute inset-x-0 top-[calc(100%+10px)] z-30 max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain rounded-3xl lg:hidden"
        >
          <div className="mx-auto w-full max-w-[1440px] px-5 pb-10 pt-6 sm:px-9">
            <nav className="mb-6 grid" aria-label="Mobile navigation">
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
              Contact
              <Icon name="diagonal" className="h-[18px] w-[18px]" />
            </Link>
            <div className="mt-6 flex items-center gap-4 text-base">
              {status === "loading" ? (
                <span className="text-ink-soft">Loading...</span>
              ) : status === "authenticated" ? (
                <Menu onNavigate={() => setMenuOpen(false)} />
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setMenuOpen(false)}
                    className="text-ink transition-colors hover:text-accent"
                  >
                    Sign in
                  </Link>
                  <RegisterLink onClick={() => setMenuOpen(false)} />
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
