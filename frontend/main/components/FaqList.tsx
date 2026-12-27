import { Icon } from "./icons";

export function FaqList({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <div className="flex flex-col gap-3">
      {items.map(({ question, answer }) => (
        <details key={question} className="glass-panel glass-question group rounded-[20px]">
          <summary className="flex list-none items-center justify-between gap-4 rounded-[20px] px-5 py-4 text-base font-medium leading-snug text-ink hover:text-accent group-open:text-accent sm:px-6 sm:text-lg [&::-webkit-details-marker]:hidden">
            {question}
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
              <Icon name="chevron" className="size-5 group-open:rotate-180" />
            </span>
          </summary>
          <p className="max-w-[65ch] px-5 pb-5 leading-relaxed text-ink-soft sm:px-6 sm:pb-6">
            {answer}
          </p>
        </details>
      ))}
    </div>
  );
}
