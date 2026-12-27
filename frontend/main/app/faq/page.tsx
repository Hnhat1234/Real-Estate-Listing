import type { Metadata } from "next";
import Link from "next/link";
import { FaqList } from "@/components/FaqList";
import { InfoPage } from "@/components/InfoPage";
import { FAQ_GROUPS } from "@/lib/faq";

export const metadata: Metadata = {
  title: "FAQ",
  description:
    "Learn how to search for a home, contact an agent and publish your own listing.",
};

export default function FaqPage() {
  return (
    <InfoPage
      title="Frequently asked questions"
      intro={
        <p>
          Can’t find your question?{" "}
          <Link href="/contact" className="text-accent underline-offset-4 hover:underline">
            Contact support
          </Link>
        </p>
      }
    >
      <div className="space-y-9">
        {FAQ_GROUPS.map((group) => (
          <section key={group.heading}>
            <h2 className="mb-4 text-xl font-medium tracking-tight text-ink">{group.heading}</h2>
            <FaqList items={group.items} />
          </section>
        ))}
      </div>
    </InfoPage>
  );
}
