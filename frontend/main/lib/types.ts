export type UserRole = "user" | "agent" | "admin";

export interface User {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerified: boolean;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details: unknown;
    requestId: string;
  };
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface LabelGroups {
  Property: string[];
  Room: string[];
}

export interface ListingSummary {
  id: string;
  title: string;
  propertyType: string;
  listingType: string;
  status: string;
  priceAmount: number;
  currency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  areaSqm: number | null;
  address: { city: string; state: string | null; country: string };
  location: { lat: number; lng: number };
  coverImageUrl: string | null;
  labels: LabelGroups;
  publishedAt: string | null;
  distanceMeters?: number;
}

export interface ListingImage {
  id: string;
  url: string | null;
  status: string;
  width: number | null;
  height: number | null;
  labels: { name: string; confidence: number }[];
  moderationReason?: string | null;
}

export interface ListingDetail {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  propertyType: string;
  listingType: string;
  status: "draft" | "published" | "archived";
  priceAmount: number;
  currency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  areaSqm: number | null;
  address: {
    line1: string | null;
    city: string;
    state: string | null;
    postalCode: string | null;
    country: string;
  };
  location: { lat: number; lng: number };
  labels: LabelGroups;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  images: ListingImage[];
  agent?: { id: string; displayName: string | null; email: string } | null;
}

export interface ListingInput {
  title: string;
  description?: string;
  propertyType: string;
  listingType: string;
  priceAmount: number;
  currency: string;
  bedrooms?: number;
  bathrooms?: number;
  areaSqm?: number;
  address: {
    line1?: string;
    city: string;
    state?: string;
    postalCode?: string;
    country: string;
  };
  lat: number;
  lng: number;
}

export interface AdminAccount {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  status: "active" | "disabled";
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminListing {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  propertyType: string;
  listingType: string;
  status: "draft" | "published" | "archived";
  priceAmount: number;
  currency: string;
  areaSqm: number | null;
  city: string;
  country: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}
