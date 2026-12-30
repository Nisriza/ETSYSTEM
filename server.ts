// `.env.local` wins over `.env` (dotenv never overwrites an already-set key).
// Real process environment variables always win over both, which is how
// Vercel injects configuration into the serverless functions.
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

import express from 'express';
import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { gunzipSync } from 'zlib';
import multer from 'multer';
import { getDB } from './src/db/sqlite.ts';
import { predictRidership, getModelMetrics, resetModel, startTraining, trainingState, getTrainingReport, getDailyPredictions, listTrainingDatasets, listUploadedDatasets, PREDICTIONS_CSV_PATH, DATASET_DIR, OUTPUT_DIR } from './src/lib/predictor.ts';
import {
  getGithubMetrics, getGithubTrainingStatus, getPredictionsCsv, getPreviewText, getTrainingFiles, isGithubConnected, removeUploads, saveUpload,
  startGithubTraining, stopGithubTraining, type TrainingFile,
} from './src/lib/githubTraining.ts';
import { getBusiestTime, getPopularRoutes, getRouteTimes } from './src/lib/trainTimes.ts';
import { toDatasetStation } from './src/lib/stationNames.ts';
import { holidayYear, malaysiaToday } from './src/lib/holidayYear.ts';

function normalizeDate(dateStr: string): string {
  const s = dateStr.trim().replace(/^"|"$/g, '');
  // Already DD/MM/YYYY → strip day leading zero
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [d, m, y] = s.split('/');
    if (parseInt(d) >= 1 && parseInt(d) <= 31 && parseInt(m) >= 1 && parseInt(m) <= 12) return `${parseInt(d)}/${m}/${y}`;
  }
  // Already DD-MM-YYYY → convert to D/MM/YYYY
  if (/^\d{2}-\d{2}-\d{4}$/.test(s)) {
    const [d, m, y] = s.split('-');
    if (parseInt(d) >= 1 && parseInt(d) <= 31 && parseInt(m) >= 1 && parseInt(m) <= 12) return `${parseInt(d)}/${m}/${y}`;
  }
  // YYYY-MM-DD (e.g. from <input type="date">) → D/MM/YYYY
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [_, y, m, d] = isoMatch;
    return `${parseInt(d)}/${m}/${y}`;
  }
  // D-M-YYYY → D/MM/YYYY
  const dashMatch = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dashMatch) {
    const [_, d, m, y] = dashMatch;
    return `${parseInt(d)}/${m.padStart(2, '0')}/${y}`;
  }
  // M/D/YYYY or D/M/YYYY → D/MM/YYYY
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [_, a, b, y] = slashMatch;
    return `${parseInt(b)}/${a.padStart(2, '0')}/${y}`;
  }
  return dateStr;
}

function formatDateDMY(dateStr: string): string {
  if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
    const [d, m, y] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  return dateStr;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// ==========================================
// CORS
// ------------------------------------------
// On Vercel the SPA and this API share one origin, so CORS is not needed.
// CORS_ORIGINS remains as a comma-separated allowlist for other hosts (for
// example a separate local frontend) and for curl/server-to-server calls,
// which send no Origin header and always pass.
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use((req: any, res: any, next: any) => {
  const origin = (req.headers.origin || '').replace(/\/$/, '');

  if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    req.headers['access-control-request-headers'] || 'Authorization, Content-Type'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '500mb' }));
app.use(express.urlencoded({ limit: '500mb', extended: true }));

/**
 * Deployments have shipped with `.env.example` placeholders copied into the
 * host's environment. Ignore those values so a real key with the newer
 * Supabase name is never masked by a stale placeholder with the legacy name.
 */
function isPlaceholderValue(value: string): boolean {
  const v = value.trim().toLowerCase();
  return (
    !v ||
    v.includes('your-project.supabase.co') ||
    v === 'your-anon-key' ||
    v === 'your-service-role-key' ||
    v.startsWith('your-') ||
    v.includes('example.com')
  );
}

function firstRealValue(...values: Array<string | undefined>): string {
  for (const value of values) {
    let trimmed = (value || '').trim();
    // Vercel stores values exactly as typed, so a pasted pair of quotes would
    // otherwise become part of the URL/key.
    if (
      trimmed.length >= 2 &&
      ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'")))
    ) {
      trimmed = trimmed.slice(1, -1).trim();
    }
    if (trimmed && !isPlaceholderValue(trimmed)) return trimmed;
  }
  return '';
}

// ==========================================
// STATELESS SESSIONS
// ------------------------------------------
// On Vercel each /api request can land on a different function instance, so an
// in-memory token Map would lose sessions between calls. Instead the token
// carries a signed copy of the session. Every request verifies the signature
// and still checks the database for the user's current status.
// ==========================================
const SESSION_SECRET =
  firstRealValue(
    process.env.SESSION_SECRET,
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  ) || 'ets-local-development-secret';

interface SessionUser {
  id: number;
  full_name: string;
  username: string;
  role: string;
  status: string;
}

function signSessionPayload(payload: string): string {
  return createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

function createSessionToken(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify(user), 'utf8').toString('base64url');
  return `${payload}.${signSessionPayload(payload)}`;
}

function readSessionToken(token: string): SessionUser | null {
  try {
    const [payload, signature] = String(token || '').split('.');
    if (!payload || !signature) return null;
    const expected = Buffer.from(signSessionPayload(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const user = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!user || typeof user.id !== 'number' || typeof user.role !== 'string') return null;
    return user as SessionUser;
  } catch {
    return null;
  }
}

// Auth Middleware
async function authenticateToken(req: any, res: any, next: any) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token missing' });
  }

  const userSession = readSessionToken(token);
  if (!userSession) {
    return res.status(403).json({ error: 'Session expired or invalid' });
  }

  // Guest sessions have no Users row
  if (userSession.role === 'guest') {
    req.user = userSession;
    return next();
  }

  // Double check user still exists and is not suspended
  const db = await getDB();
  const dbUser = await db.get('SELECT id, full_name, username, role, status FROM Users WHERE id = ?', [userSession.id]);

  if (!dbUser) {
    return res.status(403).json({ error: 'User record deleted' });
  }

  if (dbUser.status !== 'active' && dbUser.status !== 'approved') {
    return res.status(403).json({ error: 'User is suspended' });
  }

  req.user = dbUser;
  next();
}

// Guard middleware: guests may only use read-only/search features
function blockGuests(req: any, res: any, next: any) {
  if (req.user?.role === 'guest') {
    return res.status(403).json({ error: 'Please register or log in to use this feature.' });
  }
  next();
}

/**
 * Increments the successful-login counter used to decide whether the tutorial
 * should be suggested. Returns `null` when the `login_count` column is missing,
 * so login keeps working without it.
 */
async function bumpLoginCount(db: any, userId: number): Promise<number | null> {
  try {
    await db.run('UPDATE Users SET login_count = COALESCE(login_count, 0) + 1 WHERE id = ?', [userId]);
    const row = await db.get('SELECT login_count FROM Users WHERE id = ?', [userId]);
    const count = Number(row?.login_count);
    return Number.isFinite(count) ? count : null;
  } catch {
    return null;
  }
}

/** Accepts the app's `bm` code as well as the legacy `ms` value. */
function normaliseLanguage(value: unknown): 'en' | 'bm' {
  const code = String(value || '').toLowerCase();
  return code === 'bm' || code === 'ms' ? 'bm' : 'en';
}

// ==========================================
// 1. AUTHENTICATION ENDPOINTS
// ==========================================

app.post('/api/auth/register', async (req, res) => {
  try {
    const { full_name, username, password, role } = req.body;

    if (!full_name || !username || !password || !role) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    if (!['passenger', 'operator'].includes(role)) {
      return res.status(400).json({ error: 'Invalid user type selection.' });
    }

    const db = await getDB();

    // Validate unique username
    const existing = await db.get('SELECT id FROM Users WHERE username = ?', [username.toLowerCase().trim()]);
    if (existing) {
      return res.status(400).json({ error: 'Username is already taken. Please choose another one.' });
    }

    // Hash Password
    const password_hash = await bcrypt.hash(password, 10);

    // Set initial status based on role
    const initialStatus = role === 'operator' ? 'pending' : 'active';

    // Save user record
    const result = await db.run(
      'INSERT INTO Users (full_name, username, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
      [full_name.trim(), username.toLowerCase().trim(), password_hash, role, initialStatus]
    );

    const newUser = {
      id: result.lastID,
      full_name,
      username: username.toLowerCase().trim(),
      role,
      status: initialStatus
    };

    res.status(201).json(newUser);
  } catch (error: any) {
    console.error('Registration Error:', error);
    res.status(500).json({ error: 'Failed to register new user.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password, language } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const db = await getDB();
    const user = await db.get('SELECT * FROM Users WHERE username = ?', [username.toLowerCase().trim()]);

    if (!user) {
      return res.status(400).json({ error: 'Invalid username or password.' });
    }

    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
    }

    if (user.role === 'operator' && user.status === 'pending') {
      return res.status(403).json({ error: 'Your account is pending approval. Please wait for an administrator to approve your account.' });
    }

    if (user.role === 'operator' && user.status === 'rejected') {
      return res.status(403).json({ error: 'Your registration was rejected. Please contact an administrator for details.' });
    }

    if (user.role === 'operator' && user.status !== 'active' && user.status !== 'approved') {
      return res.status(403).json({ error: 'Your account has not been approved yet.' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(400).json({ error: 'Invalid username or password.' });
    }

    // Generate a signed, self-contained session token (works across Vercel functions)
    const sessionUser: SessionUser = {
      id: user.id,
      full_name: user.full_name,
      username: user.username,
      role: user.role,
      status: user.status
    };
    const sessionToken = createSessionToken(sessionUser);

    // Save language preference if provided. Older schemas only allowed
    // 'en'/'ms', so a failed preference update must not block sign-in.
    const languageCode = normaliseLanguage(language || user.language);
    if (language) {
      try {
        await db.run('UPDATE Users SET language = ? WHERE id = ?', [languageCode, user.id]);
      } catch {
        /* language column/check constraint not applied yet */
      }
    }

    const loginCount = await bumpLoginCount(db, user.id);

    res.json({
      token: sessionToken,
      user: {
        ...sessionUser,
        language: languageCode,
        login_count: loginCount,
        tutorial_completed: !!user.tutorial_completed,
        tutorial_completed_at: user.tutorial_completed_at || null
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal system error during sign-in.' });
  }
});

app.post('/api/auth/guest', async (req, res) => {
  try {
    const guestUser: SessionUser = {
      id: 0,
      full_name: 'Guest',
      username: 'guest',
      role: 'guest',
      status: 'active'
    };
    const sessionToken = createSessionToken(guestUser);

    res.json({ token: sessionToken, user: guestUser });
  } catch (error) {
    console.error('Guest session error:', error);
    res.status(500).json({ error: 'Failed to start guest session.' });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'No active session' });
  }

  const sessionUser = readSessionToken(token);
  if (!sessionUser) {
    return res.status(401).json({ error: 'Session invalid or expired' });
  }

  if (sessionUser.role === 'guest') {
    return res.json({ user: sessionUser });
  }

  // Fresh DB Fetch to check status
  const db = await getDB();
  const baseSelect = 'SELECT id, full_name, username, role, status, language, tutorial_completed, tutorial_completed_at';
  let dbUser: any;
  try {
    dbUser = await db.get(`${baseSelect}, login_count FROM Users WHERE id = ?`, [sessionUser.id]);
  } catch {
    // `login_count` column missing on an older database
    dbUser = await db.get(`${baseSelect} FROM Users WHERE id = ?`, [sessionUser.id]);
  }

  if (!dbUser || (dbUser.status !== 'active' && dbUser.status !== 'approved')) {
    return res.status(403).json({ error: 'User is suspended or deleted' });
  }

  res.json({ user: { ...dbUser, language: normaliseLanguage(dbUser.language), login_count: dbUser.login_count ?? null } });
});

app.post('/api/auth/logout', (req, res) => {
  // Tokens are stateless: the browser discards its copy, and the signature
  // simply stops being presented. No server-side state to clear.
  res.json({ success: true });
});

// ==========================================
// SUPABASE GOOGLE AUTH BRIDGE
// ------------------------------------------
// The browser runs the Google OAuth flow through Supabase
// (supabase.auth.signInWithOAuth({ provider: 'google' })). Once Supabase has a
// session, the client posts the Supabase access token here. We verify that
// token with Supabase, find-or-create the matching row in Users, and hand back
// the same custom session token every other endpoint already expects.
// ==========================================

function supabaseProjectUrl(): string {
  return firstRealValue(process.env.SUPABASE_URL, process.env.VITE_SUPABASE_URL).replace(/\/$/, '');
}

// Supabase supports two key naming schemes: the legacy anon/service_role keys
// and the newer publishable/secret keys. Accept either so a deployment only
// needs whichever pair the Supabase dashboard currently shows.
function supabasePublishableKey(): string {
  return firstRealValue(
    process.env.SUPABASE_PUBLISHABLE_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  );
}

function supabaseSecretKey(): string {
  return firstRealValue(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function supabaseApiKey(): string {
  return supabasePublishableKey() || supabaseSecretKey();
}

// Liveness probe used by Vercel and local smoke tests.
// Deliberately does not touch Supabase or Python, so a slow database never
// marks the container unhealthy.
app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'ets-rider-predict-api', time: new Date().toISOString() });
});

// Public runtime config for the browser. Hosting the public Supabase URL and
// publishable key here means the SPA still gets Google sign-in when Vercel was
// built without the VITE_SUPABASE_* variables. Never expose the secret key.
app.get('/api/auth/config', (_req, res) => {
  // The helpers ignore `.env.example` placeholders, so the browser never gets
  // pointed at a fake Supabase host and shows a precise "not configured" state.
  const supabaseUrl = supabaseProjectUrl();
  const supabaseAnonKey = supabasePublishableKey();

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    googleSignIn: {
      enabled: Boolean(supabaseUrl && supabaseAnonKey),
      supabaseUrl: supabaseUrl || null,
      supabaseAnonKey: supabaseAnonKey || null,
    },
  });
});

function buildUsernameFromEmail(email: string): string {
  const local = (email.split('@')[0] || 'rider').toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return (local || 'rider').slice(0, 24);
}

app.post('/api/auth/supabase', async (req, res) => {
  const supabaseUrl = supabaseProjectUrl();
  const accessToken = req.body?.access_token as string | undefined;

  if (!supabaseUrl || !supabaseApiKey()) {
    return res.status(503).json({
      error:
        'Google sign-in is not configured on the server. Set SUPABASE_URL and SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY).',
    });
  }
  if (!accessToken) {
    return res.status(400).json({ error: 'Missing Supabase access token.' });
  }

  try {
    // Verify the token against Supabase Auth and read the confirmed profile.
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: supabaseApiKey(),
      },
    });

    if (!userRes.ok) {
      return res.status(401).json({ error: 'Supabase session is invalid or expired. Please sign in again.' });
    }

    const supabaseUser: any = await userRes.json();
    const email: string | undefined = supabaseUser?.email;
    const supabaseUid: string | undefined = supabaseUser?.id;
    if (!email || !supabaseUid) {
      return res.status(400).json({ error: 'Google account did not return an email address.' });
    }

    const metadata = supabaseUser?.user_metadata || {};
    const fullName: string =
      metadata.full_name || metadata.name || email.split('@')[0] || 'ETS Rider';
    const avatarUrl: string | null = metadata.avatar_url || metadata.picture || null;

    const db = await getDB();

    // 1. Match on the Supabase user id, 2. fall back to the email address, so a
    //    rider who registered with the same email keeps one account.
    let user = await db.get('SELECT * FROM Users WHERE supabase_uid = ?', [supabaseUid]);
    if (!user) {
      user = await db.get('SELECT * FROM Users WHERE LOWER(email) = ?', [email.toLowerCase()]);
    }

    if (user) {
      try {
        await db.run(
          `UPDATE Users
              SET supabase_uid = ?, auth_provider = COALESCE(auth_provider, 'google'),
                  email = COALESCE(email, ?), avatar_url = COALESCE(?, avatar_url),
                  full_name = COALESCE(NULLIF(full_name, ''), ?)
            WHERE id = ?`,
          [supabaseUid, email, avatarUrl, fullName, user.id]
        );
        console.info(`[auth] Google sign-in linked to existing account #${user.id} (${user.username}).`);
      } catch (linkError: any) {
        console.error('[auth] Could not link the Google identity to an existing account:', {
          userId: user.id,
          email,
          supabaseUid,
          message: linkError?.message,
          code: linkError?.code,
          details: linkError?.details,
        });
        return res.status(500).json({
          error:
            'Your Google account could not be linked to your existing account. Please contact the administrator.',
        });
      }
    } else {
      // Google accounts never use a password, but Users.password_hash is NOT NULL
      // and other code paths still compare against it, so store an unusable hash.
      const unusableHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);

      // Usernames are unique; append a short suffix until the handle is free.
      const base = buildUsernameFromEmail(email);
      let username = base;
      for (let attempt = 0; attempt < 10; attempt++) {
        const clash = await db.get('SELECT id FROM Users WHERE username = ?', [username]);
        if (!clash) break;
        username = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
      }
      // Extremely unlikely, but never let a taken handle reach the INSERT.
      const stillTaken = await db.get('SELECT id FROM Users WHERE username = ?', [username]);
      if (stillTaken) username = `${base}${Date.now().toString().slice(-6)}`;

      try {
        const result = await db.run(
          `INSERT INTO Users (full_name, username, password_hash, role, status, email, supabase_uid, auth_provider, avatar_url)
           VALUES (?, ?, ?, 'passenger', 'active', ?, ?, 'google', ?)`,
          [fullName, username, unusableHash, email, supabaseUid, avatarUrl]
        );
        user = await db.get('SELECT * FROM Users WHERE id = ?', [result.lastID]);
        console.info(
          `[auth] Auto-registered new Google account #${user?.id} (${username}) for ${email}.`
        );
      } catch (insertError: any) {
        // Surface the real database reason in the server log instead of the
        // opaque "Google sign-in failed" the login screen used to show.
        console.error('[auth] Google auto-registration INSERT failed:', {
          email,
          supabaseUid,
          username,
          message: insertError?.message,
          code: insertError?.code,
          details: insertError?.details,
          hint: insertError?.hint,
        });
        const reason = String(insertError?.message || '')
          .replace(/^Supabase insert error:\s*/i, '')
          .trim();
        return res.status(500).json({
          error: `Automatic account creation failed${reason ? `: ${reason}` : '.'} Please try again or contact the administrator.`,
        });
      }
    }

    if (!user) {
      return res.status(500).json({ error: 'Could not resolve a local account for this Google login.' });
    }

    if (user.role === 'operator' && user.status === 'pending') {
      return res.status(403).json({ error: 'Your operator account is pending administrator approval.' });
    }
    if (user.role === 'operator' && user.status === 'rejected') {
      return res.status(403).json({ error: 'Your registration was rejected. Please contact an administrator.' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
    }

    const sessionUser: SessionUser = {
      id: user.id,
      full_name: user.full_name,
      username: user.username,
      role: user.role,
      status: user.status,
    };
    const sessionToken = createSessionToken(sessionUser);

    const loginCount = await bumpLoginCount(db, user.id);

    res.json({
      token: sessionToken,
      user: {
        ...sessionUser,
        email: user.email || email,
        avatar_url: user.avatar_url || avatarUrl,
        language: normaliseLanguage(user.language),
        login_count: loginCount,
        tutorial_completed: !!user.tutorial_completed,
        tutorial_completed_at: user.tutorial_completed_at || null,
      },
    });
  } catch (error: any) {
    console.error('[auth] Supabase bridge error:', {
      message: error?.message,
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
    });
    const message = String(error?.message || '');
    if (/column .*(supabase_uid|auth_provider|avatar_url|email)|does not exist/i.test(message)) {
      return res.status(500).json({
        error:
          'Database schema missing. Run supabase.sql in the Supabase SQL editor, then try again.',
      });
    }
    res.status(500).json({ error: 'Google sign-in failed. Please try again.' });
  }
});

app.post('/api/user/change-password', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) {
      return res.status(400).json({ error: 'Both old and new passwords are required.' });
    }

    const db = await getDB();
    const user = await db.get('SELECT * FROM Users WHERE id = ?', [req.user.id]);
    if (!user) {
      return res.status(404).json({ error: 'User session not found.' });
    }

    // Compare with current password hash
    const match = await bcrypt.compare(oldPassword, user.password_hash);
    if (!match) {
      return res.status(400).json({ error: 'The old password you entered is incorrect.' });
    }

    // Verify password hardness security rules
    const hasUppercase = /[A-Z]/.test(newPassword);
    const hasLowercase = /[a-z]/.test(newPassword);
    const hasNumber = /[0-9]/.test(newPassword);
    const hasSymbol = /[^A-Za-z0-9]/.test(newPassword);
    const hasMinLength = newPassword.length >= 8;

    if (!hasMinLength || !hasUppercase || !hasLowercase || !hasNumber || !hasSymbol) {
      return res.status(400).json({
        error: 'Password must be at least 8 characters long and contain at least: one uppercase letter, one lowercase letter, one number, and one special character (e.g., @, #, $, %, etc.).'
      });
    }

    // Generate highly safe new bcrypt hash and update
    const newHash = await bcrypt.hash(newPassword, 10);
    await db.run('UPDATE Users SET password_hash = ? WHERE id = ?', [newHash, req.user.id]);

    res.json({ success: true, message: 'Password changed successfully! Keep it secure.' });
  } catch (error) {
    console.error('Password change error details:', error);
    res.status(500).json({ error: 'Failed to update password due to a system error.' });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { username, newPassword } = req.body;
    if (!username || !newPassword) {
      return res.status(400).json({ error: 'Username and new password are required.' });
    }

    const db = await getDB();
    const user = await db.get('SELECT * FROM Users WHERE username = ?', [username.toLowerCase().trim()]);
    if (!user) {
      return res.status(404).json({ error: 'No account found with that username.' });
    }

    const hasUppercase = /[A-Z]/.test(newPassword);
    const hasLowercase = /[a-z]/.test(newPassword);
    const hasNumber = /[0-9]/.test(newPassword);
    const hasSymbol = /[^A-Za-z0-9]/.test(newPassword);
    const hasMinLength = newPassword.length >= 8;
    if (!hasMinLength || !hasUppercase || !hasLowercase || !hasNumber || !hasSymbol) {
      return res.status(400).json({
        error: 'Password must be at least 8 characters long and contain: uppercase, lowercase, number, and special character.'
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await db.run('UPDATE Users SET password_hash = ? WHERE id = ?', [newHash, user.id]);

    res.json({ success: true, message: 'Password has been reset. You can now log in with your new password.' });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Failed to reset password due to a system error.' });
  }
});

app.post('/api/user/delete-account', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const db = await getDB();
    const user = await db.get('SELECT * FROM Users WHERE id = ?', [req.user.id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (user.role === 'admin') {
      return res.status(403).json({ error: 'Admin accounts cannot be self-deleted.' });
    }

    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ error: 'Current password is required to delete account.' });
    }
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(400).json({ error: 'Password is incorrect.' });
    }

    // Delete associated data
    await db.run('DELETE FROM Feedback WHERE user_id = ?', [user.id]);
    await db.run('DELETE FROM SavedTrips WHERE user_id = ?', [user.id]);
    await db.run('DELETE FROM Users WHERE id = ?', [user.id]);

    res.json({ success: true, message: 'Your account has been permanently deleted.' });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(500).json({ error: 'Failed to delete account due to a system error.' });
  }
});

app.put('/api/user/language', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { language } = req.body;
    if (!language) {
      return res.status(400).json({ error: 'Language is required.' });
    }
    const db = await getDB();
    await db.run('UPDATE Users SET language = ? WHERE id = ?', [language, req.user.id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Language update error:', error);
    res.status(500).json({ error: 'Failed to save language preference.' });
  }
});

// Tutorial completion status (DB-backed)
app.put('/api/user/tutorial', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { completed } = req.body;
    const value = completed ? true : false;
    const db = await getDB();
    await db.run(
      'UPDATE Users SET tutorial_completed = ?, tutorial_completed_at = ? WHERE id = ?',
      [value, value ? new Date().toISOString() : null, req.user.id]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Tutorial update error:', error);
    res.status(500).json({ error: 'Failed to save tutorial status.' });
  }
});

// ==========================================
// 2. STATIONS & ROUTE CHECKS
// ==========================================

app.get('/api/stations', async (req, res) => {
  try {
    const db = await getDB();
    const stations = await db.all('SELECT * FROM Stations');
    // `active` / `corridor_order` only exist after the ETS network migration;
    // legacy rows without them are still treated as active.
    const visible = stations
      .filter((station: any) => station.active !== false)
      .sort((a: any, b: any) => {
        const orderA = Number(a.corridor_order);
        const orderB = Number(b.corridor_order);
        if (Number.isFinite(orderA) && Number.isFinite(orderB)) return orderA - orderB;
        return String(a.name).localeCompare(String(b.name));
      });
    res.json(visible);
  } catch (error) {
    res.status(500).json({ error: 'Failed to load stations' });
  }
});

// Most travelled routes, in plain facts (people per day, busiest hour and day).
app.get('/api/routes/popular', async (_req, res) => {
  res.json(getPopularRoutes(3));
});

// Trains a passenger can pick on a route, instead of typing any time.
app.get('/api/routes/times', async (req, res) => {
  const origin = String(req.query.origin || '').trim();
  const destination = String(req.query.destination || '').trim();
  if (!origin || !destination) {
    return res.status(400).json({ error: 'Origin and destination are required.' });
  }
  res.json(getRouteTimes(origin, destination));
});

app.get('/api/routes/check', async (req, res) => {
  try {
    const { origin_id, destination_id } = req.query;

    if (!origin_id || !destination_id) {
      return res.status(400).json({ error: 'Origin and destination Station IDs are required.' });
    }

    const db = await getDB();
    const route = await db.get(
      'SELECT id FROM Routes WHERE origin_station_id = ? AND destination_station_id = ?',
      [origin_id, destination_id]
    );

    if (route) {
      res.json({ available: true, routeId: route.id });
    } else {
      // Get suggestions - connected destinations for this origin
      const suggestions = await db.all(
        `SELECT s.id, s.name FROM Stations s
         INNER JOIN Routes r ON r.destination_station_id = s.id
         WHERE r.origin_station_id = ?
         ORDER BY s.name`,
        [origin_id]
      );
      res.json({ available: false, suggestions });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to verify route availability.' });
  }
});

app.get('/api/routes/from/:stationId', async (req, res) => {
  try {
    const { stationId } = req.params;
    const db = await getDB();
    const destinations = await db.all(
      `SELECT s.id, s.name FROM Stations s
       INNER JOIN Routes r ON r.destination_station_id = s.id
       WHERE r.origin_station_id = ?
       ORDER BY s.name`,
      [stationId]
    );
    res.json(destinations);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch connected routes.' });
  }
});

// ==========================================
// 3. ML PREDICTIONS ENGINE
// ==========================================

// Not /api/predict: on Vercel that address is the Python model itself, so calls
// to it would skip the saved predictions and the search history below.
app.post('/api/prediction', authenticateToken, async (req: any, res) => {
  try {
    const { origin, destination, date, time } = req.body;

    if (!origin || !destination || !date || !time) {
      return res.status(400).json({ error: 'Origin, Destination, Date, and Time are required.' });
    }

    const normalizedDate = normalizeDate(date);
    const prediction = await predictRidership(origin, destination, normalizedDate, time);

    const db = await getDB();
    const userId = req.user.role === 'guest' ? null : req.user.id;
    const resultSource = prediction.supported ? 'model' : (prediction.reason ?? 'unavailable');

    // Log the search (not verified training data) for analytics and future evaluation.
    // Anonymous/guest searches are allowed (user_id nullable).
    try {
      await db.run(
        `INSERT INTO RouteSearches (user_id, origin, destination, travel_date, travel_time, predicted_ridership, demand_level, route_available, search_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, origin, destination, normalizedDate, time, prediction.predictedRidership ?? null, prediction.demandLevel ?? null, prediction.supported, 'web']
      );
    } catch (e) {
      console.warn('RouteSearches insert skipped:', (e as any)?.message);
    }

    // Every displayed result lives here, separate from historical Ridership.
    // Searches without a prediction are stored with an empty number and level.
    try {
      await db.run(
        `INSERT INTO PredictionResults (user_id, origin, destination, travel_date, travel_time, predicted_ridership, demand_level, source, is_model_prediction, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          origin,
          destination,
          normalizedDate,
          time,
          prediction.predictedRidership,
          prediction.demandLevel,
          resultSource,
          prediction.supported,
          prediction.message ?? null,
        ]
      );
    } catch (e) {
      console.warn('PredictionResults insert skipped:', (e as any)?.message);
    }

    if (!prediction.supported) {
      return res.status(200).json({
        supported: false,
        isModelPrediction: false,
        origin,
        destination,
        date: formatDateDMY(normalizedDate),
        time,
        predictedRidership: null,
        demandLevel: null,
        reason: prediction.reason,
        message: prediction.message,
      });
    }

    res.json({
      supported: true,
      isModelPrediction: true,
      origin,
      destination,
      date: formatDateDMY(normalizedDate),
      time,
      predictedRidership: prediction.predictedRidership,
      demandLevel: prediction.demandLevel,
      confidenceStd: prediction.std
    });
  } catch (error: any) {
    console.error('Ml prediction error:', error);
    res.status(500).json({ error: 'Failed to execute machine learning model prediction.' });
  }
});

// ==========================================
// 4. SAVED TRIPS RESOURCE (CRUD)
// ==========================================

app.get('/api/saved-trips', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const db = await getDB();
    const trips = await db.all('SELECT * FROM SavedTrips WHERE user_id = ? ORDER BY created_at DESC', [req.user.id]);
    res.json(trips);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve saved trips.' });
  }
});

app.post('/api/saved-trips', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { origin, destination, date, time, predicted_ridership, demand_level, note } = req.body;

    if (!origin || !destination || !date || !time) {
      return res.status(400).json({ error: 'Required travel itinerary properties missing.' });
    }

    const db = await getDB();
    const result = await db.run(
      `INSERT INTO SavedTrips (user_id, origin, destination, travel_date, travel_time, predicted_ridership, demand_level, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, origin, destination, date, time, predicted_ridership || null, demand_level || null, note || '']
    );

    const saved = {
      id: result.lastID,
      user_id: req.user.id,
      origin,
      destination,
      travel_date: date,
      travel_time: time,
      predicted_ridership,
      demand_level,
      note
    };

    res.status(201).json(saved);
  } catch (error) {
    console.error('Save Trip Error:', error);
    res.status(500).json({ error: 'Failed to save travel itinerary.' });
  }
});

app.put('/api/saved-trips/:id', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { id } = req.params;
    const { travel_date, travel_time, note } = req.body;

    const db = await getDB();
    const trip = await db.get('SELECT user_id FROM SavedTrips WHERE id = ?', [id]);

    if (!trip) {
      return res.status(404).json({ error: 'Saved trip not found.' });
    }

    if (trip.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized operation.' });
    }

    await db.run(
      `UPDATE SavedTrips 
       SET travel_date = COALESCE(?, travel_date),
           travel_time = COALESCE(?, travel_time),
           note = COALESCE(?, note)
       WHERE id = ?`,
      [travel_date, travel_time, note, id]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Update trip error:', error);
    res.status(500).json({ error: 'Failed to update saved trip details.' });
  }
});

app.delete('/api/saved-trips/:id', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { id } = req.params;
    const db = await getDB();
    const trip = await db.get('SELECT user_id FROM SavedTrips WHERE id = ?', [id]);

    if (!trip) {
      return res.status(404).json({ error: 'Saved trip record not found.' });
    }

    if (trip.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized operation.' });
    }

    await db.run('DELETE FROM SavedTrips WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete saved trip.' });
  }
});

// ==========================================
// 5. CROWD FEEDBACK FLOW (CRUD)
// ==========================================

app.get('/api/feedback', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const db = await getDB();
    const allFeedback = await db.all(`
      SELECT f.*, u.full_name as author_name 
      FROM Feedback f 
      JOIN Users u ON f.user_id = u.id 
      ORDER BY f.created_at DESC
    `);
    res.json(allFeedback);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch crowd feedback logs.' });
  }
});

app.get('/api/feedback/history', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const db = await getDB();
    const history = await db.all('SELECT * FROM Feedback WHERE user_id = ? ORDER BY created_at DESC', [req.user.id]);
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve personal feedback histories.' });
  }
});

app.post('/api/feedback', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { origin, destination, date, crowd_level, comfort_rating, delay_reported, delay_minutes, comment } = req.body;

    if (!origin || !destination || !date || !crowd_level || !comfort_rating) {
      return res.status(400).json({ error: 'All essential feedback fields are required.' });
    }

    const db = await getDB();
    const result = await db.run(
      `INSERT INTO Feedback (user_id, origin, destination, travel_date, crowd_level, comfort_rating, delay_reported, delay_minutes, comment)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, origin, destination, date, crowd_level, comfort_rating, !!delay_reported, delay_minutes || 0, comment || '']
    );

    const created = {
      id: result.lastID,
      user_id: req.user.id,
      origin,
      destination,
      travel_date: date,
      crowd_level,
      comfort_rating,
      delay_reported,
      delay_minutes,
      comment
    };

    res.status(201).json(created);
  } catch (error) {
    console.error('Feedback insertion error:', error);
    res.status(500).json({ error: 'Failed to log feedback submission.' });
  }
});

app.put('/api/feedback/:id', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { id } = req.params;
    const { crowd_level, comfort_rating, delay_reported, delay_minutes, comment } = req.body;

    const db = await getDB();
    const item = await db.get('SELECT * FROM Feedback WHERE id = ?', [id]);

    if (!item) {
      return res.status(404).json({ error: 'Feedback record not found.' });
    }

    if (item.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized action.' });
    }

    await db.run(
      `UPDATE Feedback 
       SET crowd_level = COALESCE(?, crowd_level),
           comfort_rating = COALESCE(?, comfort_rating),
           delay_reported = COALESCE(?, delay_reported),
           delay_minutes = COALESCE(?, delay_minutes),
           comment = COALESCE(?, comment)
       WHERE id = ?`,
      [crowd_level, comfort_rating, !!delay_reported, delay_minutes, comment, id]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Feedback update error:', error);
    res.status(500).json({ error: 'Failed to update feedback logs.' });
  }
});

app.delete('/api/feedback/:id', authenticateToken, blockGuests, async (req: any, res) => {
  try {
    const { id } = req.params;
    const db = await getDB();
    const item = await db.get('SELECT user_id FROM Feedback WHERE id = ?', [id]);

    if (!item) {
      return res.status(404).json({ error: 'Feedback record not found.' });
    }

    if (item.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized.' });
    }

    await db.run('DELETE FROM Feedback WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete feedback entry.' });
  }
});

// ==========================================
// 6. HOLIDAYS & RECOMMENDATION ALGORITHMS
// ==========================================

// Holidays.date is stored in one of two shapes:
//   ISO       -> "2026-02-17"  (Google Calendar holiday sync)
//   day-first -> "17/02/2026"  (values typed into the admin holiday form)
// These helpers let every query work with both, and let responses always carry
// ISO dates so the client can safely do `new Date(holidayDate)`.
const HOLIDAY_ISO_DATE_SQL = `(CASE
  WHEN date ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN date
  ELSE SUBSTRING(date, 7, 4) || '-' || LPAD(SUBSTRING(date, 4, 2), 2, '0') || '-' || LPAD(SUBSTRING(date, 1, 2), 2, '0')
END)`;

function holidayYearWhere(year: number): string {
  return `(date LIKE '${year}-%' OR date LIKE '%/${year}')`;
}

function toIsoHolidayDate(value: string): string {
  const s = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dayFirst = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dayFirst) return `${dayFirst[3]}-${dayFirst[2].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`;
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? s : parsed.toISOString().split('T')[0];
}

// ==========================================
// GOOGLE CALENDAR HOLIDAY SYNC (read-only)
// ------------------------------------------
// Google publishes a public "Holidays in Malaysia" calendar. We read it with
// an API key when one works, or else from its public link, which needs no key
// (no OAuth, no user consent either way), and add the dates to the
// Holidays table, which stays the source of truth for the prediction model.
// The key only needs the Google Calendar API enabled; it is never sent to the
// browser. GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are NOT required.
// ==========================================
const GOOGLE_HOLIDAY_CALENDAR_ID =
  process.env.GOOGLE_HOLIDAY_CALENDAR_ID || 'en.malaysia#holiday@group.v.calendar.google.com';
const GOOGLE_HOLIDAY_SYNC_TTL_MS = 6 * 60 * 60 * 1000;
const googleHolidaySyncCache = new Map<number, { at: number; result: any }>();

function googleCalendarApiKey(): string {
  return firstRealValue(process.env.GOOGLE_CALENDAR_API_KEY, process.env.GOOGLE_API_KEY);
}

function cleanGoogleHolidayName(summary: unknown): string {
  return String(summary || '')
    .replace(/\s*\((?:regional|public|observed)[^)]*\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchGoogleHolidaysForYear(year: number, apiKey: string): Promise<any[]> {
  const events: any[] = [];
  let pageToken = '';
  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({
      key: apiKey,
      singleEvents: 'true',
      orderBy: 'startTime',
      timeMin: `${year}-01-01T00:00:00Z`,
      timeMax: `${year}-12-31T23:59:59Z`,
      maxResults: '250',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        GOOGLE_HOLIDAY_CALENDAR_ID
      )}/events?${params.toString()}`
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Google Calendar responded ${response.status}: ${detail.slice(0, 200)}`);
    }
    const data: any = await response.json();
    if (Array.isArray(data.items)) events.push(...data.items);
    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
  }
  return events;
}

/** The same calendar from its public iCalendar link. Event ids match the API's. */
async function fetchPublicGoogleHolidays(year: number): Promise<any[]> {
  const response = await fetch(
    `https://calendar.google.com/calendar/ical/${encodeURIComponent(GOOGLE_HOLIDAY_CALENDAR_ID)}/public/basic.ics`,
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!response.ok) throw new Error(`Google Calendar responded ${response.status}`);
  const text = (await response.text()).replace(/\r?\n[ \t]/g, '');
  return text
    .split('BEGIN:VEVENT')
    .slice(1)
    .map((block) => {
      const field = (name: string) => block.match(new RegExp(`^${name}[^:\\r\\n]*:(.*)$`, 'm'))?.[1].trim() ?? '';
      return {
        id: field('UID').replace(/@google\.com$/, ''),
        summary: field('SUMMARY').replace(/\\([,;\\])/g, '$1'),
        start: { date: field('DTSTART').replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3') },
      };
    })
    .filter((event) => event.start.date.startsWith(`${year}-`));
}

async function readGoogleHolidays(year: number): Promise<any[]> {
  const apiKey = googleCalendarApiKey();
  if (apiKey) {
    try {
      const events = await fetchGoogleHolidaysForYear(year, apiKey);
      if (events.length) return events;
    } catch (error) {
      console.warn('Google Calendar key failed, using the public link:', (error as any)?.message);
    }
  }
  return fetchPublicGoogleHolidays(year);
}

async function syncGoogleHolidays(year: number) {
  const events = await readGoogleHolidays(year);
  const db = await getDB();
  const rows = events.flatMap((event) => {
    const date = String(event?.start?.date || event?.start?.dateTime || '').slice(0, 10);
    const name = cleanGoogleHolidayName(event?.summary);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name) return [];
    return [[name, date, `google:${event?.id || `${date}:${name}`}`]];
  });

  // One statement for the whole year: all of it is saved, or none of it.
  // Holidays already in the table are left as they are.
  const added = rows.length
    ? await db.all(
        `INSERT INTO Holidays (name, date, country, state, source, external_uid)
         VALUES ${rows.map(() => "(?, ?, 'Malaysia', 'ALL', 'google', ?)").join(', ')}
         ON CONFLICT DO NOTHING RETURNING id`,
        rows.flat()
      )
    : [];

  return {
    year,
    fetched: events.length,
    created: added.length,
    skipped: events.length - added.length,
    calendarId: GOOGLE_HOLIDAY_CALENDAR_ID,
  };
}

// Best-effort automatic sync: when the year's rows have never been imported,
// pull them the first time the holiday list is requested. The in-memory TTL keeps it to one attempt per instance.
async function ensureGoogleHolidaysSynced(year: number): Promise<void> {
  const cached = googleHolidaySyncCache.get(year);
  if (cached && Date.now() - cached.at < GOOGLE_HOLIDAY_SYNC_TTL_MS) return;

  try {
    const db = await getDB();
    const existing = await db.get(
      "SELECT COUNT(*) AS count FROM Holidays WHERE source = 'google' AND date LIKE ?",
      [`${year}-%`]
    );
    if (Number(existing?.count) > 0) {
      googleHolidaySyncCache.set(year, { at: Date.now(), result: { already: true } });
      return;
    }
    const result = await syncGoogleHolidays(year);
    googleHolidaySyncCache.set(year, { at: Date.now(), result });
  } catch (error) {
    console.warn('Automatic Google holiday sync skipped:', (error as any)?.message);
    googleHolidaySyncCache.set(year, { at: Date.now(), result: { error: true } });
  }
}

const withIsoDates = (rows: any[]) => rows.map((h) => ({ ...h, date: toIsoHolidayDate(h.date) }));

/** This year's holidays, plus next year's from December. */
async function ensureShownHolidaysSynced(): Promise<void> {
  const years = new Set([Number(malaysiaToday().slice(0, 4)), holidayYear()]);
  await Promise.all([...years].map(ensureGoogleHolidaysSynced));
}

app.get('/api/holidays', async (req, res) => {
  try {
    await ensureShownHolidaysSynced();
    const db = await getDB();
    const today = malaysiaToday();
    const thisYear = Number(today.slice(0, 4));

    // Optional state filter: national holidays ('ALL') plus anything recorded
    // for that state. Google's public calendar supplies national holidays;
    // state-level rows remain admin-managed.
    const stateFilter = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const stateClause = stateFilter ? "AND (state = 'ALL' OR state = ?)" : '';
    const stateParams = stateFilter ? [stateFilter] : [];
    const inYear = (year: number) => db.all(
      `SELECT * FROM Holidays WHERE country = 'Malaysia' AND ${holidayYearWhere(year)} ${stateClause}
       ORDER BY ${HOLIDAY_ISO_DATE_SQL} ASC`,
      stateParams
    );

    if (req.query.all === 'true') {
      res.json(withIsoDates(await db.all(`SELECT * FROM Holidays ORDER BY ${HOLIDAY_ISO_DATE_SQL} ASC`)));
    } else if (req.query.scope === 'year') {
      // Next year's list from December. If it is not available yet, keep showing this year.
      const list = await inYear(holidayYear());
      res.json(withIsoDates(list.length ? list : await inYear(thisYear)));
    } else {
      // Upcoming: today onwards, including the start of next year.
      const list = withIsoDates([...await inYear(thisYear), ...await inYear(thisYear + 1)]);
      res.json(list.filter((h) => h.date >= today));
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to query holidays.' });
  }
});

// Public iCalendar feed for the Holidays table. Malaysian holiday data has to
// live in SQL (the prediction engine reads it for the `is_holiday` feature and
// the dashboard lists it), but Google Calendar can subscribe to this feed so
// the same rows appear on a phone calendar without any OAuth setup.
function escapeIcsText(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function nextIsoDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split('T')[0];
}

app.get('/api/holidays.ics', async (req, res) => {
  try {
    const db = await getDB();
    const year = parseInt(String(req.query.year || ''), 10);
    const stateFilter = typeof req.query.state === 'string' ? req.query.state.trim() : '';

    const where: string[] = ["country = 'Malaysia'"];
    const params: any[] = [];
    if (Number.isFinite(year)) where.push(holidayYearWhere(year));
    if (stateFilter) {
      where.push("(state = 'ALL' OR state = ?)");
      params.push(stateFilter);
    }

    const rows = await db.all(
      `SELECT * FROM Holidays WHERE ${where.join(' AND ')} ORDER BY ${HOLIDAY_ISO_DATE_SQL} ASC`,
      params
    );

    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ETS Rider Predict System//Holidays//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText('ETS Rider - Malaysian Holidays')}`,
      'X-WR-TIMEZONE:Asia/Kuala_Lumpur',
    ];

    for (const h of rows) {
      const start = toIsoHolidayDate(h.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
      const details = [h.state && h.state !== 'ALL' ? `State: ${h.state}` : 'National holiday', h.source ? `Source: ${h.source}` : '']
        .filter(Boolean)
        .join(' | ');
      lines.push(
        'BEGIN:VEVENT',
        `UID:ets-holiday-${h.id}@ets-rider-predict`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${start.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${nextIsoDate(start).replace(/-/g, '')}`,
        `SUMMARY:${escapeIcsText(h.name)}`,
        `DESCRIPTION:${escapeIcsText(details)}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="ets-holidays.ics"');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(lines.join('\r\n') + '\r\n');
  } catch (error) {
    console.error('Holiday feed error:', error);
    res.status(500).send('Failed to generate the holiday calendar feed.');
  }
});

app.get('/api/recommendations', authenticateToken, async (req: any, res) => {
  try {
    const db = await getDB();
    await ensureShownHolidaysSynced();
    const todayIso = malaysiaToday();
    const curYear = Number(todayIso.slice(0, 4));
    // Upcoming holidays only (today onwards): past events get no travel advice.
    // This year plus the start of next year so December still shows January.
    const holidays = await db.all(
      `SELECT * FROM Holidays
        WHERE country = 'Malaysia'
          AND (${holidayYearWhere(curYear)} OR ${holidayYearWhere(curYear + 1)})
          AND ${HOLIDAY_ISO_DATE_SQL} >= ?
       ORDER BY ${HOLIDAY_ISO_DATE_SQL} ASC
       LIMIT 8`,
      [todayIso]
    );

    let origin = 'Butterworth';
    let destination = 'KL Sentral';

    // Guests have no saved trips — use the default popular route
    if (req.user.role !== 'guest') {
      const savedRoutes = await db.all(
        'SELECT origin, destination, COUNT(*) as qty FROM SavedTrips WHERE user_id = ? GROUP BY origin, destination ORDER BY qty DESC LIMIT 1',
        [req.user.id]
      );

      if (savedRoutes && savedRoutes.length > 0) {
        origin = savedRoutes[0].origin;
        destination = savedRoutes[0].destination;
      }
    }

    const recommendations = [];
    // Use the route's busiest real train hour; the old fixed 17:00 had no train
    // on some routes.
    const adviceTime = `${getBusiestTime(origin, destination) ?? '17:00'}:00`;

    for (const h of holidays) {
      const holidayIsoDate = toIsoHolidayDate(h.date);
      const pred = await predictRidership(origin, destination, holidayIsoDate, adviceTime);
      recommendations.push({
        holidayId: h.id,
        holidayName: h.name,
        holidayDate: holidayIsoDate,
        origin,
        destination,
        predictedRidership: pred.predictedRidership,
        demandLevel: pred.demandLevel,
        isModelPrediction: pred.supported,
        predictionSource: pred.supported ? 'model' : pred.reason,
      });
    }

    res.json(recommendations);
  } catch (error) {
    console.error('Recommendation fetch error:', error);
    res.status(500).json({ error: 'Failed to generate travel recommendations.' });
  }
});

// ==========================================
// 7. OPERATOR ANALYTICS & REPORTS (CRUD)
// ==========================================

// Real past passengers for one month: by boarding state and by departure hour.
// Without a month it uses the newest one with at least a week of data.
app.get('/api/operator/analytics', authenticateToken, async (req: any, res) => {
  try {
    const db = await getDB();
    const available = (await db.all(`
      SELECT CAST(SPLIT_PART(date, '/', 2) AS INTEGER) AS month,
             CAST(SPLIT_PART(date, '/', 3) AS INTEGER) AS year,
             COUNT(DISTINCT CAST(SPLIT_PART(date, '/', 1) AS INTEGER)) AS days
      FROM Ridership
      WHERE date ~ '^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}$'
      GROUP BY 1, 2
      ORDER BY 2 DESC, 1 DESC
    `)).map((r: any) => ({ month: Number(r.month), year: Number(r.year), days: Number(r.days) }));

    if (!available.length) return res.json({ month: null, year: null, available: [], byState: [], byHour: [] });

    const newest = available.find((a) => a.days >= 7) ?? available[0];
    const month = parseInt(String(req.query.month ?? ''), 10) || newest.month;
    const year = parseInt(String(req.query.year ?? ''), 10) || newest.year;
    const period = [`%/${month}/${year}`, `%/${String(month).padStart(2, '0')}/${year}`];

    const [origins, hours, stations] = await Promise.all([
      db.all('SELECT origin, SUM(ridership_count) AS total FROM Ridership WHERE date LIKE ? OR date LIKE ? GROUP BY origin', period),
      db.all(
        `SELECT CAST(SPLIT_PART(time, ':', 1) AS INTEGER) AS hour, SUM(ridership_count) AS total
         FROM Ridership
         WHERE (date LIKE ? OR date LIKE ?) AND time ~ '^[0-9]{1,2}:'
         GROUP BY 1 ORDER BY 1`,
        period
      ),
      db.all('SELECT name, state FROM Stations'),
    ]);

    // The historical data spells a few stations differently from the station list.
    const stateOf = new Map<string, string>(stations.map((s: any) => [toDatasetStation(s.name), s.state]));
    const totals = new Map<string, number>();
    for (const row of origins) {
      const state = stateOf.get(toDatasetStation(row.origin)) || 'Other';
      totals.set(state, (totals.get(state) ?? 0) + Number(row.total));
    }

    res.json({
      month,
      year,
      available,
      byState: [...totals].map(([state, ridership]) => ({ state, ridership })).sort((a, b) => b.ridership - a.ridership),
      byHour: hours.map((r: any) => ({ hour: Number(r.hour), passengers: Number(r.total) })),
    });
  } catch (error) {
    console.error('Failed to compile analytical trends:', error);
    res.status(500).json({ error: 'Failed to compile analytical trends.' });
  }
});

app.get('/api/operator/reports', authenticateToken, async (req: any, res) => {
  try {
    const db = await getDB();
    const reports = await db.all(`
      SELECT r.*, u.full_name as operator_name 
      FROM Reports r
      JOIN Users u ON r.operator_id = u.id 
      ORDER BY r.generated_at DESC
    `);
    res.json(reports);
  } catch (error) {
    res.status(500).json({ error: 'Failed to access generated analytics reports.' });
  }
});

app.post('/api/operator/reports', authenticateToken, async (req: any, res) => {
  try {
    const { month, year, report_data } = req.body;

    if (!month || !year || !report_data) {
      return res.status(400).json({ error: 'Month, Year, and Report Data payload are required.' });
    }

    const db = await getDB();

    const existingReport = await db.get(
      'SELECT id FROM Reports WHERE operator_id = ? AND month = ? AND year = ?',
      [req.user.id, month, year]
    );

    if (existingReport) {
      await db.run(
        'UPDATE Reports SET report_data = ?, generated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [JSON.stringify(report_data), existingReport.id]
      );
    } else {
      await db.run(
        'INSERT INTO Reports (operator_id, month, year, report_data) VALUES (?, ?, ?, ?)',
        [req.user.id, month, year, JSON.stringify(report_data)]
      );
    }

    res.status(201).json({ success: true, message: 'Report generated and committed to Database.' });
  } catch (error) {
    console.error('Report generation error:', error);
    res.status(500).json({ error: 'Failed to save generated analytics report.' });
  }
});

app.delete('/api/operator/reports/:id', authenticateToken, async (req: any, res) => {
  try {
    const { id } = req.params;
    const db = await getDB();
    
    const report = await db.get('SELECT operator_id FROM Reports WHERE id = ?', [id]);
    if (!report) {
      return res.status(404).json({ error: 'Report not found.' });
    }

    // Only creator or admin can delete
    if (report.operator_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized.' });
    }

    await db.run('DELETE FROM Reports WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete report.' });
  }
});

// ==========================================
// 8. ADMINISTRATIVE CONTROLLERS (CRUD)
// ==========================================

// MANAGE USERS CRUD
app.get('/api/admin/users', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const db = await getDB();
    const users = await db.all("SELECT id, full_name, username, role, status, created_at FROM Users ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'operator' THEN 1 ELSE 2 END, created_at DESC");
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Failed to query operational users database.' });
  }
});

app.post('/api/admin/users', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { full_name, username, password, role } = req.body;
    if (!full_name || !username || !password || !role) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    const db = await getDB();
    const existing = await db.get('SELECT id FROM Users WHERE username = ?', [username.toLowerCase().trim()]);
    if (existing) {
      return res.status(400).json({ error: 'Username already registered.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const status = role === 'operator' ? 'pending' : 'active';
    const result = await db.run(
      'INSERT INTO Users (full_name, username, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
      [full_name, username.toLowerCase().trim(), hash, role, status]
    );

    res.status(201).json({ id: result.lastID, full_name, username, role, status });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save user.' });
  }
});

app.put('/api/admin/users/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const { role, status } = req.body;

    const db = await getDB();
    await db.run(
      'UPDATE Users SET role = COALESCE(?, role), status = COALESCE(?, status) WHERE id = ?',
      [role, status, id]
    );

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user parameters.' });
  }
});

app.delete('/api/admin/users/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const db = await getDB();
    
    // Safety check: Don't let admin delete themselves
    if (parseInt(id, 10) === req.user.id) {
      return res.status(400).json({ error: 'You cannot self-suspend or delete your active session account.' });
    }

    // Actually delete the user
    const result = await db.get('DELETE FROM Users WHERE id = ? RETURNING id', [id]);
    if (!result) {
      return res.status(404).json({ error: 'User not found.' });
    }
    res.json({ success: true, message: 'User deleted.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to suspend user session.' });
  }
});

// MONITOR SYSTEM USAGE
app.get('/api/admin/system-usage', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const db = await getDB();

    // 1. Count users by role (dynamic - matches whatever roles exist)
    const userRoles = await db.all('SELECT role, COUNT(*) as c FROM Users GROUP BY role');
    const userCounts: Record<string, number> = {};
    for (const r of userRoles) userCounts[r.role] = r.c;

    // 2. Stations grouped by state
    const stationsByState = await db.all('SELECT state, COUNT(*) as count FROM Stations GROUP BY state ORDER BY state');

    // 3. What users asked the system to predict (never the historical Ridership
    //    rows). created_at is stored in UTC; days are counted in Malaysia time.
    let topRoutes: { origin: string; destination: string; volume: number; demandLevel: string | null }[] | null = null;
    let dailyPredictions: { date: string; low: number; medium: number; high: number; veryHigh: number; none: number }[] | null = null;
    try {
      const routes = await db.all(`
        SELECT origin, destination, COUNT(*) AS volume, AVG(predicted_ridership) AS avg_predicted
        FROM PredictionResults
        GROUP BY origin, destination
        ORDER BY volume DESC, origin, destination
        LIMIT 5
      `);
      topRoutes = routes.map((r: any) => {
        const avg = r.avg_predicted === null ? null : Number(r.avg_predicted);
        const demandLevel = avg === null ? null : avg <= 50 ? 'Low' : avg <= 100 ? 'Medium' : avg <= 250 ? 'High' : 'Very High';
        return { origin: r.origin, destination: r.destination, volume: Number(r.volume), demandLevel };
      });

      const MYT_MS = 8 * 60 * 60 * 1000;
      const DAY_MS = 24 * 60 * 60 * 1000;
      const days = Array.from({ length: 14 }, (_, i) =>
        new Date(Date.now() + MYT_MS - (13 - i) * DAY_MS).toISOString().slice(0, 10)
      );
      const counts = await db.all(
        `SELECT TO_CHAR(created_at + INTERVAL '8 hours', 'YYYY-MM-DD') AS day, demand_level, COUNT(*) AS total
         FROM PredictionResults
         WHERE created_at + INTERVAL '8 hours' >= ?::timestamp
         GROUP BY 1, 2`,
        [days[0]]
      );
      const keys: Record<string, 'low' | 'medium' | 'high' | 'veryHigh'> = {
        Low: 'low', Medium: 'medium', High: 'high', 'Very High': 'veryHigh',
      };
      dailyPredictions = days.map((date) => {
        const row = { date, low: 0, medium: 0, high: 0, veryHigh: 0, none: 0 };
        for (const c of counts) if (c.day === date) row[keys[c.demand_level] ?? 'none'] += Number(c.total);
        return row;
      });
    } catch (e) {
      console.warn('Prediction usage unavailable:', (e as any)?.message);
    }

    res.json({
      userCounts,
      stationsByState,
      topRoutes,
      dailyPredictions
    });
  } catch (error) {
    console.error('System Usage log fetch error:', error);
    res.status(500).json({ error: 'Failed to load system metrics.' });
  }
});

// OPERATOR APPROVAL (ADMIN)
app.get('/api/admin/operators', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const db = await getDB();
    const operators = await db.all(
      "SELECT id, full_name, username, status, created_at FROM Users WHERE role = 'operator' ORDER BY created_at DESC"
    );
    res.json(operators);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch operators.' });
  }
});

app.post('/api/admin/operators/:id/approve', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const db = await getDB();
    await db.run("UPDATE Users SET status = 'approved' WHERE id = ? AND role = 'operator'", [id]);
    res.json({ success: true, message: 'Operator approved.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to approve operator.' });
  }
});

app.post('/api/admin/operators/:id/reject', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const db = await getDB();
    await db.run("UPDATE Users SET status = 'rejected' WHERE id = ? AND role = 'operator'", [id]);
    res.json({ success: true, message: 'Operator rejected.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reject operator.' });
  }
});

// STATION MANAGEMENT (ADMIN)
app.post('/api/stations', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { name, state } = req.body;
    if (!name || !state) return res.status(400).json({ error: 'Name and state are required.' });
    const db = await getDB();
    const result = await db.run('INSERT INTO Stations (name, state) VALUES (?, ?)', [name.trim(), state]);
    res.status(201).json({ id: result.lastID, name: name.trim(), state });
  } catch (error: any) {
    if (error.message?.includes('UNIQUE')) return res.status(400).json({ error: 'Station name already exists.' });
    res.status(500).json({ error: 'Failed to add station.' });
  }
});

app.put('/api/stations/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const { name, state } = req.body;
    const db = await getDB();
    await db.run(
      'UPDATE Stations SET name = COALESCE(?, name), state = COALESCE(?, state) WHERE id = ?',
      [name, state, id]
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update station.' });
  }
});

app.delete('/api/stations/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const db = await getDB();
    await db.run('DELETE FROM Stations WHERE id = ?', [id]);
    await db.run('DELETE FROM Routes WHERE origin_station_id = ? OR destination_station_id = ?', [id, id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete station.' });
  }
});

// ROUTE CONNECTIONS MANAGEMENT (ADMIN)
app.get('/api/routes/admin', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const db = await getDB();
    const connections = await db.all(`
      SELECT rc.id, rc.origin_station_id, rc.destination_station_id,
        os.name as origin_name, ds.name as destination_name
      FROM Routes rc
      JOIN Stations os ON rc.origin_station_id = os.id
      JOIN Stations ds ON rc.destination_station_id = ds.id
      ORDER BY os.name
    `);
    res.json(connections);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch routes.' });
  }
});

app.post('/api/routes/admin', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { origin_station_id, destination_station_id } = req.body;
    if (!origin_station_id || !destination_station_id) {
      return res.status(400).json({ error: 'Origin and destination station IDs are required.' });
    }
    const db = await getDB();
    const result = await db.run(
      'INSERT INTO Routes (origin_station_id, destination_station_id) VALUES (?, ?)',
      [origin_station_id, destination_station_id]
    );
    // Also insert reverse for bidirectional routing
    await db.run(
      'INSERT INTO Routes (origin_station_id, destination_station_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [destination_station_id, origin_station_id]
    );
    res.status(201).json({ id: result.lastID, origin_station_id, destination_station_id });
  } catch (error: any) {
    if (error.message?.includes('UNIQUE')) return res.status(400).json({ error: 'Route already exists.' });
    res.status(500).json({ error: 'Failed to add route.' });
  }
});

app.put('/api/routes/admin/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const { origin_station_id, destination_station_id } = req.body;
    const db = await getDB();
    await db.run(
      'UPDATE Routes SET origin_station_id = ?, destination_station_id = ? WHERE id = ?',
      [origin_station_id, destination_station_id, id]
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update route.' });
  }
});

app.delete('/api/routes/admin/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const db = await getDB();
    const route = await db.get(
      'SELECT origin_station_id, destination_station_id FROM Routes WHERE id = ?', [id]
    );
    await db.run('DELETE FROM Routes WHERE id = ?', [id]);
    // Also delete reverse direction
    if (route) {
      await db.run(
        'DELETE FROM Routes WHERE origin_station_id = ? AND destination_station_id = ?',
        [route.destination_station_id, route.origin_station_id]
      );
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete route.' });
  }
});

// OPERATOR CSV DOWNLOAD
app.get('/api/operator/report-months', authenticateToken, async (req: any, res) => {
  try {
    const db = await getDB();
    const rows = await db.all(`
      SELECT DISTINCT
        CAST(SPLIT_PART(date, '/', 2) AS INTEGER) as month,
        CAST(SPLIT_PART(date, '/', 3) AS INTEGER) as year
      FROM Ridership
      WHERE date LIKE '%/%/____'
      ORDER BY year DESC, month DESC
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch report months.' });
  }
});

app.get('/api/debug/dates', async (req: any, res) => {
  try {
    const db = await getDB();
    const rows = await db.all("SELECT DISTINCT date FROM Ridership ORDER BY date LIMIT 50", []);
    const count = await db.all("SELECT COUNT(*) as c FROM Ridership", []);
    res.json({ totalRows: count[0]?.c, sampleDates: rows.map(r => r.date) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/operator/report-csv', authenticateToken, async (req: any, res) => {
  try {
    const { month, year } = req.query;
    if (!month || !year) {
      return res.status(400).json({ error: 'Month and year are required.' });
    }

    const db = await getDB();
    const m = parseInt(month as string, 10);
    const y = parseInt(year as string, 10);
    const monStr = m < 10 ? '0' + m : String(m);

    const rows = await db.all(
      `SELECT origin, destination, COUNT(*) as total_trips, SUM(ridership_count) as total_ridership
       FROM Ridership
       WHERE date LIKE ? OR date LIKE ?
       GROUP BY origin, destination
       ORDER BY origin ASC, destination ASC`,
      [`%/${m}/${y}`, `%/${monStr}/${y}`]
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=ridership_report_${y}_${m}.csv`);

    let csv = '"Origin","Destination","Total Trips","Total Ridership"\n';
    for (const row of rows) {
      csv += `"${row.origin}","${row.destination}",${row.total_trips},${row.total_ridership}\n`;
    }

    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate report.' });
  }
});

app.get('/api/operator/reports/download', authenticateToken, async (req: any, res) => {
  try {
    const { year, month } = req.query;
    if (!year || !month) {
      return res.status(400).json({ error: 'Year and month are required.' });
    }

    const db = await getDB();
    const m = parseInt(month as string, 10);
    const y = parseInt(year as string, 10);
    const monStr = m < 10 ? '0' + m : String(m);

    const rows = await db.all(
      `SELECT origin, destination, COUNT(*) as total_trips, SUM(ridership_count) as total_ridership
       FROM Ridership
       WHERE date LIKE ? OR date LIKE ?
       GROUP BY origin, destination
       ORDER BY origin ASC, destination ASC`,
      [`%/${m}/${y}`, `%/${monStr}/${y}`]
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=ridership_report_${y}_${m}.csv`);

    let csv = '"Origin","Destination","Total Trips","Total Ridership"\n';
    for (const row of rows) {
      csv += `"${row.origin}","${row.destination}",${row.total_trips},${row.total_ridership}\n`;
    }

    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate report.' });
  }
});

// USER LANGUAGE PREFERENCE
app.put('/api/user/language', authenticateToken, async (req: any, res) => {
  try {
    const { language } = req.body;
    if (!['en', 'ms'].includes(language)) {
      return res.status(400).json({ error: 'Invalid language. Supported: en, ms' });
    }
    const db = await getDB();
    await db.run('UPDATE Users SET language = ? WHERE id = ?', [language, req.user.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update language preference.' });
  }
});

// HOLIDAY CONTROLS (CRUD)
app.post('/api/admin/holidays', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { name, date } = req.body;
    if (!name || !date) return res.status(400).json({ error: 'Holiday Name and Date are required.' });

    const db = await getDB();
    const normalized = normalizeDate(date);
    const result = await db.run(
      'INSERT INTO Holidays (name, date, country) VALUES (?, ?, ?)',
      [name, normalized, 'Malaysia']
    );

    res.status(201).json({ id: result.lastID, name, date: normalized, country: 'Malaysia' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to record custom holiday.' });
  }
});

app.put('/api/admin/holidays/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const { name, date } = req.body;

    const db = await getDB();
    await db.run(
      'UPDATE Holidays SET name = COALESCE(?, name), date = COALESCE(?, date) WHERE id = ?',
      [name, date ? normalizeDate(date) : null, id]
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update holiday properties.' });
  }
});

app.delete('/api/admin/holidays/:id', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const { id } = req.params;
    const db = await getDB();
    await db.run('DELETE FROM Holidays WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to erase holiday event.' });
  }
});

// ==========================================
// ML ADMIN ACTIONS
// ------------------------------------------
// With GITHUB_TRAINING_TOKEN set, uploads are saved on GitHub and the model is
// trained there (src/lib/githubTraining.ts). Without it they use this
// computer's files, which is not possible on Vercel (read-only filesystem).
// ==========================================
const isHosted = () => Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

function hostedMlDisabled(res: any): boolean {
  if (!isHosted()) return false;
  res.status(501).json({
    error:
      'This is not available on the website. ' +
      'For upload and retraining, connect GitHub first: add GITHUB_TRAINING_TOKEN in the Vercel settings.',
    error_bm:
      'Fungsi ini tidak tersedia di laman web. ' +
      'Untuk muat naik dan latihan semula, sambungkan GitHub dahulu: tambah GITHUB_TRAINING_TOKEN dalam tetapan Vercel.',
  });
  return true;
}

const upload = multer({ storage: multer.memoryStorage() });
const DATASET_META_PATH = path.resolve(process.cwd(), 'dataset_meta.json');

// Everything the model can train on: yearly files plus admin uploads.
async function listDataFiles(): Promise<TrainingFile[]> {
  if (isGithubConnected() || isHosted()) return getTrainingFiles();
  const uploads = new Set(listUploadedDatasets());
  return listTrainingDatasets().map((name) => ({
    name,
    rows: Math.max(0, fs.readFileSync(path.resolve(DATASET_DIR, name), 'utf8').trim().split('\n').length - 1),
    used: false,
    waiting: uploads.has(name),
  }));
}

app.get('/api/admin/dataset', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const files = await listDataFiles();
    // Upload and retraining on the website need the GitHub token.
    res.json({ exists: files.length > 0, files, connected: isGithubConnected() || !isHosted() });
  } catch (error: any) { res.status(502).json({ error: error.message || 'Failed to read the dataset files.' }); }
});

/** YYYY-MM-DD, or day-first D/M/YYYY and D-M-YYYY, to YYYY-MM-DD. */
function uploadDateToIso(text: string): string | null {
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dayFirst = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const parts = iso ? [iso[1], iso[2], iso[3]] : dayFirst ? [dayFirst[3], dayFirst[2], dayFirst[1]] : null;
  if (!parts) return null;
  const result = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  const parsed = new Date(`${result}T00:00:00Z`);
  return !isNaN(parsed.getTime()) && parsed.toISOString().startsWith(result) ? result : null;
}

app.post('/api/admin/dataset/upload', authenticateToken, upload.single('csv'), async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (!isGithubConnected() && hostedMlDisabled(res)) return;
  try {
    if (!req.file) return res.status(400).json({ error: 'No CSV file uploaded.' });
    // The page compresses the file, because Vercel accepts at most 4.5 MB.
    const sent: Buffer = req.file.buffer;
    const isGzip = sent[0] === 0x1f && sent[1] === 0x8b;
    const text = (isGzip ? gunzipSync(sent, { maxOutputLength: 200 * 1024 * 1024 }) : sent).toString('utf8');
    const lines = text.replace(/^\uFEFF/, '').trim().split('\n');
    if (lines.length < 2) { return res.status(400).json({ error: 'CSV must have a header row and at least one data row.' }); }

    const header = lines[0].split(',').map((h: string) => h.trim().replace(/^"|"$/g, '').toLowerCase());
    const expected = ['date', 'time', 'origin', 'destination', 'ridership_count'];
    const altExpected = ['date', 'time', 'origin', 'destination', 'ridership'];
    const headerOk = expected.every((h, i) => header[i] === h) || altExpected.every((h, i) => header[i] === h);
    if (!headerOk) {
      return res.status(400).json({ error: 'CSV header must be: date,time,origin,destination,ridership_count' });
    }

    const dataLines = lines.slice(1);
    let validRows = 0;
    let rejectedRows = 0;
    const seen = new Set<string>();
    const validRowsArr: string[] = [];
    for (const line of dataLines) {
      if (!line.trim()) continue;
      const parts = line.split(',').map((p) => p.trim().replace(/^"|"$/g, ''));
      if (parts.length < 5) { rejectedRows++; continue; }
      const date = uploadDateToIso(parts[0]);
      const time = parts[1].match(/^(\d{1,2}):\d{2}/);
      const origin = toDatasetStation(parts[2]);
      const destination = toDatasetStation(parts[3]);
      const count = Number(parts[4]);
      if (!date || !time || Number(time[1]) > 23 || !origin || !destination) { rejectedRows++; continue; }
      if (parts[4] === '' || !Number.isInteger(count) || count < 0) { rejectedRows++; continue; }
      const hour = `${time[1].padStart(2, '0')}:00`;
      const key = `${date}|${hour}|${origin}|${destination}`;
      if (seen.has(key)) { rejectedRows++; continue; }
      seen.add(key);
      validRowsArr.push(`${date},${hour},${origin},${destination},${count}`);
      validRows++;
    }

    if (validRows === 0) {
      return res.status(400).json({ error: 'No usable rows found. Dates must look like 2026-10-01 or 1/10/2026, and times like 08:00.' });
    }
    // Only checked rows are saved, so a bad row can never reach the model.
    const content = ['date,time,origin,destination,ridership_count', ...validRowsArr].join('\n') + '\n';

    const totalRows = dataLines.filter((l: string) => l.trim()).length;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    let fileName = `ets_historical_${timestamp}.csv`;

    if (isGithubConnected()) {
      fileName = await saveUpload(content, [...new Set(validRowsArr.map((l) => l.slice(0, 4)))].sort());
    } else {
      const trainDir = DATASET_DIR;
      const historicalDir = path.resolve(process.cwd(), 'historical');
      if (!fs.existsSync(historicalDir)) fs.mkdirSync(historicalDir, { recursive: true });
      if (!fs.existsSync(trainDir)) fs.mkdirSync(trainDir, { recursive: true });

      fs.writeFileSync(path.resolve(trainDir, fileName), content, 'utf8');
      fs.writeFileSync(path.resolve(historicalDir, fileName), content, 'utf8');
    }

    const checksum = createHash('sha256').update(content).digest('hex');

    const db = await getDB();
    const dateVals = validRowsArr.map((l: string) => l.split(',')[0].trim());
    const sourceStart = dateVals.length ? dateVals.reduce((a: string, b: string) => (a < b ? a : b)) : null;
    const sourceEnd = dateVals.length ? dateVals.reduce((a: string, b: string) => (a > b ? a : b)) : null;

    let versionId: number | null = null;
    try {
      const r = await db.run(
        `INSERT INTO DatasetVersions (file_name, original_file_name, uploaded_by, row_count, valid_rows, rejected_rows, status, source_period_start, source_period_end, checksum, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'validated', ?, ?, ?, ?)`,
        [fileName, req.file.originalname?.replace(/\.gz$/, '') || fileName, req.user.id, totalRows, validRows, rejectedRows, sourceStart, sourceEnd, checksum, 'Uploaded via admin dashboard.']
      );
      versionId = r.lastID ?? null;
    } catch (e) {
      console.warn('DatasetVersions insert failed (table may not exist yet):', (e as any)?.message);
    }

    const meta = { fileName, uploadDate: new Date().toISOString(), rowCount: totalRows, validRows, rejectedRows, versionId };
    if (!isGithubConnected()) fs.writeFileSync(DATASET_META_PATH, JSON.stringify(meta, null, 2));

    res.json({ success: true, fileName, totalRows, validRows, rejectedRows, versionId, checksum });
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to upload dataset.' }); }
});

app.post('/api/admin/dataset/clear', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (!isGithubConnected() && hostedMlDisabled(res)) return;
  try {
    if (isGithubConnected()) {
      return res.json({ success: true, removed: await removeUploads(), message: 'Uploaded files removed.' });
    }
    // Only admin uploads are removed. The original yearly files (ets_YYYY.csv)
    // stay, and historical/ keeps a backup copy of every upload.
    const trainDir = DATASET_DIR;
    const uploads = listUploadedDatasets();
    uploads.forEach(f => fs.unlinkSync(path.resolve(trainDir, f)));
    if (fs.existsSync(DATASET_META_PATH)) fs.unlinkSync(DATASET_META_PATH);
    res.json({ success: true, removed: uploads.length, message: 'Uploaded files removed.' });
  } catch { res.status(500).json({ error: 'Failed to clear dataset.' }); }
});

app.get('/api/admin/dataset/preview', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    let content: string | null;
    if (isGithubConnected()) {
      content = await getPreviewText();
    } else {
      const [first] = listTrainingDatasets();
      content = first ? fs.readFileSync(path.resolve(DATASET_DIR, first), 'utf8') : null;
    }
    if (!content) return res.json({ exists: false, rows: [], headers: [] });
    const lines = content.trim().split('\n');
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const dataRows = lines.slice(1, 51).map(line => {
      const vals = line.split(',').map(v => v.trim().replace(/^"|"$/g, ''));
      const row: Record<string, string> = {};
      headers.forEach((h, i) => { row[h] = vals[i] || ''; });
      return row;
    });
    res.json({ exists: true, headers, rows: dataRows });
  } catch { res.status(500).json({ error: 'Failed to preview dataset.' }); }
});



// MODEL MANAGEMENT
app.get('/api/admin/model', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    // Newest scores from GitHub; the file in this deployment is the backup.
    const latest = isGithubConnected() ? await getGithubMetrics().catch(() => null) : null;
    res.json(latest ?? getModelMetrics());
  } catch (error) {
    res.status(500).json({ error: 'Failed to access model accuracy records.' });
  }
});

// Body: { files: ['ets_2026.csv', ...] }. Without it, every file is used.
app.post('/api/admin/model/retrain', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (!isGithubConnected() && hostedMlDisabled(res)) return;
  try {
    const available = (await listDataFiles()).map((f) => f.name);
    if (!available.length) return res.status(400).json({ error: 'No training dataset found. Upload a CSV file first.' });
    const files: unknown = req.body?.files ?? available;
    if (!Array.isArray(files) || !files.length || !files.every((f) => available.includes(f))) {
      return res.status(400).json({ error: 'Choose at least one file from the list. Refresh the page if a file is missing.' });
    }
    if (isGithubConnected()) {
      if (!(await startGithubTraining(files))) return res.status(409).json({ error: 'Training already in progress.' });
    } else {
      if (trainingState.isTraining) return res.status(409).json({ error: 'Training already in progress.' });
      startTraining(files);
    }
    res.json({ success: true, message: 'Training started.' });
  } catch (error: any) {
    console.error('Failed to start training:', error);
    res.status(502).json({ error: error.message || 'Failed to start training.' });
  }
});

app.post('/api/admin/model/stop', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (!isGithubConnected()) return res.status(501).json({ error: 'Only training on GitHub can be stopped here.' });
  try {
    await stopGithubTraining();
    res.json({ success: true });
  } catch (error: any) {
    res.status(502).json({ error: error.message });
  }
});

app.get('/api/admin/model/status', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (isGithubConnected()) {
    try {
      return res.json(await getGithubTrainingStatus());
    } catch (error: any) {
      return res.status(502).json({ error: error.message });
    }
  }
  res.json({
    isTraining: trainingState.isTraining,
    algorithm: trainingState.algorithm,
    error: trainingState.error,
    progress: trainingState.progress,
    logs: trainingState.logs,
  });
});

app.post('/api/admin/model/reset', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (hostedMlDisabled(res)) return;
  try {
    const updatedMetrics = resetModel();
    res.json({ success: true, metrics: updatedMetrics });
  } catch (error) {
    console.error('Reset model failed:', error);
    res.status(500).json({ error: 'Failed to wipe ML pipeline state.' });
  }
});

app.get('/api/admin/model/download', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (hostedMlDisabled(res)) return;
  try {
    const metrics = getModelMetrics();
    if (!metrics.totalRecords || metrics.totalRecords === 0) {
      return res.status(404).json({ error: 'No trained model found. Run training first.' });
    }
    const report = getTrainingReport();
    const fileName = `ets_training_report_${new Date().toISOString().slice(0, 10)}.txt`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(report);
  } catch (error: any) {
    console.error('Download report error:', error?.message || error);
    res.status(500).json({ error: 'Failed to generate report.' });
  }
});

app.get('/api/admin/model/download-pkl', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (hostedMlDisabled(res)) return;
  try {
    const mlDir = OUTPUT_DIR;
    const plainPath = path.join(mlDir, 'model.pkl');
    const gzipPath = path.join(mlDir, 'model.pkl.gz');

    if (fs.existsSync(plainPath)) {
      return res.download(plainPath, 'ets_ridership_model.pkl');
    }
    if (!fs.existsSync(gzipPath)) {
      return res.status(404).json({ error: 'No trained model file (.pkl) found. Run training first.' });
    }

    // The committed model is gzip-compressed to stay under Vercel's upload
    // limit. Inflate it so the browser still receives a normal .pkl file.
    const pkl = gunzipSync(fs.readFileSync(gzipPath));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="ets_ridership_model.pkl"');
    return res.send(pkl);
  } catch (error: any) {
    console.error('Download model error:', error?.message || error);
    res.status(500).json({ error: 'Failed to download model.' });
  }
});

// PER-DATE DEMAND FORECAST — rewritten on every training run by ml/train/train.py
app.get('/api/admin/predictions.csv', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  if (!isGithubConnected() && hostedMlDisabled(res)) return;
  try {
    if (isGithubConnected()) {
      const csv = await getPredictionsCsv();
      if (!csv) return res.status(404).json({ error: 'No per-date prediction file yet. Run training first.' });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ets_predictions_by_date.csv"');
      return res.send(csv);
    }
    if (!fs.existsSync(PREDICTIONS_CSV_PATH)) {
      return res.status(404).json({ error: 'No per-date prediction file yet. Run training first.' });
    }
    res.download(PREDICTIONS_CSV_PATH, 'ets_predictions_by_date.csv');
  } catch (error: any) {
    console.error('Download per-date predictions error:', error?.message || error);
    res.status(500).json({ error: 'Failed to download per-date predictions.' });
  }
});

app.get('/api/admin/predictions/summary', authenticateToken, async (req: any, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Access denied.' });
  try {
    const github = isGithubConnected();
    const csv = github ? await getPredictionsCsv() : undefined;
    if (csv === null || (!github && !fs.existsSync(PREDICTIONS_CSV_PATH))) {
      return res.json({ exists: false, rows: [] });
    }
    const daily = (github ? await getGithubMetrics() : getModelMetrics())?.daily;
    res.json({
      exists: true,
      generatedAt: daily?.generatedAt ?? null,
      from: daily?.from ?? null,
      to: daily?.to ?? null,
      dates: daily?.dates ?? null,
      thresholds: daily?.thresholds ?? null,
      holdoutMae: daily?.holdoutMae ?? null,
      rows: getDailyPredictions(12, csv),
    });
  } catch (error: any) {
    console.error('Per-date predictions summary error:', error?.message || error);
    res.status(500).json({ error: 'Failed to read per-date predictions.' });
  }
});

// Holidays are now managed as static data only. Google Calendar sync has been removed.

// ==========================================
// 10. VITE DEVELOPMENT MIDDLEWARE & STATIC SERVING
// ==========================================

// TRANSLATION PROXY — uses LibreTranslate free API to auto-translate missing strings
app.post('/api/translate', async (req, res) => {
  try {
    const { q, source = 'en', target = 'ms' } = req.body;
    if (!q) return res.status(400).json({ error: 'Missing "q" (text to translate)' });
    const response = await fetch('https://libretranslate.com/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, source, target, format: 'text' }),
    });
    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: errText, translatedText: q });
    }
    const data = await response.json();
    res.json({ translatedText: data.translatedText || q });
  } catch {
    // Network error or API down — return original text
    res.json({ translatedText: req.body.q || '' });
  }
});

// BATCH TRANSLATE — translates multiple strings at once
app.post('/api/translate/batch', async (req, res) => {
  try {
    const { texts, source = 'en', target = 'ms' } = req.body;
    if (!texts || !Array.isArray(texts)) return res.status(400).json({ error: 'Missing "texts" array' });
    // LibreTranslate free API only supports single-string at a time, so we join with a separator
    const separator = '\n|||\n';
    const joined = texts.join(separator);
    const response = await fetch('https://libretranslate.com/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: joined, source, target, format: 'text' }),
    });
    if (!response.ok) {
      return res.json({ translations: texts }); // fallback: return originals
    }
    const data = await response.json();
    const translatedParts = (data.translatedText || joined).split(separator);
    const translations: Record<string, string> = {};
    texts.forEach((text: string, i: number) => {
      translations[text] = (translatedParts[i] || text).trim();
    });
    res.json({ translations });
  } catch {
    res.json({ translations: {} });
  }
});

// ==========================================
// AI ROUTE / DESTINATION ASSISTANT (server-side, key never exposed)
// ==========================================
app.post('/api/ai/assistant', async (req, res) => {
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Message is required.' });

  try {
    const db = await getDB();
    const stations = await db.all('SELECT id, name, state FROM Stations ORDER BY name ASC');
    let destinations = [];
    try { destinations = await db.all("SELECT d.id, d.name, d.category, d.notes, s.name AS station_name FROM Destinations d LEFT JOIN Stations s ON s.id = d.nearest_station_id ORDER BY d.name ASC"); } catch { destinations = []; }

    const stationNames = stations.map((s) => s.name).join(', ');
    const destNames = destinations.map((d) => d.name + ' (nearest station: ' + (d.station_name || 'unknown') + ')').join('; ');

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;
    if (!apiKey) {
      const lower = message.toLowerCase();
      const matchedStation = stations.find((s) => lower.includes(String(s.name).toLowerCase()));
      const matchedDest = destinations.find((d) => lower.includes(String(d.name).toLowerCase()));
      let reply = 'AI assistant is not configured (set GEMINI_API_KEY). Here is a basic lookup:\n\n';
      if (matchedDest) reply += 'Nearest station to ' + matchedDest.name + ': ' + (matchedDest.station_name || 'unknown') + '.\n';
      if (matchedStation) reply += 'Station found: ' + matchedStation.name + ' (' + matchedStation.state + ').\n';
      if (!matchedStation && !matchedDest) reply += 'Available stations: ' + stationNames + '.\nDestinations on file: ' + (destNames || 'none yet') + '.';
      return res.json({ reply: reply, source: 'rule-based', configured: false });
    }

    const systemPrompt = 'You are a helpful assistant for the ETS Rider Predict System public transport system (Malaysia ETS trains).\nYou help users find destinations, nearby stations, and routes.\nFACTUAL DATA (use only this; do not invent stations, routes, distances, or times):\nStations: ' + stationNames + '\nDestinations on file: ' + (destNames || 'none') + '\nRules:\n- If a station/destination is not in the data, say it is unavailable; do not invent.\n- Ask a follow-up question when origin or destination is missing.\n- Keep answers concise and clear.\n- Never claim a prediction is guaranteed.';

    const geminiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' + encodeURIComponent(apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: message }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
      }),
    });
    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(502).json({ error: 'AI service unavailable.', details: errText.slice(0, 300) });
    }
    const data = await geminiRes.json();
    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Sorry, I could not generate a response.';
    res.json({ reply: reply, source: 'gemini', configured: true });
  } catch (error) {
    console.error('AI assistant error:', error);
    res.status(500).json({ error: 'AI assistant failed.' });
  }
});

// ==========================================
// NEARBY ATTRACTIONS (per station: curated Destinations + Gemini suggestions)
// ------------------------------------------
// AI rows are cached in the existing Destinations table (source = 'ai'), so
// serverless functions never write to disk and no new table is introduced.
// Cache columns are part of the single supabase.sql fresh-install file.
// ==========================================
const ATTRACTIONS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

const CATEGORY_MAP: Record<string, { label: string; en: string; bm: string }> = {
  all: { label: '', en: 'All', bm: 'Semua' },
  restaurant: { label: 'Restaurant', en: 'Restaurant', bm: 'Restoran' },
  food: { label: 'Food', en: 'Food', bm: 'Makanan' },
  tourism: { label: 'Tourism', en: 'Tourism place', bm: 'Tempat pelancongan' },
  nature: { label: 'Nature', en: 'Nature', bm: 'Alam' },
  view: { label: 'Scenic view', en: 'Scenic view', bm: 'Pemandangan' },
  night_market: { label: 'Night market', en: 'Night market', bm: 'Pasar malam' },
  historical: { label: 'Historical', en: 'Historical', bm: 'Sejarah' },
  culture: { label: 'Culture', en: 'Culture', bm: 'Budaya' },
  shopping: { label: 'Shopping', en: 'Shopping', bm: 'Beli-belah' },
  other: { label: 'Other', en: 'Other', bm: 'Lain-lain' },
};

/**
 * Recommendation groups intentionally match several legacy AI category labels,
 * so a cache generated before the new categories existed still returns useful
 * results instead of an empty list.
 */
const CATEGORY_MATCHERS: Record<string, string[]> = {
  restaurant: ['restaurant', 'food', 'cafe', 'hawker'],
  tourism: [
    'tourism',
    'tourist',
    'nature',
    'historical',
    'culture',
    'shopping',
    'landmark',
    'museum',
    'heritage',
    'theme park',
    'beach',
    'attraction',
  ],
  view: ['view', 'scenic view', 'scenic'],
  night_market: ['night market', 'night_market', 'nightmarket', 'pasar malam'],
  other: ['other'],
};

function categoryMatches(value: unknown, category: string): boolean {
  const valueKey = String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!valueKey) return false;
  const matchers = CATEGORY_MATCHERS[category];
  if (matchers) return matchers.some((matcher) => valueKey.includes(matcher));
  return valueKey === CATEGORY_MAP[category].label.toLowerCase();
}

let attractionsSchemaReady: boolean | null = null;

async function hasAttractionsSchema(db: any): Promise<boolean> {
  if (attractionsSchemaReady !== null) return attractionsSchemaReady;
  try {
    await db.get('SELECT distance_km, source, generated_at FROM Destinations LIMIT 1');
    attractionsSchemaReady = true;
  } catch {
    attractionsSchemaReady = false;
  }
  return attractionsSchemaReady;
}

function normaliseCategory(value: unknown): keyof typeof CATEGORY_MAP {
  const key = String(value || 'all')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');
  return key in CATEGORY_MAP ? key : 'all';
}

async function generateAttractions(station: any, apiKey: string): Promise<any[] | null> {
  const prompt =
    `List up to 12 real, well-known tourist attractions or points of interest within 10 km of the "${station.name}" ` +
    `train station in ${station.state}, Malaysia. Aim for at least one item in each of these categories ` +
    `where relevant: Restaurant, Food, Tourism, Nature, Scenic view, Night market, Historical, Culture, Shopping, Other.\n` +
    `Respond with ONLY a JSON array (no markdown, no commentary). ` +
    `Each item: {"name": string, "category": string (exactly one of Restaurant, Food, Tourism, Nature, ` +
    `Scenic view, Night market, Historical, Culture, Shopping, Other), ` +
    `"distance_km": number (approximate straight-line distance from the station, must be 10 or less), ` +
    `"description": string (max 20 words)}. Sort by distance_km ascending.`;
  try {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=` +
        encodeURIComponent(apiKey),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
      }
    );
    if (!geminiRes.ok) {
      console.error('Attractions Gemini error:', await geminiRes.text());
      return null;
    }
    const data = await geminiRes.json();
    const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(text.replace(/```json|```/gi, '').trim());
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((a: any) => a && typeof a.name === 'string')
      .slice(0, 12)
      .map((a: any) => ({
        name: String(a.name).slice(0, 120),
        category: String(a.category || 'Other').slice(0, 30),
        distanceKm:
          typeof a.distance_km === 'number' && isFinite(a.distance_km)
            ? Math.round(a.distance_km * 10) / 10
            : null,
        description: String(a.description || '').slice(0, 220),
      }))
      .sort((a: any, b: any) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  } catch (error) {
    console.error('Attractions generation failed:', error);
    return null;
  }
}

interface LoadedAttraction {
  name: string;
  category: string;
  distanceKm: number | null;
  description: string;
  source: 'curated' | 'ai';
}

interface LoadedAttractions {
  station: any;
  category: keyof typeof CATEGORY_MAP;
  radiusKm: number | null;
  attractions: LoadedAttraction[];
  aiConfigured: boolean;
  generatedAt: string | null;
}

interface LoadAttractionsOptions {
  stationId: number;
  category: keyof typeof CATEGORY_MAP;
  radiusKm?: number | null;
  limit?: number | null;
  refresh?: boolean;
  /** When true, rows without a known distance are excluded (strict radius). */
  requireDistance?: boolean;
}

/**
 * Shared loader for the nearby-attractions list and the Gemini travel chat.
 * Returns only places tied to the station, optionally clipped to a radius and
 * a maximum count, with curated destinations first then cached AI suggestions.
 */
async function loadStationAttractions({
  stationId,
  category,
  radiusKm = null,
  limit = null,
  refresh = false,
  requireDistance = false,
}: LoadAttractionsOptions): Promise<LoadedAttractions | null> {
  const wanted = CATEGORY_MAP[category].label;
  const db = await getDB();
  const station = await db.get('SELECT id, name, state FROM Stations WHERE id = ?', [stationId]);
  if (!station) return null;

  const schemaReady = await hasAttractionsSchema(db);
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;

  let curatedRows: any[] = [];
  let aiRows: any[] = [];
  try {
    if (schemaReady) {
      curatedRows = await db.all(
        "SELECT name, category, notes, distance_km FROM Destinations WHERE nearest_station_id = ? AND COALESCE(source, 'curated') = 'curated' ORDER BY name ASC",
        [stationId]
      );
      aiRows = await db.all(
        "SELECT name, category, notes, distance_km, generated_at FROM Destinations WHERE nearest_station_id = ? AND source = 'ai' ORDER BY distance_km ASC",
        [stationId]
      );
    } else {
      curatedRows = await db.all(
        'SELECT name, category, notes FROM Destinations WHERE nearest_station_id = ? ORDER BY name ASC',
        [stationId]
      );
    }
  } catch (error) {
    console.warn('Attractions read failed:', (error as any)?.message);
  }

  const newest = aiRows.reduce<string | null>((acc, row) => {
    const value = row.generated_at ? String(row.generated_at) : null;
    if (!value) return acc;
    return !acc || value > acc ? value : acc;
  }, null);
  let generatedAt = newest;
  const isFresh =
    Boolean(newest) && Date.now() - new Date(newest as string).getTime() < ATTRACTIONS_TTL_MS;

  if ((!isFresh || refresh) && apiKey) {
    const generated = await generateAttractions(station, apiKey);
    if (generated && generated.length > 0) {
      aiRows = generated.map((item: any) => ({ ...item, notes: item.description }));
      generatedAt = new Date().toISOString();
      if (schemaReady) {
        try {
          await db.run("DELETE FROM Destinations WHERE nearest_station_id = ? AND source = 'ai'", [stationId]);
          for (const item of generated) {
            await db.run(
              `INSERT INTO Destinations (name, category, nearest_station_id, notes, distance_km, source, generated_at)
               VALUES (?, ?, ?, ?, ?, 'ai', ?)`,
              [item.name, item.category, stationId, item.description, item.distanceKm, generatedAt]
            );
          }
        } catch (error) {
          console.warn('Attractions cache write failed:', (error as any)?.message);
        }
      }
    }
  }

  const curatedItems = curatedRows.map((d: any) => ({
    name: d.name,
    category: d.category || 'Other',
    distanceKm: d.distance_km != null ? Number(d.distance_km) : null,
    description: d.notes || '',
    source: 'curated' as const,
  }));
  const aiItems = aiRows.map((a: any) => ({
    name: a.name,
    category: a.category || 'Other',
    distanceKm:
      a.distance_km != null
        ? Number(a.distance_km)
        : a.distanceKm != null
          ? Number(a.distanceKm)
          : null,
    description: a.notes || a.description || '',
    source: 'ai' as const,
  }));

  const seen = new Set<string>();
  const filtered = [...curatedItems, ...aiItems]
    .filter((item) => !wanted || categoryMatches(item.category, category))
    .filter((item) => {
      const key = item.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .filter((item) => {
      if (radiusKm == null) return true;
      if (item.distanceKm == null) {
        // On-file curated rows without a measured distance are tied to the
        // nearest station, so the list keeps them. The strict chat path asks
        // for a known distance so every answer is provably within the radius.
        return requireDistance ? false : item.source === 'curated';
      }
      return item.distanceKm <= radiusKm;
    })
    .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));

  return {
    station,
    category,
    radiusKm,
    attractions: limit != null ? filtered.slice(0, limit) : filtered,
    aiConfigured: Boolean(apiKey),
    generatedAt,
  };
}

async function stationAttractionsHandler(req: any, res: any) {
  try {
    const stationId = parseInt(req.params.id, 10);
    if (!Number.isFinite(stationId)) return res.status(400).json({ error: 'Invalid station id.' });

    const category = normaliseCategory(req.query.category);
    const isRecommendations = String(req.path || '').replace(/\/+$/, '').endsWith('/recommendations');
    const radiusKm = Math.min(
      50,
      Math.max(1, Number.parseFloat(String(req.query.radius_km || '10')) || 10)
    );

    const loaded = await loadStationAttractions({
      stationId,
      category,
      radiusKm: isRecommendations ? radiusKm : null,
      limit: isRecommendations ? 10 : null,
      refresh: req.query.refresh === '1' && req.user.role === 'admin',
    });
    if (!loaded) return res.status(404).json({ error: 'Station not found.' });

    res.json({
      station: { id: loaded.station.id, name: loaded.station.name, state: loaded.station.state },
      category: loaded.category,
      attractions: loaded.attractions,
      radiusKm: loaded.radiusKm,
      aiConfigured: loaded.aiConfigured,
      generatedAt: loaded.generatedAt,
    });
  } catch (error) {
    console.error('Attractions error:', error);
    res.status(500).json({
      error: 'Failed to load nearby attractions.',
      error_bm: 'Gagal memuatkan tarikan berdekatan.',
    });
  }
}

app.get('/api/stations/:id/attractions', authenticateToken, stationAttractionsHandler);

// Registered users only: guests get a 403 so the UI lock cannot be bypassed.
app.get(
  '/api/stations/:id/recommendations',
  authenticateToken,
  blockGuests,
  stationAttractionsHandler
);

// ==========================================
// AI TRAVEL CHAT (Gemini, 10 km radius)
// ------------------------------------------
// The passenger picks a district, station and category, then chats about what
// is nearby. Places come from the same curated + Gemini cache as the list
// endpoint, tightly capped to 10 km, and Gemini only ever phrases the answer
// from that provided list so it cannot invent far-away places.
// ==========================================
const ATTRACTION_CHAT_RADIUS_KM = 10;

function buildAttractionChatFallback(
  station: any,
  places: LoadedAttraction[],
  lang: 'en' | 'bm'
): string {
  if (places.length === 0) {
    return lang === 'bm'
      ? `Saya tidak menemui tempat dalam ${ATTRACTION_CHAT_RADIUS_KM} km dari stesen ${station.name}. Cuba kategori lain atau stesen berdekatan.`
      : `I could not find any places within ${ATTRACTION_CHAT_RADIUS_KM} km of ${station.name} station. Try another category or a nearby station.`;
  }
  const top = places
    .slice(0, 3)
    .map((place) => `${place.name}${place.distanceKm != null ? ` (${place.distanceKm} km)` : ''}`)
    .join(', ');
  return lang === 'bm'
    ? `Di sekitar stesen ${station.name} (dalam ${ATTRACTION_CHAT_RADIUS_KM} km), ini yang saya jumpa: ${top}. Anda boleh tanya tentang makanan, tempat menarik atau pasar malam.`
    : `Near ${station.name} station (within ${ATTRACTION_CHAT_RADIUS_KM} km), here is what I found: ${top}. Ask me about food, attractions, or night markets.`;
}

async function generateAttractionChatReply(opts: {
  apiKey: string;
  station: any;
  category: keyof typeof CATEGORY_MAP;
  places: LoadedAttraction[];
  message: string;
  history: any[];
  lang: 'en' | 'bm';
}): Promise<string> {
  const { apiKey, station, category, places, message, history, lang } = opts;
  const categoryLabel = CATEGORY_MAP[category].en;
  const placeLines = places
    .map(
      (place) =>
        `- ${place.name} [${place.category}]` +
        `${place.distanceKm != null ? ` - ${place.distanceKm} km` : ''}: ${place.description}`
    )
    .join('\n');

  const systemInstruction =
    `You are a friendly local travel assistant inside the ETS Rider Predict System in Malaysia.\n` +
    `The user is looking for ${categoryLabel} near ${station.name} station in ${station.state}, Malaysia.\n` +
    `Only use the PROVIDED PLACES below. Never invent places, distances or opening hours. ` +
    `Every provided place is within ${ATTRACTION_CHAT_RADIUS_KM} km of the station.\n` +
    `Reply conversationally in ${lang === 'bm' ? 'Bahasa Melayu' : 'English'} using 2-4 short sentences. ` +
    `Mention the nearest 2-3 places with their distances. If the list is empty, say that nothing was found ` +
    `within ${ATTRACTION_CHAT_RADIUS_KM} km and suggest another category or nearby station.\n` +
    `PROVIDED PLACES:\n${placeLines || '(none)'}`;

  const contents: any[] = [];
  for (const item of history.slice(-8)) {
    const text = String(item?.text || '').trim();
    if (!text) continue;
    contents.push({
      role: item?.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: text.slice(0, 500) }],
    });
  }
  contents.push({
    role: 'user',
    parts: [
      {
        text:
          message ||
          `Show me ${categoryLabel.toLowerCase()} near ${station.name} within ${ATTRACTION_CHAT_RADIUS_KM} km.`,
      },
    ],
  });

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=` +
      encodeURIComponent(apiKey),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemInstruction }] },
        generationConfig: { temperature: 0.4, maxOutputTokens: 512 },
      }),
    }
  );

  if (!geminiRes.ok) {
    const detail = await geminiRes.text().catch(() => '');
    throw new Error(`Gemini responded ${geminiRes.status}: ${detail.slice(0, 200)}`);
  }

  const data: any = await geminiRes.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((part: any) => part?.text || '')
    .join(' ')
    .trim();
  if (!text) throw new Error('Gemini returned an empty reply.');
  return text;
}

app.post('/api/stations/:id/attractions/chat', authenticateToken, blockGuests, async (req: any, res: any) => {
  const stationId = parseInt(req.params.id, 10);
  if (!Number.isFinite(stationId)) return res.status(400).json({ error: 'Invalid station id.' });

  const category = normaliseCategory(req.body?.category ?? req.query.category);
  const message = String(req.body?.message || '').trim().slice(0, 800);
  const lang = String(req.body?.lang || req.query.lang || 'en').toLowerCase() === 'bm' ? 'bm' : 'en';
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];

  try {
    const loaded = await loadStationAttractions({
      stationId,
      category,
      radiusKm: ATTRACTION_CHAT_RADIUS_KM,
      limit: 10,
      requireDistance: true,
    });
    if (!loaded) return res.status(404).json({ error: 'Station not found.' });

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;
    let reply = '';
    let source: 'gemini' | 'fallback' = 'fallback';

    if (apiKey) {
      try {
        reply = await generateAttractionChatReply({
          apiKey,
          station: loaded.station,
          category: loaded.category,
          places: loaded.attractions,
          message,
          history,
          lang,
        });
        source = 'gemini';
      } catch (error) {
        console.error('Attraction chat Gemini error:', error);
      }
    }
    if (!reply) reply = buildAttractionChatFallback(loaded.station, loaded.attractions, lang);

    res.json({
      station: {
        id: loaded.station.id,
        name: loaded.station.name,
        state: loaded.station.state,
      },
      category: loaded.category,
      radiusKm: ATTRACTION_CHAT_RADIUS_KM,
      attractions: loaded.attractions,
      reply,
      source,
      aiConfigured: Boolean(apiKey),
    });
  } catch (error) {
    console.error('Attraction chat error:', error);
    res.status(500).json({
      error: 'Failed to talk to the travel assistant.',
      error_bm: 'Gagal berhubung dengan pembantu perjalanan.',
    });
  }
});

// ==========================================
// GOOGLE CALENDAR (read-only holiday sync)
// ------------------------------------------
// The Holidays table remains the source of truth for the prediction model.
// These routes only pull Malaysian holiday dates from Google's public calendar
// into that table. Nothing is ever written to a user's Google Calendar and no
// OAuth consent screen is involved.
// ==========================================

app.get('/api/calendar/google/status', authenticateToken, blockGuests, async (_req: any, res) => {
  try {
    const db = await getDB();
    const year = holidayYear();
    const count = await db.get(
      "SELECT COUNT(*) AS count FROM Holidays WHERE source = 'google' AND date LIKE ?",
      [`${year}-%`]
    );
    res.json({
      configured: true,
      source: 'google',
      calendarId: GOOGLE_HOLIDAY_CALENDAR_ID,
      holidayCount: Number(count?.count) || 0,
      year,
    });
  } catch (error) {
    console.error('Google Calendar status error:', error);
    res.status(500).json({ error: 'Could not read the Google Calendar status.' });
  }
});

// Read Malaysian public holidays FROM Google Calendar into the app database.
// This replaces the old write-back flow: nothing is added to a user's calendar.
app.post('/api/calendar/google/sync-holidays', authenticateToken, blockGuests, async (req: any, res) => {
  const year = parseInt(String(req.body?.year || holidayYear()), 10);
  if (!Number.isFinite(year)) return res.status(400).json({ error: 'Invalid year.' });

  try {
    const result = await syncGoogleHolidays(year);
    googleHolidaySyncCache.set(year, { at: Date.now(), result });
    res.json({ ok: true, ...result });
  } catch (error: any) {
    console.error('Google holiday sync error:', error);
    res.status(502).json({ error: error?.message || 'Google Calendar could not be read.' });
  }
});

async function startServer() {
  // Ensure DB gets initialized on boot
  await getDB();

  if (process.env.NODE_ENV !== 'production') {
    // Loaded lazily so the Vercel function bundle does not carry Vite.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

// api/index.ts imports this app and forwards Vercel's Node request to it. In
// that environment we must not open a port or attach a Vite/static file server.
export { app };
export default app;

const isServerless = Boolean(
  process.env.VERCEL ||
  process.env.VERCEL_ENV ||
  process.env.AWS_LAMBDA_FUNCTION_NAME
);
if (!isServerless) {
  startServer().catch((error) => {
    console.error('Failed to start local server:', error);
  });
}







