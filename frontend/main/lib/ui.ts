export const inputClass =
  "w-full rounded-md border border-line bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-ink-soft focus:border-accent";

export const labelClass = "text-sm font-medium text-ink";

export const hintClass = "text-xs text-ink-soft";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export const buttonPrimary = `${buttonBase} bg-accent px-4 py-2.5 text-accent-contrast hover:bg-accent-hover`;
export const buttonPrimarySmall = `${buttonBase} bg-accent px-3 py-1.5 text-accent-contrast hover:bg-accent-hover`;
export const buttonGhost = `${buttonBase} border border-line px-4 py-2.5 text-ink hover:border-line-strong hover:bg-wash`;
export const buttonGhostSmall = `${buttonBase} border border-line px-3 py-1.5 text-ink hover:border-line-strong hover:bg-wash`;
export const buttonDangerSmall = `${buttonBase} border border-line px-3 py-1.5 text-danger hover:border-danger hover:bg-danger-soft`;

export const alertErrorClass = "rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger";
export const alertSuccessClass =
  "rounded-lg bg-accent-soft px-4 py-3 text-sm text-accent-soft-ink";
