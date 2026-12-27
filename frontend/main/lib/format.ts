export interface AddressLike {
  line1?: string | null;
  city: string;
  state?: string | null;
  country: string;
}

export function formatAddress(address: AddressLike): string {
  return [address.line1, address.city, address.state, address.country]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(", ");
}

export function formatPrice(amount: number, currency: string): string {
  return `${amount.toLocaleString("en-US")}\u00a0${currency}`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export const LISTING_TYPE_OPTIONS = [
  { value: "for_rent", label: "For rent" },
  { value: "for_sale", label: "For sale" },
  { value: "transfer", label: "Transfer" },
];

export function formatListingType(value: string): string {
  return LISTING_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? value;
}
