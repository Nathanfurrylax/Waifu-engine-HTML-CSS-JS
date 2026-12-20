import crypto from 'node:crypto';

export const STATE_COOKIE_NAME = 'wre_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'wre_session';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

interface PendingStateEntry {
  nonceHash: string;
  mode: 'popup' | 'redirect';
  expiresAt: number;
}

export interface JwtSessionPayload {
  sub: string; // e.g. "discord:123456789"
  discordId: string;
  iat: number;
  exp: number;
}

const globalStore = globalThis as typeof globalThis & {
  __wrePendingStates?: Map<string, PendingStateEntry>;
  __wreEphemeralJwtSecret?: string;
};

const pendingStates = (globalStore.__wrePendingStates ??= new Map());

function getJwtSecret(): string {
  const configured = process.env['JWT_SECRET']?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!globalStore.__wreEphemeralJwtSecret) {
    globalStore.__wreEphemeralJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalStore.__wreEphemeralJwtSecret;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function getAppUrl(): string {
  const raw = process.env['FRONTEND_URL']?.trim() || process.env['APP_URL']?.trim() || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function getDiscordRedirectUri(): string {
  const explicit = process.env['DISCORD_REDIRECT_URI']?.trim();
  if (explicit) return explicit;
  return `${getAppUrl()}/api/auth/discord/callback`;
}

export function isDiscordConfigured(): boolean {
  const id = process.env['DISCORD_CLIENT_ID']?.trim();
  const secret = process.env['DISCORD_CLIENT_SECRET']?.trim();
  return Boolean(id && secret);
}

export function isSecureOrigin(): boolean {
  return getAppUrl().startsWith('https://') || process.env['NODE_ENV'] === 'production';
}

export function isAllowedRequestOrigin(originHeader: string | undefined, hostHeader?: string): boolean {
  if (!originHeader) return false;
  try {
    const parsedOrigin = new URL(originHeader).origin;
    if (parsedOrigin === getExpectedOrigin()) return true;
    const appUrlEnv = process.env['APP_URL']?.trim();
    if (appUrlEnv && parsedOrigin === new URL(appUrlEnv).origin) return true;
    if (hostHeader) {
      const expectedLocalHttp = `http://${hostHeader}`;
      const expectedLocalHttps = `https://${hostHeader}`;
      if (parsedOrigin === expectedLocalHttp || parsedOrigin === expectedLocalHttps) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createOAuthState(mode: 'popup' | 'redirect' = 'redirect'): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    mode,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; mode: 'popup' | 'redirect' } {
  if (!incomingState || !cookieNonce) return { valid: false, mode: 'redirect' };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, mode: 'redirect' };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false, mode: entry.mode };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const valid =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return { valid, mode: entry.mode };
}

export function signSessionJwt(discordId: string, ttlSeconds = SESSION_TTL_SECONDS, secretOverride?: string): string {
  const secret = secretOverride || getJwtSecret();
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: `discord:${discordId}`,
      discordId,
      iat: now,
      exp: now + ttlSeconds,
    } satisfies JwtSessionPayload),
  );
  const data = `${header}.${payload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(data, 'utf8')
    .digest();
  return `${data}.${base64UrlEncode(signature)}`;
}

export function verifySessionJwt(token: string | undefined, secretOverride?: string): JwtSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

    const secret = secretOverride || getJwtSecret();
    const expectedSig = base64UrlEncode(
      crypto
        .createHmac('sha256', secret)
        .update(`${headerB64}.${payloadB64}`, 'utf8')
        .digest(),
    );
    const a = Buffer.from(expectedSig, 'utf8');
    const b = Buffer.from(sigB64, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as Partial<JwtSessionPayload>;
    if (!payload.sub || !payload.discordId || typeof payload.exp !== 'number') return null;
    if (payload.sub !== `discord:${payload.discordId}`) return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;

    return payload as JwtSessionPayload;
  } catch {
    return null;
  }
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentification Discord impossible' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Connexion Discord réussie. Cette fenêtre va se fermer automatiquement.'
    : 'Connexion Discord interrompue. Vous pouvez fermer cette fenêtre.';

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Authentification Discord — Waifu Recommendation Engine</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { max-width: 420px; line-height: 1.6; color: #cbd5e1; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.replace(successRedirect());
        }
        function successRedirect() {
          return msg.type === 'OAUTH_AUTH_SUCCESS' ? '/#profile' : '/?auth_error=1#profile';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
