import type { Metadata } from "next";
import Link from "next/link";
import { infoTitleClass } from "@/components/InfoPage";
import { LiquidGlass } from "@/components/LiquidGlass";

export const metadata: Metadata = {
  title: "About us",
  description:
    "Find out who posts properties on Real Estate Portal, how to reach an agent and where to report a listing.",
};

export default function AboutPage() {
  return (
    <div className="glass-stagger mx-auto grid w-full max-w-3xl px-4 py-8 sm:px-9 sm:py-14 lg:max-w-[1240px] lg:grid-cols-12 lg:items-center">
      <div
        aria-hidden="true"
        className="h-[clamp(220px,48vw,350px)] rounded-[28px] bg-[url('/nookwell/interior.webp')] bg-cover bg-center lg:col-span-7 lg:col-start-6 lg:row-start-1 lg:h-full lg:min-h-[510px] lg:rounded-[32px]"
      />
      <article className="relative isolate mx-2 -mt-16 flex flex-col gap-4 rounded-[24px] p-6 leading-relaxed text-ink sm:mx-5 sm:p-10 lg:col-span-6 lg:col-start-1 lg:row-start-1 lg:mx-0 lg:my-10 lg:rounded-[30px] lg:text-[17px]">
        <LiquidGlass />
        <h1 className={`${infoTitleClass} mb-2`}>About us</h1>
        <p>
          Agents use Real Estate Portal to list homes, offices and land for sale or rent.
          You can browse listings without signing up.
        </p>
        <p>
          If you’re wondering when you can move in or whether the rent includes parking,
          ask the agent who posted the listing. Look for their email under Contact.
        </p>
        <p>
          We check photos before they go live. If a price looks wrong or the photos
          show a different property,{" "}
          <Link href="/contact" className="text-accent underline underline-offset-4 hover:text-accent-hover">
            send us the listing link
          </Link>
          .
        </p>
      </article>
    </div>
  );
}
