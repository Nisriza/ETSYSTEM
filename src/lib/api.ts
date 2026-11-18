/**
 * Single place that knows where the Express API lives.
 *
 * The app is deployed to Vercel only. Vercel serves the built SPA from `dist/`
 * and the Express API from `api/[...path].ts` on the *same origin*, so every
 * `/api/...` call is already correctly routed. There is no API base URL, no
 * CORS and no separate host to configure.
 *
 * `apiUrl()` is kept because a few callers need a concrete URL (for example a
 * calendar feed URL passed to a third-party component). It simply returns the
 * path unchanged.
 */

/** Always empty: the SPA and API share one Vercel domain. */
export const API_BASE_URL = '';

/** Resolves an app path (usually `/api/...`) against the current origin. */
export function apiUrl(path: string): string {
  return path;
}

/** `fetch` wrapper kept for call-site consistency. */
export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, init);
}
