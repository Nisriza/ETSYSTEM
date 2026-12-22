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
| Malaysian public holidays | Public holidays synced from Google's official "Holidays in Malaysia" calendar, admin-managed state holidays, and a public iCalendar feed |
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

tions need a writable filesystem and are local-only. Use `npm run dev` for them |
| Prediction shows "No historical model data yet / Low = 1" | The route has no verified historical coverage, or `api/predict.py` / `ml/model_forest.bin.gz` failed. This is a labelled estimate stored in `PredictionResults`, never in `Ridership` or training data |
