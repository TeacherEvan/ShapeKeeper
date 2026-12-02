// Utilities used by room mutations/queries

export const DEFAULT_COLORS = [
  '#FF5C5C', // Coral Red
  '#3B82F6', // Royal Blue
  '#10B981', // Emerald Green
  '#F59E0B', // Amber Gold
  '#A855F7', // Violet
  '#EC4899', // Magenta Pink
];

export const MAX_PLAYER_NAME_LENGTH = 24;

/**
 * Trims and caps a client-supplied player name before it is persisted or
 * broadcast. Non-strings and blank names fall back to the caller's default.
 */
export function sanitizePlayerName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
  return trimmed || fallback;
}

/** Accepts only a strict 6-digit hex CSS color (e.g. '#FF5C5C'). */
export function isValidPlayerColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);
}

export async function getHostTokenHash(token: string): Promise<string> {
  const msgUint8 = new TextEncoder().encode(token);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}
