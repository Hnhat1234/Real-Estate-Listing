"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { apiRequest, apiUpload } from "@/lib/api";
import {
  alertErrorClass,
  buttonDangerSmall,
  buttonPrimarySmall,
} from "@/lib/ui";
import type { ListingImage } from "@/lib/types";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png"];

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
      const upload = await apiUpload<{ imageId: string }>(
        `/listings/${listingId}/images/upload`,
        file,
        file.type,
      );
      const image = await apiRequest<ListingImage>(
        `/listings/${listingId}/images/${upload.imageId}/complete`,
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
    <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-ink">Images</h2>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className={buttonPrimarySmall}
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
        <p role="alert" className={alertErrorClass}>
          {error}
        </p>
      )}

      {images.length === 0 ? (
        <div className="flex flex-col gap-1 rounded-md border border-dashed border-line-strong p-6 text-sm">
          <p className="font-medium text-ink">No images yet</p>
          <p className="text-ink-soft">
            Upload JPEG or PNG photos up to 5 MB to publish this listing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((image) => (
            <div
              key={image.id}
              className="flex flex-col overflow-hidden rounded-md border border-line bg-surface"
            >
              <div className="flex aspect-[4/3] items-center justify-center border-b border-line bg-wash text-xs text-ink-soft">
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
              <div className="flex flex-col gap-1.5 p-2.5 text-xs">
                <span className="w-fit rounded-xs bg-wash px-1.5 py-0.5 font-medium capitalize text-ink-soft">
                  {image.status}
                </span>
                {image.labels.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {image.labels.map((label) => (
                      <span
                        key={label.name}
                        className="rounded-xs border border-line px-1.5 py-0.5 text-[11px] text-ink-soft"
                      >
                        {label.name}
                      </span>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busyId === image.id}
                  onClick={() => handleDelete(image.id)}
                  className={`${buttonDangerSmall} mt-1 self-start`}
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
