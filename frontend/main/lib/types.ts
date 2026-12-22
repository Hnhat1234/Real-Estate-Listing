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

export interface ListingSummary {
  id: string;
  title: string;
  propertyType: string;
  status: string;
  priceAmount: number;
  currency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  areaSqm: number | null;
  address: { city: string; state: string | null; country: string };
  location: { lat: number; lng: number };
  coverImageUrl: string | null;
  labels: string[];
  publishedAt: string | null;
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

export interface AdminImage {
  id: string;
  listingId: string;
  status: "pending" | "ready" | "rejected";
  contentType: string;
  sizeBytes: number | null;
  moderationDecision: string | null;
  moderationReason: string | null;
  processingVersion: string;
  moderatedAt: string | null;
  processedAt: string | null;
  reprocessRequestedAt: string | null;
}
