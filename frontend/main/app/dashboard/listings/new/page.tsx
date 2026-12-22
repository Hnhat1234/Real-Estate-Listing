"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ListingForm } from "@/components/ListingForm";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { apiRequest } from "@/lib/api";
import type { ListingDetail, UserRole } from "@/lib/types";

const LISTING_ROLES: UserRole[] = ["agent", "admin"];

function NewListingContent() {
  const router = useRouter();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">New listing</h1>
        <Link href="/dashboard" className="text-sm hover:underline">
          Back to dashboard
        </Link>
      </div>
      <ListingForm
        submitLabel="Create listing"
        pendingLabel="Creating..."
        onSubmit={async (data) => {
          const created = await apiRequest<ListingDetail>("/listings", {
            method: "POST",
            body: data,
          });
          router.replace(`/dashboard/listings/edit?id=${created.id}`);
        }}
      />
    </div>
  );
}

export default function NewListingPage() {
  return (
    <RequireAuth>
      <RequireRole roles={LISTING_ROLES}>
        <NewListingContent />
      </RequireRole>
    </RequireAuth>
  );
}
