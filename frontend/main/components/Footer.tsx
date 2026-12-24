import Link from "next/link";

const linkClass = "text-ink-soft transition-colors hover:text-ink";

const LINK_GROUPS = [
  {
    heading: "Explore",
    links: [
      { href: "/", label: "Browse listings" },
      { href: "/about", label: "About" },
      { href: "/faq", label: "FAQ" },
    ],
  },
  {
    heading: "Support",
    links: [{ href: "/contact", label: "Contact" }],
  },
  {
    heading: "Legal",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-10 sm:px-8">
        <div className="flex flex-col justify-between gap-8 sm:flex-row">
          <div className="flex max-w-xs flex-col gap-2">
            <span className="font-display text-lg leading-none text-ink">Real Estate Portal</span>
            <p className="text-sm leading-relaxed text-ink-soft">
              A property marketplace for buyers and agents.
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-12 gap-y-6 text-sm">
            {LINK_GROUPS.map((group) => (
              <div key={group.heading} className="flex flex-col gap-2">
                <span className="font-medium text-ink">{group.heading}</span>
                {group.links.map((link) => (
                  <Link key={link.href} href={link.href} className={linkClass}>
                    {link.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
        </div>
        <p className="border-t border-line pt-6 text-xs text-ink-soft">
          © {new Date().getFullYear()} Real Estate Portal. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
