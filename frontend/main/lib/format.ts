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
  return `${amount.toLocaleString("en-US")} ${currency}`;
}
