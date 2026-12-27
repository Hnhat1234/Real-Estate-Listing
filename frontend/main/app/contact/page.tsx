import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Reach the Real Estate Portal team for help with listings, accounts, or reporting a listing.",
};

const CHANNELS = [
  {
    title: "General support",
    description: "Questions about browsing, your account, or the listing process.",
    email: "support@realestateportal.example",
  },
  {
    title: "Report a listing",
    description: "Flag misleading photos, incorrect pricing, or content that breaks the rules.",
    email: "moderation@realestateportal.example",
  },
];

export default function ContactPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Contact</h1>
        <p className="max-w-[62ch] text-base leading-relaxed text-ink-soft">
          Need a hand with a listing or your account? Reach the team using the addresses below.
          Include the email linked to your account so we can find it quickly.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {CHANNELS.map((channel) => (
          <section
            key={channel.title}
            className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-5"
          >
            <h2 className="text-base font-semibold text-ink">{channel.title}</h2>
            <p className="text-sm leading-relaxed text-ink-soft">{channel.description}</p>
            <a
              href={`mailto:${channel.email}`}
              className="mt-1 break-all text-sm text-accent underline-offset-4 hover:underline"
            >
              {channel.email}
            </a>
          </section>
        ))}
      </div>

      <section className="flex flex-col gap-2 rounded-lg border border-line bg-wash p-5">
        <h2 className="text-base font-semibold text-ink">Office hours</h2>
        <p className="text-sm text-ink-soft">
          Monday to Friday, 9:00 – 17:00 (GMT+7). Messages sent outside these hours are answered on
          the next business day.
        </p>
      </section>
    </div>
  );
}
