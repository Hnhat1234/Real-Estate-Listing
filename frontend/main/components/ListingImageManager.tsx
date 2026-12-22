"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { apiRequest } from "@/lib/api";
import type { ListingImage } from "@/lib/types";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png"];

interface ImageUploadTicket {
  imageId: string;
  uploadUrl: string;
  method: string;
  headers: Record<string, string>;
  expiresAt: string;
}

function putFile(ticket: ImageUploadTicket, file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(ticket.method || "PUT", ticket.uploadUrl);
    for (const [name, value] of Object.entries(ticket.headers ?? {})) {
      request.setRequestHeader(name, value);
    }
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else {
        reject(new Error("Uploading the image to storage failed."));
      }
    };
    request.onerror = () => reject(new Error("Uploading the image to storage failed."));
    request.send(file);
  });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Image upload failed.";
}

export function ListingImageManager({
  listingId,
  initialImages,
}: {
  listingId: string;
  initialImages: ListingImage[];
}) {
  const [images, setImages] = useState<ListingImage[]>(initialImages);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Only JPEG and PNG images are supported.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Images must be 5 MiB or smaller.");
      return;
    }

    setUploading(true);
    try {
      const ticket = await apiRequest<ImageUploadTicket>(`/listings/${listingId}/images`, {
        method: "POST",
        body: { contentType: file.type, sizeBytes: file.size },
      });
      await putFile(ticket, file);
      const image = await apiRequest<ListingImage>(
        `/listings/${listingId}/images/${ticket.imageId}/complete`,
        { method: "POST" },
      );
      setImages((current) =>
        current.some((item) => item.id === image.id)
          ? current.map((item) => (item.id === image.id ? image : item))
          : [...current, image],
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(imageId: string) {
    if (!window.confirm("Delete this image?")) return;
    setBusyId(imageId);
    setError(null);
    try {
      await apiRequest(`/listings/${listingId}/images/${imageId}`, { method: "DELETE" });
      setImages((current) => current.filter((item) => item.id !== imageId));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-medium">Images</h2>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          {uploading ? "Uploading..." : "Upload image"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {images.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No images uploaded.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((image) => (
            <div
              key={image.id}
              className="flex flex-col overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800"
            >
              <div className="flex aspect-[4/3] items-center justify-center bg-zinc-100 text-xs text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                {image.url ? (
                  <img
                    src={image.url}
                    alt="Listing photo"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  "No image"
                )}
              </div>
              <div className="flex flex-col gap-1 p-2 text-xs">
                <span className="capitalize">{image.status}</span>
                {image.labels.length > 0 && (
                  <span className="truncate text-zinc-500 dark:text-zinc-400">
                    {image.labels.map((label) => label.name).join(", ")}
                  </span>
                )}
                <button
                  type="button"
                  disabled={busyId === image.id}
                  onClick={() => handleDelete(image.id)}
                  className="mt-1 self-start text-red-600 hover:underline disabled:opacity-60 dark:text-red-400"
                >
                  {busyId === image.id ? "Deleting..." : "Delete"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
