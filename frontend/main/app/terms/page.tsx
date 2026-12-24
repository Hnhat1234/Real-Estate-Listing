import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The rules for using the Real Estate Portal, publishing listings, and uploading photos.",
};

const SECTIONS = [
  {
    heading: "Using the service",
    paragraphs: [
      "By accessing the Real Estate Portal you agree to these terms. You must provide accurate account information and keep your password confidential. You are responsible for activity performed under your account.",
    ],
  },
  {
    heading: "Listings and content",
    paragraphs: [
      "You may publish property listings only for properties you are authorised to advertise, and the details you provide must be accurate. You confirm that you own the rights to the photos you upload.",
      "Listings and photos may be reviewed, labeled, moderated, or removed when they appear incomplete, misleading, or in breach of these terms.",
    ],
  },
  {
    heading: "Prohibited conduct",
    paragraphs: [
      "Do not upload unlawful, fraudulent, misleading, or infringing content, do not impersonate another person, and do not attempt to disrupt or gain unauthorised access to the service.",
    ],
  },
  {
    heading: "Availability and changes",
    paragraphs: [
      "The service is provided on an as-is basis and features may change without notice. We are not liable for losses arising from interruptions or from relying on information shown in a listing.",
    ],
  },
  {
    heading: "Changes to these terms",
    paragraphs: [
      "We may update these terms from time to time. Continued use of the service after an update means you accept the revised terms.",
    ],
  },
];

export default function TermsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
          Terms of Service
        </h1>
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
          Questions about these terms can be sent to{" "}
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
