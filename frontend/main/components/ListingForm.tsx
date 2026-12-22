"use client";

import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import type { ListingDetail, ListingInput } from "@/lib/types";

const PROPERTY_TYPES = ["apartment", "house", "land", "office"];
const labelClass = "text-sm font-medium";
const inputClass =
  "rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";

interface ListingFormProps {
  initial?: ListingDetail;
  submitLabel: string;
  pendingLabel: string;
  onSubmit: (data: ListingInput) => Promise<void>;
}

export function ListingForm({ initial, submitLabel, pendingLabel, onSubmit }: ListingFormProps) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [propertyType, setPropertyType] = useState(initial?.propertyType ?? "apartment");
  const [priceAmount, setPriceAmount] = useState(
    initial ? String(initial.priceAmount) : "",
  );
  const [currency, setCurrency] = useState(initial?.currency ?? "USD");
  const [bedrooms, setBedrooms] = useState(
    initial?.bedrooms != null ? String(initial.bedrooms) : "",
  );
  const [bathrooms, setBathrooms] = useState(
    initial?.bathrooms != null ? String(initial.bathrooms) : "",
  );
  const [areaSqm, setAreaSqm] = useState(
    initial?.areaSqm != null ? String(initial.areaSqm) : "",
  );
  const [line1, setLine1] = useState(initial?.address.line1 ?? "");
  const [city, setCity] = useState(initial?.address.city ?? "");
  const [addressState, setAddressState] = useState(initial?.address.state ?? "");
  const [postalCode, setPostalCode] = useState(initial?.address.postalCode ?? "");
  const [country, setCountry] = useState(initial?.address.country ?? "VN");
  const [lat, setLat] = useState(initial ? String(initial.location.lat) : "");
  const [lng, setLng] = useState(initial ? String(initial.location.lng) : "");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const address: ListingInput["address"] = {
      city: city.trim(),
      country: country.trim().toUpperCase(),
    };
    if (line1.trim()) address.line1 = line1.trim();
    if (addressState.trim()) address.state = addressState.trim();
    if (postalCode.trim()) address.postalCode = postalCode.trim();

    const data: ListingInput = {
      title: title.trim(),
      description: description.trim(),
      propertyType,
      priceAmount: Number(priceAmount),
      currency: currency.trim().toUpperCase(),
      address,
      lat: Number(lat),
      lng: Number(lng),
    };
    if (bedrooms) data.bedrooms = Number(bedrooms);
    if (bathrooms) data.bathrooms = Number(bathrooms);
    if (areaSqm) data.areaSqm = Number(areaSqm);

    setSubmitting(true);
    try {
      await onSubmit(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="title" className={labelClass}>
          Title
        </label>
        <input
          id="title"
          required
          minLength={5}
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className={inputClass}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="description" className={labelClass}>
          Description
        </label>
        <textarea
          id="description"
          rows={3}
          maxLength={5000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className={inputClass}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="propertyType" className={labelClass}>
            Property type
          </label>
          <select
            id="propertyType"
            value={propertyType}
            onChange={(event) => setPropertyType(event.target.value)}
            className={inputClass}
          >
            {PROPERTY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="priceAmount" className={labelClass}>
            Price
          </label>
          <input
            id="priceAmount"
            type="number"
            min="0.01"
            step="any"
            required
            value={priceAmount}
            onChange={(event) => setPriceAmount(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="currency" className={labelClass}>
            Currency
          </label>
          <input
            id="currency"
            required
            maxLength={3}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="bedrooms" className={labelClass}>
            Bedrooms
          </label>
          <input
            id="bedrooms"
            type="number"
            min="0"
            max="50"
            step="1"
            value={bedrooms}
            onChange={(event) => setBedrooms(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="bathrooms" className={labelClass}>
            Bathrooms
          </label>
          <input
            id="bathrooms"
            type="number"
            min="0"
            max="20"
            step="any"
            value={bathrooms}
            onChange={(event) => setBathrooms(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="areaSqm" className={labelClass}>
            Area (m²)
          </label>
          <input
            id="areaSqm"
            type="number"
            min="0.01"
            step="any"
            value={areaSqm}
            onChange={(event) => setAreaSqm(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="line1" className={labelClass}>
          Address line
        </label>
        <input
          id="line1"
          value={line1}
          onChange={(event) => setLine1(event.target.value)}
          className={inputClass}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="city" className={labelClass}>
            City
          </label>
          <input
            id="city"
            required
            value={city}
            onChange={(event) => setCity(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="addressState" className={labelClass}>
            State / region
          </label>
          <input
            id="addressState"
            value={addressState}
            onChange={(event) => setAddressState(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="postalCode" className={labelClass}>
            Postal code
          </label>
          <input
            id="postalCode"
            value={postalCode}
            onChange={(event) => setPostalCode(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="country" className={labelClass}>
            Country code
          </label>
          <input
            id="country"
            required
            maxLength={2}
            value={country}
            onChange={(event) => setCountry(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="lat" className={labelClass}>
            Latitude
          </label>
          <input
            id="lat"
            type="number"
            step="any"
            min="-90"
            max="90"
            required
            value={lat}
            onChange={(event) => setLat(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="lng" className={labelClass}>
            Longitude
          </label>
          <input
            id="lng"
            type="number"
            step="any"
            min="-180"
            max="180"
            required
            value={lng}
            onChange={(event) => setLng(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
      >
        {submitting ? pendingLabel : submitLabel}
      </button>
    </form>
  );
}
