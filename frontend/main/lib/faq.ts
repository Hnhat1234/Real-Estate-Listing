export const FAQ_GROUPS = [
  {
    heading: "Buying and renting",
    items: [
      {
        question: "Do I need an account to see listings?",
        answer: "No. You can browse properties and view the contact details agents share without signing in.",
        featured: true,
      },
      {
        question: "How can I search within my budget?",
        answer: "Open Filters and choose a currency. Enter the most you want to spend, then select Apply filters. You can also set a minimum price or limit the results by property type and size.",
        featured: true,
      },
      {
        question: "Can I search near a particular address?",
        answer: "Under Search nearby, choose a location and set a distance. You’ll see the closest properties first. Open a listing for the address and a map when available.",
      },
      {
        question: "How do I arrange a viewing?",
        answer: "Look for the agent’s email under Contact on the listing. Include the property address and a couple of times you’re free. The agent can confirm whether the property is still available.",
        featured: true,
      },
    ],
  },
  {
    heading: "Listing a property",
    items: [
      {
        question: "How do I get agent access?",
        answer: "Create an account and verify your email. Then contact support with the email you used to sign up so an administrator can grant you access.",
      },
      {
        question: "How do I add a property?",
        answer: "In your dashboard, select New listing. Enter the property details and address, then mark the location on the map or enter the coordinates. Save the draft to add photos.",
      },
      {
        question: "Why aren’t my photos showing up?",
        answer: "Photos stay hidden during review. We check each upload and tag the rooms and property features we recognize. Open the listing in your dashboard to check the status or replace a rejected photo.",
        featured: true,
      },
      {
        question: "When will my listing appear in search?",
        answer: "Your draft stays private until you publish it. Once you’ve filled in the required details and at least one photo has passed review, select Publish in your dashboard.",
      },
    ],
  },
];

export const FEATURED_FAQS = FAQ_GROUPS.flatMap((group) => group.items).filter(
  (item) => item.featured,
);
