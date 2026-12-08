/**
 * Vercel entrypoint for the Express API.
 *
 * Vercel builds the Vite SPA into `dist/` and serves it statically. Every
 * `/api/...` request is handled by this function, which delegates to the exact
 * same Express app used by local development so routes cannot drift between
 * `npm run dev` and production.
 *
 * Two Vercel quirks are handled here:
 *
 * 1. Vercel only transpiles TypeScript files inside `/api`, so importing
 *    `../server.ts` at runtime fails with ERR_MODULE_NOT_FOUND. The build
 *    command in `vercel.json` pre-bundles `server.ts` to `server.bundle.cjs`
 *    and this wrapper loads that compiled bundle instead.
 *
 * 2. Vercel invokes a Node.js function with `(req, res)`, not with the AWS
 *    Lambda `(event, context)` signature that `serverless-http` expects. We
 *    therefore export a small Node handler that forwards to the Express app.
 *
 * Nested API paths (for example `/api/auth/config`) cannot be matched by a
 * `[...path]` function filename, so `vercel.json` rewrites `/api/:path*` to
 * this function and passes the original sub-path in `__path`. The handler
 * restores the real URL before Express sees it.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverModule = require(process.cwd() + '/server.bundle.cjs');
const app = serverModule.app ?? serverModule.default ?? serverModule;

export default function handler(req: any, res: any) {
  // Restore the original path captured by the vercel.json rewrite.
  try {
    const rawUrl = String(req.url || '/');
    const queryIndex = rawUrl.indexOf('?');
    const pathname = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex);
    const search = queryIndex === -1 ? '' : rawUrl.slice(queryIndex + 1);

    const params = new URLSearchParams(search);
    const subPath = params.get('__path');
    if (subPath !== null) {
      params.delete('__path');
      const suffix = params.toString();
      req.url = '/api/' + subPath.replace(/^\/+/, '') + (suffix ? '?' + suffix : '');
    } else if (pathname === '/api' || pathname === '/api/') {
      // No rewrite (for example a direct function invocation in tests).
      req.url = '/api/' + (search ? '?' + search : '');
    }

    // Vercel pre-parses the query string, so remove the internal marker from
    // the cached object as well as from the URL Express will re-parse.
    if (req.query && typeof req.query === 'object') {
      delete req.query.__path;
    }
  } catch {
    // If parsing fails, let Express handle the URL unchanged.
  }

  return app(req, res);
}
