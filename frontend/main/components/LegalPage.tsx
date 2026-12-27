import { GlidePane } from "./GlidePane";
import { InfoPage } from "./InfoPage";

type Section = { heading: string; paragraphs: string[] };

function sectionId(heading: string) {
  return heading.toLowerCase().replaceAll(" ", "-");
}

export function LegalPage({
  title,
  sections,
  contact,
}: {
  title: string;
  sections: Section[];
  contact: string;
}) {
  return (
    <InfoPage
      title={title}
      intro={
        <>
          <p className="text-sm">Last updated: December 2026</p>
          <nav
            aria-label={`${title} sections`}
            className="glass-panel relative isolate mt-3 hidden max-w-xs flex-col rounded-[24px] p-2 lg:flex"
          >
            <GlidePane />
            {[...sections.map(({ heading }) => heading), "Contact"].map((heading) => (
              <a
                key={heading}
                href={`#${sectionId(heading)}`}
                className="rounded-full px-4 py-2.5 text-[15px] leading-snug text-ink transition-colors hover:text-accent focus-visible:text-accent"
              >
                {heading}
              </a>
            ))}
          </nav>
        </>
      }
    >
      <article className="glass-panel divide-y divide-ink/10 rounded-[26px] px-5 leading-relaxed text-ink-soft sm:px-9">
        {sections.map(({ heading, paragraphs }) => (
          <section key={heading} id={sectionId(heading)} className="space-y-3 py-6 sm:py-8">
            <h2 className="text-xl font-medium tracking-tight text-ink">{heading}</h2>
            {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}
        <section id="contact" className="space-y-3 py-6 sm:py-8">
          <h2 className="text-xl font-medium tracking-tight text-ink">Contact</h2>
          <p>
            {contact}{" "}
            <a
              href="mailto:support@realestateportal.example"
              className="wrap-anywhere text-accent underline-offset-4 hover:underline"
            >
              support@realestateportal.example
            </a>
            .
          </p>
        </section>
      </article>
    </InfoPage>
  );
}
