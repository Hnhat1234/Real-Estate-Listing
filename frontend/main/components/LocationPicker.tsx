"use client";

import { useEffect, useRef, useState } from "react";
import { LoadingStatus } from "@/components/LoadingStatus";
import { alertErrorClass } from "@/lib/ui";

const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const DEFAULT_CENTER = { lat: 10.8231, lng: 106.6297 };

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface GoogleLatLng {
  lat(): number;
  lng(): number;
}

interface GoogleMapMouseEvent {
  latLng: GoogleLatLng | null;
}

interface GoogleMapInstance {
  setCenter(center: LatLngLiteral): void;
}

interface GoogleMarkerInstance {
  setPosition(position: LatLngLiteral): void;
}

interface GoogleMapsNamespace {
  Map: new (
    element: HTMLElement,
    options: {
      center: LatLngLiteral;
      zoom: number;
      streetViewControl?: boolean;
      mapTypeControl?: boolean;
      fullscreenControl?: boolean;
    },
  ) => GoogleMapInstance;
  Marker: new (options: {
    position: LatLngLiteral;
    map: GoogleMapInstance;
    title?: string;
  }) => GoogleMarkerInstance;
  event: {
    addListener(
      instance: unknown,
      eventName: string,
      handler: (event: GoogleMapMouseEvent) => void,
    ): void;
  };
}

declare global {
  interface Window {
    google?: { maps: GoogleMapsNamespace };
  }
}

let googleMapsPromise: Promise<GoogleMapsNamespace> | null = null;

function loadGoogleMaps(apiKey: string): Promise<GoogleMapsNamespace> {
  if (window.google?.maps) return Promise.resolve(window.google.maps);
  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise<GoogleMapsNamespace>((resolve, reject) => {
    const callbackName = "__googleMapsPickerInit";
    const target = window as unknown as Record<string, unknown>;
    target[callbackName] = () => {
      if (window.google?.maps) {
        resolve(window.google.maps);
      } else {
        reject(new Error("Google Maps did not initialize."));
      }
    };

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&callback=${callbackName}`;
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

function parseCoord(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidLat(value: number): boolean {
  return value >= -90 && value <= 90;
}

function isValidLng(value: number): boolean {
  return value >= -180 && value <= 180;
}

interface LocationPickerProps {
  lat: string;
  lng: string;
  onChange: (lat: string, lng: string) => void;
}

export function LocationPicker({ lat, lng, onChange }: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const markerRef = useRef<GoogleMarkerInstance | null>(null);
  const onChangeRef = useRef(onChange);
  const initialCoordsRef = useRef({ lat, lng });
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    GOOGLE_MAPS_API_KEY ? "loading" : "error",
  );

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;

    if (!GOOGLE_MAPS_API_KEY) return;

    loadGoogleMaps(GOOGLE_MAPS_API_KEY)
      .then((maps) => {
        if (cancelled) return;

        const initialLat = parseCoord(initialCoordsRef.current.lat);
        const initialLng = parseCoord(initialCoordsRef.current.lng);
        const hasCoords =
          initialLat != null &&
          initialLng != null &&
          isValidLat(initialLat) &&
          isValidLng(initialLng);
        const center = hasCoords
          ? { lat: initialLat as number, lng: initialLng as number }
          : DEFAULT_CENTER;

        const map = new maps.Map(container, {
          center,
          zoom: hasCoords ? 15 : 12,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
        });

        let marker: GoogleMarkerInstance | null = hasCoords
          ? new maps.Marker({ position: center, map, title: "Listing location" })
          : null;
        markerRef.current = marker;
        mapRef.current = map;

        maps.event.addListener(map, "click", (event) => {
          const latLng = event.latLng;
          if (!latLng) return;
          const nextLat = latLng.lat();
          const nextLng = latLng.lng();
          const position = { lat: nextLat, lng: nextLng };

          if (marker) {
            marker.setPosition(position);
          } else {
            marker = new maps.Marker({ position, map, title: "Listing location" });
            markerRef.current = marker;
          }

          onChangeRef.current(nextLat.toFixed(6), nextLng.toFixed(6));
        });

        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (status !== "ready") return;
    const maps = window.google?.maps;
    const map = mapRef.current;
    if (!maps || !map) return;

    const nextLat = parseCoord(lat);
    const nextLng = parseCoord(lng);
    if (
      nextLat == null ||
      nextLng == null ||
      !isValidLat(nextLat) ||
      !isValidLng(nextLng)
    ) {
      return;
    }

    const position = { lat: nextLat, lng: nextLng };
    if (markerRef.current) {
      markerRef.current.setPosition(position);
    } else {
      markerRef.current = new maps.Marker({
        position,
        map,
        title: "Listing location",
      });
    }
    map.setCenter(position);
  }, [lat, lng, status]);

  return (
    <div className="flex flex-col gap-2">
      <div className="glass-panel rounded-[22px] p-1.5">
        <div ref={containerRef} className="h-80 w-full overflow-hidden rounded-[17px] bg-wash" />
      </div>
      {status === "loading" && (
        <LoadingStatus message="Loading map..." />
      )}
      {status === "error" && (
        <p className={alertErrorClass} role="alert">
          The map couldn’t load. Enter the latitude and longitude below.
        </p>
      )}
      {status === "ready" && (
        <p className="text-xs text-ink-soft">
          Select the property’s location on the map.
        </p>
      )}
    </div>
  );
}
