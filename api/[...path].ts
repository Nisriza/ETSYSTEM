/**
 * Vercel entrypoint for the Express API.
 *
 * Vercel builds the Vite SPA into `dist/` and serves it statically. Every
 * `/api/...` request is routed to this catch-all function, which hands the
 * request to the exact same Express app used by local development. Using one
 * app instance avoids route drift between `npm run dev` and production.
 */
import serverless from 'serverless-http';
import app from '../server.ts';

export default serverless(app);
