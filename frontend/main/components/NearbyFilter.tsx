"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { apiRequest } from "@/lib/api";
import { buttonGhostSmall, hintClass, inputClass, labelClass } from "@/lib/ui";
import { Icon } from "./icons";

const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const DEFAULT_RADIUS_KM = 100;
const RADIUS_OPTIONS = [5, 10, 25, 50, 100];

export interface NearbyLocation {
  lat: number;
  lng: number;
  label: string;
  radiusKm: number;
}

interface LocationSuggestion {
  city: string;
  state: string | null;
  country: string;
  lat: number;
  lng: number;
}

interface GoogleGeocodeResult {
  formatted_address?: string;
  geometry: {
    location: {
      lat(): number;
      lng(): number;
    };
  };
}

interface GoogleGeocoder {
  geocode(
    request: { address: string },
    callback: (results: GoogleGeocodeResult[] | null, status: string) => void,
  ): void;
}

interface GoogleMapsGeocoderNamespace {
  Geocoder: new () => GoogleGeocoder;
}

let googleMapsPromise: Promise<GoogleMapsGeocoderNamespace> | null = null;

function getGoogleMaps(): GoogleMapsGeocoderNamespace | null {
  return (
    (window as unknown as { google?: { maps?: GoogleMapsGeocoderNamespace } }).google
      ?.maps ?? null
  );
}

function loadGoogleMaps(): Promise<GoogleMapsGeocoderNamespace> {
  const existing = getGoogleMaps();
  if (existing) return Promise.resolve(existing);
  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise<GoogleMapsGeocoderNamespace>((resolve, reject) => {
    const callbackName = "__googleMapsGeocodeInit";
    const target = window as unknown as Record<string, unknown>;
    target[callbackName] = () => {
      const maps = getGoogleMaps();
      if (maps) resolve(maps);
      else reject(new Error("Google Maps did not initialize."));
    };

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      GOOGLE_MAPS_API_KEY,
    )}&callback=${callbackName}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => reject(new Error("Failed to load Google Maps."));
    document.head.appendChild(script);
  }).catch((err) => {
    googleMapsPromise = null;
    throw err;
  });

  return googleMapsPromise;
}

function geocodeWithGoogle(query: string): Promise<NearbyLocation | null> {
  if (!GOOGLE_MAPS_API_KEY) return Promise.resolve(null);
  return loadGoogleMaps()
    .then(
      (maps) =>
        new Promise<NearbyLocation | null>((resolve) => {
          new maps.Geocoder().geocode({ address: query }, (results, status) => {
            const first = status === "OK" ? results?.[0] : undefined;
            if (!first) {
              resolve(null);
              return;
            }
            resolve({
              lat: first.geometry.location.lat(),
              lng: first.geometry.location.lng(),
              label: first.formatted_address ?? query,
              radiusKm: DEFAULT_RADIUS_KM,
            });
          });
        }),
    )
    .catch(() => null);
}

function formatSuggestion(suggestion: LocationSuggestion): string {
  return [suggestion.city, suggestion.state, suggestion.country]
    .filter(Boolean)
    .join(", ");
}

function geolocationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === 1) {
    return "Location permission was denied. Allow it in your browser, or search for a place instead.";
  }
  if (error.code === 2) return "Your current location is unavailable.";
  if (error.code === 3) {
    return "Finding your location took too long. Try again or search for a place.";
  }
  return "Unable to determine your current location.";
}

export function NearbyFilter({
  value,
  onChange,
}: {
  value: NearbyLocation | null;
  onChange: (value: NearbyLocation | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      setLoadingSuggestions(true);
      apiRequest<{ data: LocationSuggestion[] }>(
        `/locations/suggest?q=${encodeURIComponent(trimmed)}&limit=5`,
        { auth: false },
      )
        .then((response) => {
          if (cancelled) return;
          setSuggestions(response.data);
          setActiveIndex(-1);
          setListOpen(response.data.length > 0);
        })
        .catch(() => {
          if (cancelled) return;
          setSuggestions([]);
          setListOpen(false);
        })
        .finally(() => {
          if (!cancelled) setLoadingSuggestions(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  function chooseLocation(location: NearbyLocation) {
    onChange(location);
    setQuery("");
    setSuggestions([]);
    setListOpen(false);
    setActiveIndex(-1);
    setError(null);
  }

  function handleSelectSuggestion(suggestion: LocationSuggestion) {
    chooseLocation({
      lat: suggestion.lat,
      lng: suggestion.lng,
      label: formatSuggestion(suggestion),
      radiusKm: value?.radiusKm ?? DEFAULT_RADIUS_KM,
    });
  }

  function handleQueryChange(next: string) {
    setQuery(next);
    setError(null);
    setActiveIndex(-1);
    setListOpen(false);
    if (!next.trim()) {
      setSuggestions([]);
      setLoadingSuggestions(false);
    } else {
      setLoadingSuggestions(true);
    }
  }

  function useCurrentLocation() {
    if (!("geolocation" in navigator)) {
      setError("Location is not supported in this browser. Search for a place instead.");
      return;
    }
    setError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        chooseLocation({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          label: "Current location",
          radiusKm: value?.radiusKm ?? DEFAULT_RADIUS_KM,
        });
      },
      (geoError) => {
        setLocating(false);
        setError(geolocationErrorMessage(geoError));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  async function locateQuery(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!GOOGLE_MAPS_API_KEY) {
      setError("No matching places found. Try a city, state or country.");
      return;
    }
    setError(null);
    setGeocoding(true);
    try {
      const result = await geocodeWithGoogle(trimmed);
      if (!result) {
        setError("We couldn't find that location. Try a different city or address.");
        return;
      }
      chooseLocation({
        ...result,
        radiusKm: value?.radiusKm ?? DEFAULT_RADIUS_KM,
      });
    } finally {
      setGeocoding(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      if (suggestions.length === 0) return;
      event.preventDefault();
      setListOpen(true);
      setActiveIndex((current) => (current + 1) % suggestions.length);
      return;
    }
    if (event.key === "ArrowUp") {
      if (suggestions.length === 0) return;
      event.preventDefault();
      setListOpen(true);
      setActiveIndex((current) =>
        current <= 0 ? suggestions.length - 1 : current - 1,
      );
      return;
    }
    if (event.key === "Escape") {
      setListOpen(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (listOpen && activeIndex >= 0 && suggestions[activeIndex]) {
        handleSelectSuggestion(suggestions[activeIndex]);
        return;
      }
      if (suggestions.length > 0) {
        handleSelectSuggestion(suggestions[0]);
        return;
      }
      void locateQuery(query);
    }
  }

  const trimmedQuery = query.trim();
  const showNoSuggestions =
    trimmedQuery !== "" &&
    !loadingSuggestions &&
    !geocoding &&
    suggestions.length === 0;

  return (
    <div
      role="group"
      aria-labelledby="nearby-label"
      className="flex flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span id="nearby-label" className={labelClass}>
          Sort by distance
        </span>
        <button
          type="button"
          onClick={useCurrentLocation}
          disabled={locating}
          className={buttonGhostSmall}
        >
          <Icon name="pin" className="h-4 w-4" />
          {locating ? "Locating..." : "Use current location"}
        </button>
        <div className="relative w-full sm:max-w-md">
          <input
            id="nearby-search"
            type="search"
            maxLength={200}
            role="combobox"
            aria-expanded={listOpen}
            aria-controls="nearby-suggestions"
            aria-autocomplete="list"
            aria-activedescendant={
              listOpen && activeIndex >= 0 ? `nearby-option-${activeIndex}` : undefined
            }
            autoComplete="off"
            placeholder="Or search a city, state or address"
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              if (suggestions.length > 0) setListOpen(true);
            }}
            onBlur={() => setListOpen(false)}
            className={inputClass}
          />
          {listOpen && suggestions.length > 0 && (
            <ul
              id="nearby-suggestions"
              role="listbox"
              aria-label="Location suggestions"
              className="absolute left-0 right-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-line bg-surface py-1 shadow-lg"
            >
              {suggestions.map((suggestion, index) => (
                <li key={`${suggestion.city}-${suggestion.state}-${suggestion.country}-${suggestion.lat}-${suggestion.lng}`}>
                  <button
                    type="button"
                    role="option"
                    id={`nearby-option-${index}`}
                    aria-selected={index === activeIndex}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelectSuggestion(suggestion);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-wash ${
                      index === activeIndex ? "bg-wash" : ""
                    }`}
                  >
                    <Icon name="pin" className="h-4 w-4 flex-shrink-0 text-ink-soft" />
                    <span>{formatSuggestion(suggestion)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {loadingSuggestions && (
        <p className={hintClass} role="status">
          Searching locations...
        </p>
      )}
      {showNoSuggestions && (
        <p className={hintClass}>
          {GOOGLE_MAPS_API_KEY !== "" ? (
            <>
              No suggestions.{" "}
              <button
                type="button"
                onClick={() => void locateQuery(query)}
                className="font-medium text-accent underline-offset-2 hover:underline"
              >
                Locate with Google Maps
              </button>{" "}
              or press Enter.
            </>
          ) : (
            "No matching places found. Try a city, state or country."
          )}
        </p>
      )}
      {geocoding && (
        <p className={hintClass} role="status">
          Looking up this address...
        </p>
      )}

      {value && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-accent-soft px-3 py-1.5 text-sm text-accent-soft-ink">
            <Icon name="pin" className="h-4 w-4 flex-shrink-0" />
            <span className="max-w-[260px] truncate">Near {value.label}</span>
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setError(null);
              }}
              aria-label="Clear nearby location"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full transition-colors hover:bg-surface"
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          </span>
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            Within
            <select
              value={value.radiusKm}
              onChange={(event) =>
                onChange({ ...value, radiusKm: Number(event.target.value) })
              }
              aria-label="Search radius in kilometres"
              className="rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink focus:border-accent"
            >
              {RADIUS_OPTIONS.map((km) => (
                <option key={km} value={km}>
                  {km} km
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
