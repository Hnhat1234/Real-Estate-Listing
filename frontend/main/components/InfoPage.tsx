import type { ReactNode } from "react";

export const infoTitleClass =
  "text-balance text-[clamp(2.25rem,4.5vw,3.75rem)] font-medium leading-[1.06] tracking-[-0.05em] text-ink";

export function InfoPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="glass-stagger mx-auto grid w-full max-w-3xl items-start gap-7 px-5 py-9 sm:px-9 sm:py-14 lg:max-w-[1240px] lg:grid-cols-[0.8fr_1.25fr] lg:gap-[6%] lg:py-20">
      <header className="flex flex-col gap-4 text-base leading-relaxed text-ink-soft lg:sticky lg:top-[124px] lg:text-lg">
        <h1 className={infoTitleClass}>{title}</h1>
        {intro}
      </header>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
