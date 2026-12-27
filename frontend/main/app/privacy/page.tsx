import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How the Real Estate Portal collects, uses, and protects account, listing, and photo data.",
};

const SECTIONS = [
  {
    heading: "Information we collect",
    paragraphs: [
      "When you create an account, we store your email address, display name, and a hashed password. Profiles may also include optional details you choose to provide.",
      "When you create a listing, we store the property details, address, coordinates, and uploaded photos.",
    ],
  },
  {
    heading: "How we use it",
    paragraphs: [
      "Account details are used to sign you in and manage your access. Listing data is used to display the property on the public site and to power search and filtering.",
      "Uploaded photos are processed by automated image labeling and moderation so that listings and images can be reviewed before appearing publicly.",
    ],
  },
  {
    heading: "Storage in your browser",
    paragraphs: [
      "Your refresh token is kept in session storage so a page reload keeps you signed in, and your theme preference is kept in local storage. We do not use advertising or third-party tracking cookies.",
    ],
  },
  {
    heading: "What becomes public",
    paragraphs: [
      "Published listings are visible to everyone, including the title, description, price, address, coordinates, photos, and the assigned agent's display name and email.",
      "Draft and archived listings are not shown on the public pages.",
    ],
  },
  {
    heading: "Your choices",
    paragraphs: [
      "You can edit or delete your listings from the dashboard at any time. To update account details or request account deletion, contact support.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Privacy Policy</h1>
        <p className="text-sm text-ink-soft">Last updated: December 2026</p>
      </header>

      {SECTIONS.map((section) => (
        <section key={section.heading} className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-ink">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="max-w-[65ch] text-sm leading-relaxed text-ink-soft">
              {paragraph}
            </p>
          ))}
        </section>
      ))}

      <section className="flex flex-col gap-3 border-t border-line pt-6">
        <h2 className="text-base font-semibold text-ink">Contact</h2>
        <p className="max-w-[65ch] text-sm leading-relaxed text-ink-soft">
          Questions about this policy can be sent to{" "}
          <a
            href="mailto:support@realestateportal.example"
            className="text-accent underline-offset-4 hover:underline"
          >
            support@realestateportal.example
          </a>
          .
        </p>
      </section>
    </div>
  );
}
