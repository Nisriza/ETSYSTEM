# ETS Rider Predict System

A web-based ridership prediction and travel planning system for Malaysia's **Electric Train Service (ETS)**.

Riders can check how busy a route is likely to be, plan around public holidays, and save trips. Operators can download monthly reports, and administrators manage users, stations, routes, holidays, the ML model and the dataset. The UI is available in **English** (`/`) and **Bahasa Malaysia** (`/bm`).

---

## Features

| Area | What it does |
|---|---|
| Public landing page | Signed-out visitors get a bilingual ETS information page before any login: journey planner, corridor line map, service classes, on-board facilities, how the forecast works, popular journeys and an FAQ. Sign In/Register reveal a hover/focus preview card and then the login screen; guests can start a session in one click |
| Ridership prediction | Passengers pick a real train (KTMB timetable for KL Sentral departures, usual train hours from recent data elsewhere) and get the expected number of passengers on that route from a Random Forest model. Routes without past data get a rough estimate, with a note that says so. Newer data counts more than old data. Returns a demand level (Low → Very High) with an interactive explainer (crowd meter, per-level travel advice, "how is this predicted?") |
| Level for one date | Pick any of the next 90 days to see how busy all ETS trains are expected to be |
| ETS network | Bilingual landing page with an interactive bubble map of all 46 ETS stops and their direct connections, the five ETS-only Perak stations (Batu Gajah, Kampar, Tapah Road, Sungkai, Slim River), direct connections and an "ETS vs other KTMB services" comparison |
| Nearby places | Under the prediction result, passengers chat with Gemini about restaurants, attractions and other places within 10 km of a station |
| Trip planning | Route availability check, holiday-aware recommendations (**upcoming holidays only**), "consider travelling on …" alternatives, KTMB booking link |
| Malaysian public holidays | Public holidays synced from Google's official "Holidays in Malaysia" calendar, admin-managed state holidays, and a public iCalendar feed |
| Saved trips & feedback | Passenger saved trips and crowd-level feedback |
| Operator reports | Charts and monthly CSV reports of real past passengers, counted from `ml/dataset` |
| Admin console | User management, operator approval, stations/routes CRUD, holidays CRUD + sync, historical data upload/download, prediction model upload (trained on a laptop with `ml/START_TRAINING.py`) |
| AI assistant | Optional floating assistant powered by Google Gemini (disabled when `GEMINI_API_KEY` is empty) |
| PWA | Installable app: manifest, generated service worker, offline app shell, install/open control with platform-aware instructions |
| Auth | Username/password, guest access, and **Google sign-in via Supabase**; language-aware tutorial on first login |

**Visual identity.** The palette — deep blue `#3162a6`, rail blue `#0387b5`, gold `#f1be1f` — is sampled from the KTMB logo and applied globally in `src/index.css`, including a remap of Tailwind's `indigo-*` scale so every existing screen follows it. Landing-page photographs are CC BY-SA files from Wikimedia Commons, credited in the page footer and in `public/images/ets/CREDITS.md`.

---

## Tech stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS 4, Recharts, lucide-react
- **Backend:** Express 4 (`server.ts`), running on Node with `tsx`
- **Database:** Supabase (PostgreSQL) through a thin SQL adapter (`src/db/sqlite.ts`, `exec_sql` RPC)
- **ML:** Python 3 + scikit-learn (training: `ml/START_TRAINING.py`; predictions: `api/predict.py`)
- **PWA:** `vite-plugin-pwa` (Workbox)
- **Auth provider:** Supabase Auth (Google OAuth) bridged into the app's own sessions

---

## Requirements

- Node.js 20+ (developed on Node 24)
- Python 3.10+ on `PATH` (`python`), with `scikit-learn`, `pandas`, `joblib` for live predictions
- A Supabase project


