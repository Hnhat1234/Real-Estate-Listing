const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Email is required.";
  if (trimmed.length > 254 || !EMAIL_PATTERN.test(trimmed)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validateLoginName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Enter your email address.";
  if (trimmed.length > 254) return "Enter an email address with no more than 254 characters.";
  return null;
}

export function validateNewPassword(value: string): string | null {
  if (!value) return "Password is required.";
  if (value.length < 12) return "Password must be at least 12 characters.";
  if (value.length > 128) return "Password must be at most 128 characters.";
  return null;
}

export function validateDisplayName(value: string): string | null {
  if (!value.trim()) return "Display name is required.";
  return null;
}
