import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { InfoPage } from "@/components/InfoPage";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Get help with your account, request agent access or report an inaccurate property listing.",
};

const CHANNELS = [
  {
    title: "Account and listing help",
    icon: "mail",
    description:
      "We can help you sign in, request agent access or publish a listing. Include the email address you used to sign up.",
    email: "support@realestateportal.example",
  },
  {
    title: "Report a listing",
    icon: "flag",
    description: "Send the listing link and tell us what looks wrong, such as the price, address or photos.",
    email: "moderation@realestateportal.example",
  },
];

export default function ContactPage() {
  return (
    <InfoPage
      title="Contact us"
      intro={
        <p>
          To arrange a viewing or ask about the price, look for the agent’s email under
          Contact on the property page.
        </p>
      }
    >
      <div className="glass-stagger grid gap-4">
        {CHANNELS.map((channel) => (
          <section
            key={channel.title}
            className="glass-panel flex flex-col gap-2 rounded-[24px] p-5 sm:p-7"
          >
            <h2 className="flex items-center gap-3 text-xl font-medium tracking-tight text-ink">
              <Icon name={channel.icon} className="size-6 text-accent" />
              {channel.title}
            </h2>
            <p className="leading-relaxed text-ink-soft">{channel.description}</p>
            <a
              href={`mailto:${channel.email}`}
              className="glass-button mt-2 inline-flex max-w-full items-center gap-2 self-start rounded-full px-4 py-2.5 text-sm text-accent"
            >
              <span className="wrap-anywhere">
                {channel.email.split("@")[0]}@<wbr />{channel.email.split("@")[1]}
              </span>
              <Icon name="diagonal" className="size-4 shrink-0" />
            </a>
          </section>
        ))}
        <section className="glass-panel flex flex-col gap-2 rounded-[24px] p-5 sm:p-7">
          <h2 className="flex items-center gap-3 text-xl font-medium tracking-tight text-ink">
            <Icon name="clock" className="size-6 text-accent" />
            Office hours
          </h2>
          <p className="leading-relaxed text-ink-soft">
            Monday to Friday, 9 am to 5 pm (GMT+7). If you write outside these hours, we’ll reply
            the next business day.
          </p>
        </section>
      </div>
    </InfoPage>
  );
}
