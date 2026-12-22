export default function AboutPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">About</h1>
      <div className="flex flex-col gap-4 text-sm text-zinc-600 dark:text-zinc-400">
        <p>
          Real Estate Listing Portal is a property marketplace where visitors browse published
          listings with their location, price, and status.
        </p>
        <p>
          Agents can create and manage their own listings, upload property photos, and publish
          them once the details are complete. Uploaded photos are labeled and moderated before
          appearing on the public site.
        </p>
        <p>
          Administrators review listings and images, manage account access, and keep the
          marketplace organized.
        </p>
      </div>
    </div>
  );
}
