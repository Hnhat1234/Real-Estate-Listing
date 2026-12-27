import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The rules for using the Real Estate Portal, publishing listings, and uploading photos.",
};

const SECTIONS = [
  {
    heading: "Using the service",
    paragraphs: [
      "By accessing the Real Estate Portal you agree to these terms. You must provide accurate account information and keep your password confidential. You are responsible for activity performed under your account.",
    ],
  },
  {
    heading: "Listings and content",
    paragraphs: [
      "You may publish property listings only for properties you are authorised to advertise, and the details you provide must be accurate. You confirm that you own the rights to the photos you upload.",
      "Listings and photos may be reviewed, labeled, moderated, or removed when they appear incomplete, misleading, or in breach of these terms.",
    ],
  },
  {
    heading: "Prohibited conduct",
    paragraphs: [
      "Do not upload unlawful, fraudulent, misleading, or infringing content, do not impersonate another person, and do not attempt to disrupt or gain unauthorised access to the service.",
    ],
  },
  {
    heading: "Availability and changes",
    paragraphs: [
      "The service is provided on an as-is basis and features may change without notice. We are not liable for losses arising from interruptions or from relying on information shown in a listing.",
    ],
  },
  {
    heading: "Changes to these terms",
    paragraphs: [
      "We may update these terms from time to time. Continued use of the service after an update means you accept the revised terms.",
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      sections={SECTIONS}
      contact="Questions about these terms can be sent to"
    />
  );
}
