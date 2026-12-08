# ETS Rider Predict System

A web-based ridership prediction and travel planning system for Malaysia's **Electric Train Service (ETS)**.

Riders can check how busy a route is likely to be, plan around public holidays, and save trips. Operators can file monthly reports, and administrators manage users, stations, routes, holidays, the ML model and the dataset. The UI is available in **English** (`/`) and **Bahasa Malaysia** (`/bm`).

---

## Features

| Area | What it does |
|---|---|
| Public landing page | Signed-out visitors get a bilingual ETS information page before any login: journey planner, corridor line map, service classes, on-board facilities, how the forecast works, popular journeys and an FAQ. Sign In/Register reveal a hover/focus preview card and then the login screen; guests can start a session in one click |
| Ridership prediction | Forecasts passenger counts for an origin → destination pair using a Python/scikit-learn model with a statistical fallback. Returns a demand level (Low → Very High) with an interactive explainer (crowd meter, per-level travel advice, "how is this predicted?") |
| ETS network | Bilingual landing page with an interactive bubble map of all 44 ETS stops, the five ETS-only Perak stations (Batu Gajah, Kampar, Tapah Road, Sungkai, Slim River), direct connections and an "ETS vs other KTMB services" comparison |
| Nearby attractions | Click any station in the search sidebar to list tourist attractions near it, sorted by proximity (curated `Destinations` + cached Gemini suggestions) |
| Travel recommendations | Registered-user card on the passenger front page: restaurants, tourism, scenic views and night markets within 10 km of a station, nearest first; guests see a locked card and must log in |
| Trip planning | Route availability check, holiday-aware recommendations (**upcoming holidays only**), "consider travelling on …" alternatives, KTMB booking link |
| Malaysian public holidays | National holidays synced from [Nager.Date](https://date.nager.at), admin-managed state holidays, Google Calendar write-back per user, and a public iCalendar feed as fallback |
| Saved trips & feedback | Passenger saved trips and crowd-level feedback |
| Operator reports | Monthly report generation and CSV export |
| Admin console | User management, operator approval, stations/routes CRUD, holidays CRUD + sync, dataset upload/validation, model retrain/reset/download |
| AI assistant | Optional floating assistant powered by Google Gemini (disabled when `GEMINI_API_KEY` is empty) |
| PWA | Installable app: manifest, generated service worker, offline app shell, install/open control with platform-aware instructions |
| Auth | Username/password, guest access, and **Google sign-in via Supabase**; language-aware tutorial on first login |

**Visual identity.** The palette — deep blue `#3162a6`, rail blue `#0387b5`, gold `#f1be1f` — is sampled from the KTMB logo and applied globally in `src/index.css`, including a remap of Tailwind's `indigo-*` scale so every existing screen follows it. Landing-page photographs are CC BY-SA files from Wikimedia Commons, credited in the page footer and in `public/images/ets/CREDITS.md`.

---

## Tech stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS 4, Recharts, lucide-react
- **Backend:** Express 4 (`server.ts`), running on Node with `tsx`
- **Database:** Supabase (PostgreSQL) through a thin SQL adapter (`src/db/sqlite.ts`, `exec_sql` RPC)
- **ML:** Python 3 + scikit-learn (`ml/train.py`, `ml/predict.py`)
- **PWA:** `vite-plugin-pwa` (Workbox)
- **Auth provider:** Supabase Auth (Google OAuth) bridged into the app's own sessions

---

## Requirements

- Node.js 20+ (developed on Node 24)
- Python 3.10+ on `PATH` (`python`), with `scikit-learn`, `pandas`, `joblib` for live predictions
- A Supabase project

---

## Quick start

```bash
npm install
cp .env.example .env.local     # Windows: copy .env.example .env.local
# fill in the Supabase values in .env.local
```

Run **one** file in the Supabase **SQL Editor**: `supabase_schema.sql`. It creates the
`exec_sql` RPC, all 8 tables, indexes, the station/route/holiday seed data, and the
three seed accounts below. The old `supabase_migration_phase1..6.sql` files are no
longer needed and can be ignored.

| Role | Username | Password |
|---|---|---|
| Admin | `ets_admin` | `Admin@12345!` |
| Operator | `ets_operator` | `Operator@12345!` |
| Passenger | `ets_passenger` | `Passenger@12345!` |

> Change these passwords after the first sign-in. Forgot-password only asks for the
> username plus the new password.

Then:

```bash
npm run dev      # Express + Vite middleware on http://localhost:3000
```

Open <http://localhost:3000>. The API and the SPA share port 3000 in development, so no CORS setup is needed locally.

---

## Environment variables

All values live in `.env.local` for local development (git-ignored). `.env.local` overrides `.env`; on Vercel the same names are set in **Settings → Environment Variables**.

### Server (Express API function + Python predictor function)

| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | ✅ | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Server-only key used by the SQL adapter. **Never** expose it to the browser |
| `SUPABASE_ANON_KEY` | optional | Used to verify Supabase access tokens in the Google auth bridge (service role also works) |
| `GOOGLE_CLIENT_ID` | optional | Same OAuth client as Supabase Auth; enables Google Calendar write-back |
| `GOOGLE_CLIENT_SECRET` | optional | Server-only OAuth secret for Google Calendar write-back |
| `APP_URL` | optional | Public app URL used in calendar event sources; defaults to `https://etsystem-zeta.vercel.app` |
| `GEMINI_API_KEY` | optional | Enables the AI assistant and nearby-attraction categories (`gemini-3.5-flash-lite`) |
| `SESSION_SECRET` | optional | Signs session tokens; use a stable value so sessions survive deploys. Falls back to `SUPABASE_SERVICE_ROLE_KEY` |
| `PORT` | local only | Local dev port; defaults to `3000` |

No `CORS_ORIGINS` is needed: the SPA and API share one Vercel origin.

### Client (baked into the bundle at build time)

| Variable | Required | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | for Google login | Public Supabase URL |
| `VITE_SUPABASE_ANON_KEY` | for Google login | Public anon key (safe to ship) |

There is no `VITE_API_BASE_URL`: all `/api/...` calls are same-origin on Vercel.

> ⚠️ Anything prefixed `VITE_` is public. Never put the service-role key in a `VITE_` variable.

---

## Google sign-in

The app keeps its own bearer-token sessions, so Supabase is used **as the identity provider only**:

1. The browser calls `supabase.auth.signInWithOAuth({ provider: 'google' })`.
2. Supabase redirects to Google, then back to the app (`detectSessionInUrl` restores the session).
3. The app posts the Supabase access token to `POST /api/auth/supabase`.
4. The server verifies it against Supabase's `/auth/v1/user`, finds or creates the matching `Users` row, and returns the app's normal `{ token, user }` payload.

Nothing else in the app changed: every protected route still uses the existing `Authorization: Bearer <user_token>` header.

### Google Cloud Console

1. Create (or pick) a project.
2. **APIs & Services → OAuth consent screen**: External, add your email as a test user, scopes `email` and `profile` only.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. **Authorised redirect URI** — this is Supabase's callback, not your app:
   ```text
   https://<your-project-ref>.supabase.co/auth/v1/callback
   ```
5. **Authorised JavaScript origins**:
   ```text
   http://localhost:3000
   https://etsystem-zeta.vercel.app
   ```
6. Copy the **Client ID** and **Client Secret**.

### Supabase

1. **Authentication → Providers → Google**: enable it and paste the Client ID / Secret.
2. **Authentication → URL Configuration**:
   - Site URL: `https://etsystem-zeta.vercel.app`
   - Redirect URLs: `http://localhost:3000`, `http://localhost:3000/bm`, `https://etsystem-zeta.vercel.app`, `https://etsystem-zeta.vercel.app/bm`
3. `supabase_schema.sql` already contains every column the Google bridge needs (`email`, `supabase_uid`, `auth_provider`, `avatar_url`) and the tutorial columns (`login_count`, `tutorial_completed`). Also run `supabase_migration_attractions.sql` once — it only adds cache columns to the existing `Destinations` table.
4. Copy **Project URL** and the **anon** key into `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` and `SUPABASE_ANON_KEY` on Vercel; copy the **service_role** key into `SUPABASE_SERVICE_ROLE_KEY` only (never into a `VITE_` variable).

The button is rendered on **both** login screens (`/` and `/bm`). If the `VITE_` values were not present when Vercel built the SPA, the browser asks `GET /api/auth/config` for the public URL/anon key, so Google sign-in still works instead of disappearing from one build. Only the anon key is ever returned — never the service-role key.

**When users report Google sign-in failures:** the login screen now translates raw Google/Supabase errors into a friendly, localised explanation with a fix hint (`src/lib/googleErrors.ts`). The raw error is always in the browser console. The four real-world causes, in order of likelihood:

1. **OAuth consent screen is in "Testing" mode** — only listed test users can sign in; everyone else gets *access_denied*. Fix: Google Cloud Console → OAuth consent screen → **Publish app**.
2. **Missing redirect URIs** — `https://<project>.supabase.co/auth/v1/callback` must be in the Google OAuth client's *Authorized redirect URIs*, and every app URL (`/`, `/bm`, production domain) must be in Supabase → Authentication → URL Configuration.
3. **Client ID/Secret pasted wrong in Supabase** — Google returns *invalid_client*. Re-paste from Google Cloud Console.
4. **Google provider disabled in Supabase** — re-enable under Authentication → Providers.

**Accounts are created automatically.** New Google users never need to register first: `POST /api/auth/supabase` verifies the identity with Supabase, then creates a `Users` row (role `passenger`) or reuses the existing account by `supabase_uid` / email, and returns the normal app session. The redirect back is handled deterministically — `detectSessionInUrl` is off and `bridgeSupabaseSession()` redeems the one-time `?code=` exactly once (deduplicated across React StrictMode mounts). If the redirect returns without a usable session, the login card now shows *"Google sign-in did not finish"* with a retry hint instead of silently staying on the login page. Server-side failures during auto-registration are logged with the real database reason in the API terminal.

---

## Public holidays and Google Calendar

**Keep the `Holidays` table.** It is not just a display list: `predictRidership()` reads it to set the `is_holiday` feature, and the passenger/admin views list the same rows. Google Calendar cannot replace it because the prediction engine must work offline and without a user signed into Google.

There are two ways to get holidays into Google Calendar:

1. **OAuth write-back (preferred).** A signed-in user connects their own Google account from **Holidays & Recommendations → Google Calendar**. The app stores a refresh token server-side and creates date-long events in the user's `primary` calendar with the `calendar.events` scope. Users can add a single holiday, sync all upcoming holidays, remove one, or disconnect.
2. **iCalendar feed (fallback).** The app publishes the table as an iCalendar feed and Google Calendar subscribes to it. This works without OAuth and is shown in the same card.

The `Holidays` table remains the source of truth for the prediction model in both cases.

```text
GET /api/holidays.ics                 # all holidays
GET /api/holidays.ics?year=2026       # one year
GET /api/holidays.ics?state=Selangor  # national + that state
```

- In **Admin → Holidays → Copy Google Calendar feed URL**, copy the link.
- In Google Calendar: **Other calendars → From URL**, paste the link, then **Add calendar**.
- Changes made in the admin holiday form (add/edit/delete or **Sync** from Nager.Date) appear in the subscribed calendar after Google's next refresh (usually minutes to a few hours).

National holidays are still imported from **[Nager.Date](https://date.nager.at)** (`GET /api/v3/PublicHolidays/{year}/MY`), called server-side. Nager.Date needs no API key and no per-user consent. State-level holidays are entered manually by an admin (`Holidays.state`, default `ALL`).

Endpoints:

- `GET /api/holidays?scope=year` — this year's national holidays (ISO dates)
- `GET /api/holidays?scope=year&state=Selangor` — national **plus** that state's holidays
- `POST /api/admin/holidays/sync` — admin-only, imports the current year from Nager.Date. Existing rows are never overwritten, and the upstream response is cached for one hour. The **Sync holidays** button in Admin → Holidays calls this.
- `GET /api/holidays.ics` — public iCalendar feed for Google Calendar / Apple Calendar.

Google Calendar write-back endpoints (registered users only; guests receive `403`):

- `POST /api/calendar/google/connect` — stores the refresh token once after the OAuth redirect (profile and `calendar.events` scope).
- `GET /api/calendar/google/status` — connection state, Google email and events added.
- `POST /api/calendar/google/holidays/:id` — create one holiday event.
- `DELETE /api/calendar/google/holidays/:id` — remove that event.
- `POST /api/calendar/google/sync-holidays` — add all upcoming holidays (max 60), skipping ones already added.
- `POST /api/calendar/google/disconnect` — delete stored tokens and the holiday → event map.

Setup:

1. Run `supabase_migration_google_calendar.sql` in the Supabase SQL editor.
2. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the server (same OAuth client as Supabase Auth).
3. Enable **Google Calendar API** in Google Cloud Console and add `https://www.googleapis.com/auth/calendar.events` to the OAuth consent screen scopes.
4. Set `APP_URL` (defaults to `https://etsystem-zeta.vercel.app`) so event sources link back to the app.
5. Users must click **Connect Google Calendar** once and choose **Allow** so Google issues a refresh token. If a refresh token is not returned, revoke the app at [myaccount.google.com/permissions](https://myaccount.google.com/permissions) and reconnect.

Without the Google credentials, the card still offers the ICS feed and shows a "calendar write-back is not configured" note.

---

## Tutorial and first-login behaviour

- The tutorial follows the current UI language: `/bm` shows Malay content **and** Malay controls (`Langkau`, `Kembali`, `Seterusnya`, `Selesai`), while `/` shows English.
- Registered users are offered the tutorial automatically only on their first successful login (`login_count === 1` with `tutorial_completed` false).
- Seed accounts start at `login_count = 0`, so their first login counts as #1 and the tutorial is offered once. **Help** in the header opens it at any time.
- Closing or skipping the tutorial stores `tutorial_completed` (with the bearer token), and a per-session guard prevents a page refresh from reopening the suggestion.
- If `login_count` is `null` (an account created outside the schema), the app deliberately does not auto-open the tutorial, and login continues to work normally.
- Guest accounts receive the optional prompt at sign-in. Their header shows **Sign In / Register** (**Log Masuk / Daftar**) instead of Logout, and the button returns them to the login screen.

---

## PWA / installability

- `vite-plugin-pwa` generates `dist/sw.js` and `dist/manifest.webmanifest` at build time from `vite.config.ts`.
- Icons are produced by `node scripts/generate-icons.cjs` into `public/icons/` (192, 512, maskable 512, Apple touch, favicon).
- On boot, `cleanupForeignServiceWorkers()` in `src/lib/pwa.ts` unregisters any service worker that is not ours and deletes caches that are not Workbox/`ets-` prefixed, so a stale worker from another project can't serve an old shell.
- `src/main.tsx` registers the worker itself with a versioned URL (`/sw.js?v=3`) and `updateViaCache: 'none'`, checks for updates hourly, and reloads once when a new worker takes control. This also replaces the old hand-written `/sw.js`, which could keep serving a cached `/` (English) shell while `/bm` loaded the new build.
- `src/lib/pwaInstall.ts` captures `beforeinstallprompt` at module load from `src/main.tsx`, before React mounts, so the install control on both the login page and the app header can use the native prompt whenever the browser offers it.
- The control is context-aware: **Install Web App** when installation is possible, **Open in Web App** when the app is already installed but the user is in a normal browser tab, and an **Installed** badge when running standalone. When no native prompt exists (iOS/iPadOS/Safari, Android without the prompt, unsupported desktop browsers), the same button opens step-by-step instructions for that device: Add to Home Screen on iPhone/iPad, Add to Dock on macOS Safari, the browser menu on Android, and the address-bar install icon on desktop Chrome/Edge.
- Chrome shows the install prompt on `https://` or `localhost` only. To test the production behaviour:
  ```bash
  npm run build
  npm start          # serve dist/ from Express on http://localhost:3000
  ```
  Dev mode also registers a worker (`devOptions.enabled`) so the install button is testable with `npm run dev`. Only Chromium-based browsers expose the native prompt; the manual instructions cover the rest.

---

## Nearby attractions (per station)

- **UI (registered users):** the passenger **Home/Search** page has a **Travel Recommendations** card (EN: *Travel recommendations* / BM: *Cadangan perjalanan*). Pick a station and a category — Restaurant, Tourism, Scenic view, Night market, Other — and it lists up to 10 places **within 10 km**, nearest first. Guests see the same card locked with a **Log in / register** button; the API also rejects guest tokens.
- **UI (guests too):** the passenger Search sidebar keeps the **Nearby Attractions** card (EN: *Nearby Attractions* / BM: *Tarikan Berdekatan*) for browsing all categories.
- **API:** `GET /api/stations/:id/recommendations?category=restaurant&radius_km=10` (registered users only; radius is clamped to 1–50 km, results to 10). `GET /api/stations/:id/attractions?category=food` remains the broader, guest-accessible endpoint. Both responses merge:
  1. curated rows from the `Destinations` table (`nearest_station_id`), marked **On file**, and
  2. AI-generated suggestions from Gemini (`name, category, distance_km, description`, max 12), cached in the same `Destinations` table (`source = 'ai'`) with a 7-day TTL so serverless functions never write to disk. Admins can force a refresh with `?refresh=1`.
- **Requires** `GEMINI_API_KEY` in Vercel environment variables (free key: [Google AI Studio](https://aistudio.google.com/apikey)) and `supabase_migration_attractions.sql` to have been run. Without a key the card shows curated rows only, or a friendly "not configured" note — nothing breaks.

---

## Per-date demand forecast CSV

Every training run also trains a small **date-level model** on the daily totals of the combined `train/ets_YYYY.csv` datasets and writes **`ml/predictions_by_date.csv`** — one row per calendar date in the dataset:

```csv
date,actual_ridership,predicted_ridership,error,demand_level
2026-09-29,13612,14174,562,Very High
```

- The file is **rewritten on every retrain**, so new training data produces new predictions.
- The route-level thresholds (50/100/250) do not apply to daily totals, so the per-date `demand_level` uses the **quartiles of the actual daily totals** in the training data (Low ≤ Q1, Medium ≤ Q2, High ≤ Q3, otherwise Very High). The exact bands are written into `model_metadata.json` under `daily.thresholds` and shown in Admin → Model.
- Admin → Model shows the **Per-Date Demand Forecast** panel (latest 12 dates + bands + forecast MAE) and a **Download CSV** button. API: `GET /api/admin/predictions.csv` (download) and `GET /api/admin/predictions/summary` (preview), both admin-only.
- The model used for this (`ml/model_daily.pkl`) is separate from the route model; `/api/predict` and the search flow are untouched.
- Both artifacts are gitignored runtime outputs and, like the pickled `model.pkl`, need a persistent disk on the API host to survive redeploys.

---

## Deployment

Vercel is the only deployment target. One project serves three things:

| Piece | Vercel path | Serves |
|---|---|---|
| SPA | `dist/` (static) | Built React app, including `/` and `/bm` |
| API function | `api/index.ts` | The same Express app used by `npm run dev`. `/api/:path*` is rewritten to this function, which restores the original sub-path before delegating to Express |
| Predictor function | `api/predict.py` | Python model inference using the bundled `ml/model_forest.bin.gz` (standard library only) |

The SPA and API share one origin, so there is no `VITE_API_BASE_URL`, no CORS configuration and no separate API host. `/api/...` calls just work.

### 1. Environment variables (Vercel → Settings → Environment Variables)

Set these for Production (and Preview if you use it):

```text
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
SUPABASE_ANON_KEY=<anon public key>
GEMINI_API_KEY=<your Gemini API key>
SESSION_SECRET=<a long random string>
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon public key>
```

- `GEMINI_API_KEY` enables the AI assistant and the category-based nearby attractions. The code uses `gemini-3.5-flash-lite`.
- `SESSION_SECRET` signs the stateless session tokens (needed because Vercel can run each request in a different instance). Use the same stable value on every deploy. If omitted, `SUPABASE_SERVICE_ROLE_KEY` is used.
- The `VITE_SUPABASE_*` pair is optional — the SPA falls back to `GET /api/auth/config` — but setting it saves a round-trip.
- Do **not** set `VITE_API_BASE_URL` or `CORS_ORIGINS`.

Vite bakes `VITE_*` values into the bundle at build time, so **redeploy with a rebuild** after changing them.

### 2. Supabase setup

1. Run `supabase_schema.sql` once in the Supabase SQL Editor.
2. Run `supabase_migration_attractions.sql` once. It only extends the existing `Destinations` table (cache columns for AI rows) — no new table.
3. Supabase → Auth → URL Configuration: Site URL `https://etsystem-zeta.vercel.app`; add both `https://etsystem-zeta.vercel.app` and `https://etsystem-zeta.vercel.app/bm` to Redirect URLs.
4. Google Cloud Console → Credentials → OAuth client: add `https://<project-ref>.supabase.co/auth/v1/callback` to Authorized redirect URIs. If the consent screen is in testing mode, add the tester's Google account or publish the app.

### 3. Build & verify

Pushing to `main` rebuilds automatically. `vercel.json` runs `npx vite build` → `dist/` and pre-bundles `server.ts` to `server.bundle.cjs` for the Node function. It also rewrites `/api/:path*` (except `/api/predict`) to `api/index.ts`, and unknown non-API paths to `index.html` with cache-friendly headers.

After deploying, check:

```text
GET  /api/health                                        -> {"ok":true,...}
GET  /api/auth/config                                   -> googleSignIn.enabled = true
POST /api/auth/guest                                    -> { token, user }
GET  /api/stations/1/attractions?category=food          (with Bearer token)
```

**Hosted limitations:** Vercel functions have a read-only filesystem, so dataset upload, retrain, model reset and model downloads return `501` with a bilingual message. They still work locally via `npm run dev`. AI attraction results are cached in Supabase for 7 days, and `ml/model_forest.bin.gz` is bundled with the Python function (walked with the standard library so the bundle stays under Vercel's limit).

---

## Scripts

| Script | Description |
|---|---|
| `npm run dev` | Express + Vite middleware on port 3000 |
| `npm run build` | Build the SPA to `dist/` and bundle the server to `dist/server.cjs` |
| `npm start` | Run the production server (`dist/server.cjs`, serves `dist/`) |
| `npm run lint` | TypeScript type-check (`tsc --noEmit`) |
| `npm run clean` | Remove build output |
| `node scripts/generate-icons.cjs` | Regenerate PWA icons |

---

## Project structure

```text
server.ts                     Express API: auth, holidays, predictions, admin, AI assistant
src/
  App.tsx                     Boot, session restore, Google bridge, routing by role
  components/                 Login/Passenger/Operator/Admin views (EN + BM), PWA + AI widgets
  lib/api.ts                  apiUrl()/apiFetch() — same-origin /api/... calls
  lib/supabaseClient.ts       Browser Supabase client + Google sign-in helpers
  lib/supabaseAuth.ts         Exchanges the Supabase session for an app token
  lib/pwa.ts                  Install status + foreign service-worker cleanup
  lib/pwaInstall.ts           Early beforeinstallprompt capture + install state store
  lib/tutorial.ts             Localised tutorial steps (EN/BM) per role
  lib/predictor.ts            Model metrics, training orchestration, Python invocation
  db/sqlite.ts                Supabase SQL adapter (exec_sql RPC)
api/                          Vercel functions: index.ts (Express), predict.py, requirements.txt
ml/                           train.py / predict.py / model artefacts (bundled with predict.py)
  requirements.txt            Pinned Python deps (local ML scripts)
public/icons/                 Generated PWA icons
supabase_schema.sql           Fresh schema + seed data
supabase_migration_ets_network.sql    Adds ETS station metadata + the 44-stop network
supabase_migration_attractions.sql  Adds the AI cache columns to Destinations
supabase_migration_google_calendar.sql  Per-user Google Calendar tokens + event map
vite.config.ts                Vite + VitePWA configuration
vercel.json                   Vercel build, function and SPA rewrite config
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Supabase is not configured` | `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` missing from `.env.local` or Vercel environment variables |
| **"Google sign-in is not configured"** | The API function has no Supabase credentials. Set `SUPABASE_URL` + `SUPABASE_ANON_KEY` in Vercel → Environment Variables and **redeploy**. Check `GET /api/auth/config` → `googleSignIn.enabled` |
| **"Network error. Please try again."** on the deployed site | The `api/index.ts` function failed. Check the Vercel function logs and `GET /api/health`; make sure the API environment variables are set |
| `GET/POST https://<vercel-app>/api/...` returns `404` | Confirm `api/index.ts` exists in the deployment and that `vercel.json` still rewrites `/api/:path*` to `/api?__path=$1` |
| Health check fails / deploy never goes live | `GET /api/health` must return `{"ok":true,...}`. Check the Vercel build log and function runtime logs |
| Google button missing in production | Set `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` on Vercel (then rebuild), or ensure `GET /api/auth/config` returns them |
| Google button appears only in one language / one page shows an old app | A stale PWA worker is serving an old cached `/` shell. Reload once (the new worker replaces itself), or clear site data. The versioned SW registration in `src/main.tsx` prevents it recurring |
| `Database schema missing` on Google login | Run `supabase_schema.sql` in the new Supabase project |
| Tutorial never opens automatically | Check `Users.login_count` is not `null`; `supabase_schema.sql` sets it to `0` for the seed accounts. Users can still open it from **Help** |
| Tutorial reopens on every refresh | The per-session guard only lasts for the tab session. Close/skip the tutorial once so `tutorial_completed` is stored (this now sends the bearer token) |
| Install button shows instructions instead of a prompt | Expected on iOS/iPadOS/Safari and other non-Chromium browsers. Chromium on `https://`/`localhost` shows the native prompt when the app is installable |
| Holidays list empty | Admin → Holidays → **Sync … Holidays**, or check that the `Holidays` table has rows |
| `redirect_uri_mismatch` from Google | The Google client's redirect URI must be `https://<ref>.supabase.co/auth/v1/callback` |
| Google sign-in returns to the app but shows "did not finish" | Supabase → Auth → URL Configuration must list `https://etsystem-zeta.vercel.app` and `/bm`; the Vercel function needs `SUPABASE_URL` + `SUPABASE_ANON_KEY` for `POST /api/auth/supabase`. Check the browser console for the `[auth]` line and Vercel function logs for the real reason |
| An old bundle keeps loading after a fix (PWA / hard refresh not enough) | Open the app with **`?reset=1`** (e.g. `http://localhost:3000/?reset=1`). It unregisters service workers, clears Cache Storage and reloads clean |
| Nearby attraction categories are empty | `GEMINI_API_KEY` missing, or `supabase_migration_attractions.sql` has not been run; check the API function logs |
| Travel recommendations show a lock after signing in | The card only unlocks for a registered `passenger` (not a guest). Use **Sign In / Register**; if it still fails, check that the bearer token reaches `GET /api/stations/:id/recommendations` and that `supabase_migration_ets_network.sql` has run |
| Google Calendar says "not connected" after choosing Allow | Google did not return a refresh token. Revoke the app at myaccount.google.com/permissions, then reconnect. If the API returns `calendar_not_connected`, run `supabase_migration_google_calendar.sql` |
| Google Calendar "server is not configured" | Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (same OAuth client as Supabase), enable the Google Calendar API, and redeploy. The ICS feed still works without them |
| Hosted admin retrain/upload returns `501` | Expected: those actions need a writable filesystem and are local-only. Use `npm run dev` for them |
| Predictions fall back to statistics | `api/predict.py` failed or `ml/model_forest.bin.gz` was not bundled; check the Python function logs |
