"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth, RequireRole } from "@/components/RequireAuth";
import { ApiError, apiRequest } from "@/lib/api";
import type { AdminImage, Page, UserRole } from "@/lib/types";

const ADMIN_ROLES: UserRole[] = ["admin"];

function AdminImagesContent() {
  const [images, setImages] = useState<AdminImage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiRequest<Page<AdminImage>>("/admin/images")
      .then((result) => setImages(result.data))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Unable to load images."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function moderate(image: AdminImage, action: "approve" | "reject" | "reprocess") {
    const reason = window.prompt(`Reason to ${action} image ${image.id}:`);
    if (!reason) return;
    setBusyId(image.id);
    setError(null);
    try {
      if (action === "reprocess") {
        await apiRequest(`/admin/images/${image.id}/reprocess`, {
          method: "POST",
          body: { reason },
        });
      } else {
        await apiRequest(`/admin/images/${image.id}/moderation`, {
          method: "PATCH",
          body: { decision: action, reason },
        });
      }
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update image.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <AdminNav />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {images === null && !error ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
      ) : images && images.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No images found.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {images?.map((image) => (
            <li
              key={image.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800"
            >
              <div>
                <p className="font-medium">{image.id}</p>
                <p className="text-zinc-500 dark:text-zinc-400">
                  {image.status} · listing {image.listingId}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === image.id}
                  onClick={() => moderate(image, "approve")}
                  className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyId === image.id}
                  onClick={() => moderate(image, "reject")}
                  className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={busyId === image.id}
                  onClick={() => moderate(image, "reprocess")}
                  className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  Reprocess
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AdminImagesPage() {
  return (
    <RequireAuth>
      <RequireRole roles={ADMIN_ROLES}>
        <AdminImagesContent />
      </RequireRole>
    </RequireAuth>
  );
}
