/**
 * Slows down people who guess passwords: after too many wrong ones, they must
 * wait. Kept in memory, so each Vercel instance counts for itself. This stops
 * simple guessing, but it does not replace a strong password.
 */
const WAIT_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;
const wrong = new Map<string, { count: number; until: number }>();

/** Vercel sets x-forwarded-for itself, so a visitor cannot fake it there. */
export function visitorAddress(req: any): string {
  const hosted = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const forwarded = hosted ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return forwarded || req.socket?.remoteAddress || 'unknown';
}

export function isBlocked(key: string, limit: number): boolean {
  const entry = wrong.get(key);
  if (entry && entry.until < Date.now()) wrong.delete(key);
  return (wrong.get(key)?.count ?? 0) >= limit;
}

export function countWrong(...keys: string[]): void {
  if (wrong.size > MAX_KEYS) wrong.clear();
  for (const key of keys) wrong.set(key, { count: (wrong.get(key)?.count ?? 0) + 1, until: Date.now() + WAIT_MS });
}

export const clearWrong = (key: string) => { wrong.delete(key); };

export const TOO_MANY = {
  error: 'Too many wrong passwords. Please wait 15 minutes, then try again.',
  error_bm: 'Terlalu banyak kata laluan salah. Sila tunggu 15 minit, kemudian cuba lagi.',
};
