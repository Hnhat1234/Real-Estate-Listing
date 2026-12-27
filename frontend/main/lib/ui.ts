export const inputClass =
  "glass-field w-full rounded-[13px] px-3.5 py-3 text-sm text-ink placeholder:text-ink-soft";

export const labelClass = "text-sm font-medium text-ink";

export const hintClass = "text-xs text-ink-soft";

const buttonBase =
  "glass-action inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60";

export const buttonPrimary = `${buttonBase} bg-accent px-4 py-2.5 text-accent-contrast hover:bg-accent-hover`;
export const buttonPrimarySmall = `${buttonBase} bg-accent px-3 py-1.5 text-accent-contrast hover:bg-accent-hover`;
export const buttonGhost = `${buttonBase} glass-button px-4 py-2.5 text-ink`;
export const buttonGhostSmall = `${buttonBase} glass-button px-3 py-1.5 text-ink`;
export const buttonDangerSmall = `${buttonBase} border border-line px-3 py-1.5 text-danger hover:border-danger hover:bg-danger-soft`;

const messageBase = "glass-panel glass-message rounded-2xl px-4 py-3 text-sm wrap-anywhere";
export const alertErrorClass = `${messageBase} [--message-tint:var(--danger-soft)] text-danger`;
export const alertSuccessClass = `${messageBase} [--message-tint:var(--accent-soft)] text-accent-soft-ink`;
