-- ==========================================================
-- Google Calendar write-back
-- ----------------------------------------------------------
-- Run once in the Supabase SQL Editor. The Holidays table stays the source of
-- truth for the prediction model; these tables only remember which user has
-- connected Google Calendar and which holiday became which Google event.
-- Tokens are written by the server with the service-role key and are never
-- returned to the browser.
-- ==========================================================

CREATE TABLE IF NOT EXISTS UserGoogleCalendarTokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES Users(id) ON DELETE CASCADE,
  google_email TEXT,
  refresh_token TEXT NOT NULL,
  access_token TEXT,
  access_token_expires_at TIMESTAMPTZ,
  scope TEXT,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS UserGoogleCalendarEvents (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  holiday_id INTEGER NOT NULL REFERENCES Holidays(id) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  event_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, holiday_id)
);

CREATE INDEX IF NOT EXISTS idx_google_calendar_events_user
  ON UserGoogleCalendarEvents (user_id, holiday_id);

COMMENT ON TABLE UserGoogleCalendarTokens IS 'Per-user Google OAuth refresh token for Calendar write-back';
COMMENT ON TABLE UserGoogleCalendarEvents IS 'Maps a holiday to the Google Calendar event created for a user';
