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
  return err instanceof Error ? err.message : "We couldn’t update the photos. Please try again.";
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
      setError("Choose a JPEG or PNG photo.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Choose a photo no larger than 5 MB.");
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
    if (!window.confirm("Delete this photo?")) return;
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
    <section className="glass-panel flex flex-col gap-4 rounded-[22px] p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-ink">Photos</h2>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className={buttonPrimarySmall}
        >
          {uploading ? "Uploading..." : "Add photo"}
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
        <div className="glass-panel flex flex-col gap-1 rounded-[22px] p-5 text-sm sm:p-8">
          <p className="font-medium text-ink">No photos yet</p>
          <p className="text-ink-soft">
            Add a JPEG or PNG photo up to 5 MB. At least one photo must pass review before you can publish.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((image) => (
            <div
              key={image.id}
              className="glass-panel flex min-w-0 flex-col overflow-hidden rounded-[22px]"
            >
              <div className="relative m-1.5 mb-0 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[17px] bg-wash text-xs text-ink-soft">
                {image.url ? (
                  <img
                    src={image.url}
                    alt="Listing photo"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  "Photo unavailable"
                )}
                <span className="glass-chip absolute left-2 top-2 rounded-full px-2.5 py-1 font-medium capitalize text-ink">
                  {image.status}
                </span>
              </div>
              <div className="flex flex-col gap-1.5 p-3 text-xs">
                {image.labels.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {image.labels.map((label) => (
                      <span
                        key={label.name}
                        className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-soft"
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
