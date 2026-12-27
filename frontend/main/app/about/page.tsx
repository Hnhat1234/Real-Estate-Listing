import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About",
  description:
    "Learn how the Real Estate Portal connects visitors, agents, and administrators around property listings.",
};

export default function AboutPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">About</h1>
      <div className="flex max-w-[62ch] flex-col gap-4 text-base leading-relaxed text-ink-soft">
        <p>
          Real Estate Listing Portal is a property marketplace where visitors browse published
          listings with their location, price, and status.
        </p>
        <p>
          Agents can create and manage their own listings, upload property photos, and publish
          them once the details are complete. Uploaded photos are labeled and moderated before
          appearing on the public site.
        </p>
        <p>
          Administrators review listings and images, manage account access, and keep the
          marketplace organized.
        </p>
      </div>
    </div>
  );
}
