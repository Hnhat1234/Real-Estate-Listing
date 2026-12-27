import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How the Real Estate Portal collects, uses, and protects account, listing, and photo data.",
};

const SECTIONS = [
  {
    heading: "Information we collect",
    paragraphs: [
      "When you create an account, we store your email address, display name, and a hashed password. Profiles may also include optional details you choose to provide.",
      "When you create a listing, we store the property details, address, coordinates, and uploaded photos.",
    ],
  },
  {
    heading: "How we use it",
    paragraphs: [
      "Account details are used to sign you in and manage your access. Listing data is used to display the property on the public site and to power search and filtering.",
      "Uploaded photos are processed by automated image labeling and moderation so that listings and images can be reviewed before appearing publicly.",
    ],
  },
  {
    heading: "Storage in your browser",
    paragraphs: [
      "Your refresh token is kept in session storage so a page reload keeps you signed in, and your theme preference is kept in local storage. We do not use advertising or third-party tracking cookies.",
    ],
  },
  {
    heading: "What becomes public",
    paragraphs: [
      "Published listings are visible to everyone, including the title, description, price, address, coordinates, photos, and the assigned agent's display name and email.",
      "Draft and archived listings are not shown on the public pages.",
    ],
  },
  {
    heading: "Your choices",
    paragraphs: [
      "You can edit or delete your listings from the dashboard at any time. To update account details or request account deletion, contact support.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      sections={SECTIONS}
      contact="Questions about this policy can be sent to"
    />
  );
}
