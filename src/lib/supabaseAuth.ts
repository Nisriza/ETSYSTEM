/**
 * Trades a Supabase Auth session (created by Google sign-in) for the app's own
 * bearer token, so none of the existing protected API routes need to change.
 *
 * Flow:
 *   1. supabase.auth.signInWithOAuth({ provider: 'google' })  -> Google -> Supabase
 *   2. Supabase redirects back with a one-time `?code=` parameter
 *   3. bridgeSupabaseSession() exchanges that code for a Supabase session
 *   4. POST /api/auth/supabase { access_token }
 *   5. Server verifies the token with Supabase, then:
 *        - existing account  -> links the Google identity and logs in
 *        - brand new account -> creates the Users row automatically and logs in
 *      and returns the usual { token, user } payload.
 */
import { apiFetch } from './api';
import {
  getSupabaseClient,
  readOAuthCodeFromUrl,
  readOAuthTokensFromUrl,
  consumeGoogleCalendarRequested,
} from './supabaseClient';
import type { User } from '../types';

export interface BridgedSession {
  user: User;
  token: string;
}

// React StrictMode mounts effects twice in development. Both mounts can reach
// the bridge at the same time, but a PKCE code may only be redeemed once — so
// concurrent callers share one in-flight attempt instead of racing each other.
let bridgeInFlight: Promise<BridgedSession | null> | null = null;

export function bridgeSupabaseSession(): Promise<BridgedSession | null> {
  if (!bridgeInFlight) {
    bridgeInFlight = doBridgeSupabaseSession().finally(() => {
      bridgeInFlight = null;
    });
  }
  return bridgeInFlight;
}

/**
 * Returns a bridged app session when Supabase currently has a session, or
 * `null` when there is nothing to bridge (no session / not configured).
 * Throws with a user-facing message when the hand-off fails.
 */
async function doBridgeSupabaseSession(): Promise<BridgedSession | null> {
  const supabase = await getSupabaseClient();
  if (!supabase) return null;

  // 1. Redeem whatever the OAuth redirect handed back.
  //
  //    PKCE (the default) returns a one-time `?code=`; some Supabase
  //    configurations return `#access_token=...&refresh_token=...` instead.
  //    Both are handled here so the hand-off does not depend on which flow the
  //    project uses.
  const hashTokens = readOAuthTokensFromUrl();
  if (hashTokens) {
    const { error } = await supabase.auth.setSession({
      access_token: hashTokens.accessToken,
      refresh_token: hashTokens.refreshToken,
    });
    if (error) {
      console.warn('[auth] Could not restore the implicit-flow session:', error.message);
      throw new Error(error.message || 'Google sign-in did not complete.');
    }
    console.info('[auth] Restored the session from the implicit-flow redirect.');
  }

  const code = readOAuthCodeFromUrl();
  if (!hashTokens && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      // A concurrent (StrictMode) or repeated exchange may already have stored
      // the session. Fall back to it before treating this as a failure.
      const { data } = await supabase.auth.getSession();
      if (!data.session?.access_token) {
        console.warn('[auth] Supabase code exchange failed:', error.message);
        throw new Error(error.message || 'Google sign-in did not complete.');
      }
    } else {
      console.info('[auth] Exchanged the Google authorization code for a Supabase session.');
    }
  }

  // 2. Read whatever session Supabase now holds (fresh exchange or a still-valid
  //    session from an earlier visit in this browser).
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);

  const accessToken = data.session?.access_token;
  if (!accessToken) return null;

  // 3. Trade it for the app's own bearer token; the server creates the local
  //    account automatically for first-time Google users.
  let res: Response;
  try {
    res = await apiFetch('/api/auth/supabase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: accessToken }),
    });
  } catch {
    throw new Error('Could not reach the server to complete Google sign-in. Please try again.');
  }

  const payload: any = await res.json().catch(() => ({}));

  if (!res.ok) {
    // A rejected Supabase session is useless from here on; drop it so the user
    // is not stuck in a half-signed-in state.
    if (res.status === 401) {
      try {
        await supabase.auth.signOut();
      } catch {
        /* ignore */
      }
    }
    throw new Error(payload?.error || 'Google sign-in failed. Please try again.');
  }

  if (!payload?.token || !payload?.user) {
    throw new Error('The server did not return a session for this Google account.');
  }

  // 4. If this OAuth round-trip was started by "Connect Google Calendar",
  //    persist the provider refresh token server-side. Failure here must not
  //    block the normal ETS sign-in — the user can retry from the calendar card.
  if (consumeGoogleCalendarRequested()) {
    const session = data.session as any;
    const refreshToken: string | undefined = session?.provider_refresh_token;
    try {
      if (!refreshToken) {
        console.warn(
          '[calendar] Google did not return a refresh token. Revoke the app at myaccount.google.com/permissions and reconnect.'
        );
      } else {
        const connectRes = await apiFetch('/api/calendar/google/connect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${payload.token}`,
          },
          body: JSON.stringify({
            refresh_token: refreshToken,
            access_token: session?.provider_token || null,
            expires_in: session?.provider_token ? 3500 : null,
            google_email: session?.user?.email || (payload.user as any).email || null,
            scope: session?.provider_token ? 'calendar.events' : null,
          }),
        });
        if (!connectRes.ok) {
          const body = await connectRes.json().catch(() => ({}));
          console.warn('[calendar] Could not store Google Calendar tokens:', body?.error || connectRes.status);
        } else {
          console.info('[calendar] Google Calendar connected for this account.');
        }
      }
    } catch (error) {
      console.warn('[calendar] Google Calendar token exchange failed:', error);
    }
  }

  console.info(
    `[auth] Google sign-in bridged to local account #${payload.user.id} (${payload.user.username}).`
  );
  return { token: payload.token as string, user: payload.user as User };
}
