import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "FAQ",
  description:
    "Answers to common questions about browsing listings, searching, photos, and publishing properties.",
};

const FAQ_GROUPS = [
  {
    heading: "Browsing and searching",
    items: [
      {
        question: "Do I need an account to browse listings?",
        answer:
          "No. Published listings are visible to everyone. An account is only needed for managing your profile and listings.",
      },
      {
        question: "How do I narrow down the listings?",
        answer:
          "Use the search box for a title, address, or city, and open Filters to narrow by property type, currency, price range, and area.",
      },
      {
        question: "How do I see where a property is located?",
        answer:
          "Each listing page shows the address and an embedded map pinned to the property's coordinates.",
      },
      {
        question: "How do I contact the agent?",
        answer:
          "The listing page shows the agent's email address when an agent is assigned to the listing.",
      },
    ],
  },
  {
    heading: "Listing a property",
    items: [
      {
        question: "How do I become an agent?",
        answer:
          "Register for an account first. Creating listings requires the agent role, which an administrator assigns to your account.",
      },
      {
        question: "How do I create a listing?",
        answer:
          "Open the dashboard and choose New listing. Fill in the property details, address, and pick the location on the map to set its coordinates.",
      },
      {
        question: "What happens to photos I upload?",
        answer:
          "Uploaded photos are automatically labeled and moderated before they appear publicly. Rejected photos show the reason so you can replace them.",
      },
      {
        question: "When does a listing become public?",
        answer:
          "New listings start as drafts. They appear on the home page only after you publish them from the dashboard.",
      },
    ],
  },
];

export default function FaqPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
          Frequently asked questions
        </h1>
        <p className="max-w-[62ch] text-base leading-relaxed text-ink-soft">
          Quick answers about browsing, listing, and managing properties on the portal.
        </p>
      </header>

      {FAQ_GROUPS.map((group) => (
        <section key={group.heading} className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-ink">{group.heading}</h2>
          <div className="flex flex-col gap-2">
            {group.items.map((item) => (
              <details
                key={item.question}
                className="group rounded-lg border border-line bg-surface px-4 py-3 open:bg-wash"
              >
                <summary className="cursor-pointer text-sm font-medium text-ink">
                  {item.question}
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
