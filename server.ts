import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  getAppUrl,
  getDiscordRedirectUri,
  isAllowedRequestOrigin,
  isDiscordConfigured,
  isSecureOrigin,
  renderOAuthCallbackHtml,
  signSessionJwt,
  verifySessionJwt,
} from './server/auth.ts';
import { DEFAULT_APPEARANCE, createDatabase } from './server/db.ts';
import {
  DEFAULT_WEIGHTS,
  TRAIT_AXIS_LABELS,
  WAIFU_PICS_SFW_ALLOWLIST,
  compareCharacters,
  computeEngineMetrics,
  diversifyRecommendations,
  isAllowedWaifuCategory,
  scoreCandidates,
} from './server/engine.ts';
import {
  fetchAniListCharacters,
  fetchJikanCharacters,
  fetchWaifuPicsCharacters,
} from './server/sources.ts';
import type {
  AppearanceSettings,
  CharacterRecord,
  FeedbackAction,
  PreferenceWeights,
  UserInteraction,
} from './server/types.ts';

const DISCORD_AUTHORIZE_URL = 'https://discord.com/api/oauth2/authorize';
const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
const DISCORD_USER_URL = 'https://discord.com/api/users/@me';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_TTL_MS = 15 * 60 * 1000;

const db = createDatabase();
const lastFetchBySource = new Map<string, number>();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));
app.use(cookieParser());

// Security headers (preserve iframe embedding compatibility for AI Studio preview)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Block accidental exposure of hidden/env/sqlite files
app.use((req: Request, res: Response, next: NextFunction) => {
  const lower = req.path.toLowerCase();
  if (lower.includes('.env') || lower.includes('.sqlite') || lower.startsWith('/data/')) {
    res.status(404).json({ error: 'Introuvable' });
    return;
  }
  next();
});

function getSessionCookieOptions() {
  const secure = isSecureOrigin();
  return {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
}

function getStateCookieOptions() {
  const secure = isSecureOrigin();
  return {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    path: '/api/auth/discord/callback',
  };
}

function getAuthenticatedUserId(req: Request): string | null {
  const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const payload = verifySessionJwt(token);
  if (!payload) return null;
  const user = db.getUser(payload.sub);
  return user ? user.userId : null;
}

function requireCsrfOrigin(req: Request, res: Response): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;
  // Allow same-origin requests where browsers omit Origin on certain same-site fetches only if Sec-Fetch-Site is same-origin
  const secFetchSite = req.headers['sec-fetch-site'];
  if (!origin && secFetchSite === 'same-origin') return true;
  if (!isAllowedRequestOrigin(origin, host)) {
    res.status(403).json({ error: 'Origine de requête refusée (protection CSRF).' });
    return false;
  }
  return true;
}

function requireAuth(req: Request, res: Response): string | null {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Connexion Discord requise pour sauvegarder vos préférences.' });
    return null;
  }
  return userId;
}

function buildProfileContext(userId: string | null) {
  if (!userId) {
    return {
      likedChars: [] as CharacterRecord[],
      dislikedChars: [] as CharacterRecord[],
      notInterestedKeys: new Set<string>(),
      interactionsByKey: new Map<string, UserInteraction>(),
    };
  }
  const map = db.getInteractionsMap(userId);
  const likedChars: CharacterRecord[] = [];
  const dislikedChars: CharacterRecord[] = [];
  const notInterestedKeys = new Set<string>();

  for (const [key, inter] of map.entries()) {
    const ch = db.getCharacter(key);
    if (!ch) continue;
    if (inter.feedback === 'not_interested') {
      notInterestedKeys.add(key);
      dislikedChars.push(ch);
    } else if (inter.feedback === 'dislike' || (inter.rating !== null && inter.rating <= 4)) {
      dislikedChars.push(ch);
    } else if (inter.isFavorite || inter.feedback === 'like' || (inter.rating !== null && inter.rating >= 7)) {
      likedChars.push(ch);
    }
  }
  return { likedChars, dislikedChars, notInterestedKeys, interactionsByKey: map };
}

async function ensureSourceCached(
  source: 'anilist' | 'jikan' | 'waifu_pics',
  options?: { search?: string; category?: string; page?: number; force?: boolean; limit?: number },
): Promise<{ items: CharacterRecord[]; sourceWarning: string | null }> {
  const cacheKey = `${source}:${options?.category || 'anime'}:${options?.search || ''}:${options?.page || 1}`;
  const now = Date.now();
  const isFresh = !options?.force && (lastFetchBySource.get(cacheKey) || 0) > now - CACHE_TTL_MS;

  if (!isFresh) {
    try {
      let fetched: CharacterRecord[] = [];
      if (source === 'anilist') {
        fetched = await fetchAniListCharacters({
          search: options?.search,
          page: options?.page || 1,
          perPage: options?.limit || 24,
        });
      } else if (source === 'jikan') {
        fetched = await fetchJikanCharacters({
          search: options?.search,
          limit: options?.limit || 20,
        });
      } else if (source === 'waifu_pics') {
        const cat = options?.category && isAllowedWaifuCategory(options.category) ? options.category : 'waifu';
        fetched = await fetchWaifuPicsCharacters(cat, options?.limit || 18);
      }

      if (fetched.length > 0) {
        db.cacheCharacters(fetched);
        lastFetchBySource.set(cacheKey, now);
        return { items: fetched, sourceWarning: null };
      }
    } catch {
      const label =
        source === 'anilist'
          ? 'AniList'
          : source === 'jikan'
            ? 'Jikan / MyAnimeList'
            : 'Waifu.pics SFW';
      const fallback = db.listCachedCharacters({
        source,
        category: source === 'waifu_pics' && options?.category ? options.category : 'all',
        search: options?.search,
        limit: options?.limit || 30,
      });
      return {
        items: fallback,
        sourceWarning: `${label} est temporairement inaccessible ou limité par le réseau. ${
          fallback.length > 0
            ? 'Affichage des fiches déjà en cache SQLite.'
            : 'Aucune fiche en cache pour cette source actuellement.'
        }`,
      };
    }
  }

  const cached = db.listCachedCharacters({
    source,
    category: source === 'waifu_pics' && options?.category && options.category !== 'all' ? options.category : 'all',
    search: options?.search,
    limit: options?.limit || 40,
  });
  return { items: cached, sourceWarning: null };
}

// ============================================================================
// 1. Discord OAuth2 Routes (Server-side only — never exposes secrets)
// ============================================================================

app.get('/api/auth/discord/login', (req: Request, res: Response) => {
  const mode = req.query['mode'] === 'url' ? 'popup' : 'redirect';
  if (!isDiscordConfigured()) {
    const payload = {
      configured: false,
      error: 'Authentification Discord non configurée (DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET requis côté serveur).',
      redirectUri: getDiscordRedirectUri(),
    };
    if (mode === 'popup') {
      res.status(503).json(payload);
      return;
    }
    res.redirect('/?auth_unconfigured=1#profile');
    return;
  }

  const { state, nonce } = createOAuthState(mode);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...getStateCookieOptions(),
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: process.env['DISCORD_CLIENT_ID']!.trim(),
    redirect_uri: getDiscordRedirectUri(),
    response_type: 'code',
    scope: 'identify',
    state,
    prompt: 'consent',
  });
  const url = `${DISCORD_AUTHORIZE_URL}?${params.toString()}`;

  if (mode === 'popup') {
    res.json({ configured: true, url, redirectUri: getDiscordRedirectUri() });
    return;
  }
  res.redirect(302, url);
});

app.get(['/api/auth/discord/callback', '/api/auth/discord/callback/'], async (req: Request, res: Response) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const nonceCookie = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, getStateCookieOptions());

  const stateCheck = consumeOAuthState(state, nonceCookie);
  if (error || !code || !stateCheck.valid || !isDiscordConfigured()) {
    if (stateCheck.mode === 'popup') {
      res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'État OAuth invalide ou expiré.'));
      return;
    }
    res.redirect('/?auth_error=state#profile');
    return;
  }

  try {
    const tokenResp = await fetch(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: process.env['DISCORD_CLIENT_ID']!.trim(),
        client_secret: process.env['DISCORD_CLIENT_SECRET']!.trim(),
        grant_type: 'authorization_code',
        code,
        redirect_uri: getDiscordRedirectUri(),
      }),
    });

    const tokenJson = (await tokenResp.json()) as { access_token?: string; error?: string };
    if (!tokenResp.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error || 'Échec échange de code Discord');
    }

    const userResp = await fetch(DISCORD_USER_URL, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!userResp.ok) {
      throw new Error('Échec lecture profil Discord');
    }
    const discordUser = (await userResp.json()) as {
      id: string;
      username: string;
      global_name?: string | null;
      avatar?: string | null;
    };

    const dbUser = db.upsertUser({
      discordId: discordUser.id,
      username: discordUser.username,
      globalName: discordUser.global_name ?? null,
      avatarHash: discordUser.avatar ?? null,
    });

    const jwt = signSessionJwt(dbUser.discordId);
    res.cookie(SESSION_COOKIE_NAME, jwt, {
      ...getSessionCookieOptions(),
      maxAge: SESSION_MAX_AGE_MS,
    });

    if (stateCheck.mode === 'popup') {
      res.type('html').send(renderOAuthCallbackHtml(true));
      return;
    }
    res.redirect(`${getAppUrl()}/#profile`);
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    // Return 500 (never 502/503/504 which Nginx intercepts)
    if (stateCheck.mode === 'popup') {
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Erreur lors de la connexion Discord.'));
      return;
    }
    res.redirect('/?auth_error=exchange#profile');
  }
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  const user = userId ? db.getUser(userId) : null;
  const stats = user ? db.getUserStats(user.userId) : { favorites: 0, ratings: 0, feedback: 0 };
  const preferences = user ? db.getPreferences(user.userId) : DEFAULT_WEIGHTS;
  const appearance = user ? db.getAppearance(user.userId) : DEFAULT_APPEARANCE;

  res.json({
    configured: isDiscordConfigured(),
    redirectUri: getDiscordRedirectUri(),
    user,
    stats,
    preferences,
    appearance,
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions());
  res.json({ ok: true });
});

app.delete('/api/auth/me', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;
  db.deleteUserAllData(userId);
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions());
  res.json({ ok: true, deleted: true });
});

// ============================================================================
// 2. Public Meta, Catalog, Recommendations & Comparator
// ============================================================================

app.get('/api/meta', (_req: Request, res: Response) => {
  res.json({
    discordConfigured: isDiscordConfigured(),
    redirectUri: getDiscordRedirectUri(),
    sfwCategories: WAIFU_PICS_SFW_ALLOWLIST,
    traitAxes: TRAIT_AXIS_LABELS,
    themes: ['midnight', 'light', 'cyberpunk', 'neon', 'vibrant'],
    densities: ['compact', 'comfortable', 'spacious'],
  });
});

app.get('/api/recommendations', async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  const force = req.query['refresh'] === '1';
  const limit = Math.max(6, Math.min(30, Number(req.query['limit'] || 18)));

  // Ensure a statistically rich AniList corpus (up to 3 pages = ~75 SFW characters) for PPMI / k-NN / IDF
  let sourceWarning: string | null = null;
  let aniItems: CharacterRecord[] = [];
  const existingCount = db.listCachedCharacters({ source: 'anilist', limit: 120 }).length;

  if (existingCount < 50 || force) {
    const pages = force ? [1, 2, 3] : [1, 2, 3];
    const results = await Promise.all(
      pages.map((p) => ensureSourceCached('anilist', { force, limit: 25, page: p })),
    );
    aniItems = results.flatMap((r) => r.items);
    sourceWarning = results.find((r) => r.sourceWarning)?.sourceWarning || null;
  } else {
    const res1 = await ensureSourceCached('anilist', { force: false, limit: 25, page: 1 });
    aniItems = res1.items;
    sourceWarning = res1.sourceWarning;
  }

  // Include any already-cached Jikan or Waifu.pics characters for richer diversification
  const allCached = db.listCachedCharacters({ limit: 120 });
  const pool = allCached.length > 0 ? allCached : aniItems;

  const profile = buildProfileContext(userId);
  const weights = userId ? db.getPreferences(userId) : DEFAULT_WEIGHTS;
  const scored = scoreCandidates(pool, profile, weights);
  const recommendations = diversifyRecommendations(scored, limit, weights.minThreshold);

  const avgScore =
    recommendations.length > 0
      ? recommendations.reduce((sum, r) => sum + r.score, 0) / recommendations.length
      : 0;

  if (userId && recommendations.length > 0) {
    const bucketCounts = {
      direct: recommendations.filter((r) => r.bucket === 'similarite_directe').length,
      near: recommendations.filter((r) => r.bucket === 'decouverte_proche').length,
      explore: recommendations.filter((r) => r.bucket === 'exploration_libre').length,
    };
    db.recordSession(userId, force ? 'actualisation' : 'personnalisee', recommendations.length, avgScore, [
      `${bucketCounts.direct} similarité directe`,
      `${bucketCounts.near} découverte proche`,
      `${bucketCounts.explore} exploration libre`,
    ]);
  }

  const stats = userId ? db.getUserStats(userId) : { favorites: 0, ratings: 0, feedback: 0 };

  res.json({
    personalized: Boolean(userId && profile.likedChars.length > 0),
    coldStart: profile.likedChars.length === 0 && profile.dislikedChars.length === 0,
    authenticated: Boolean(userId),
    corpusSize: pool.length,
    stats,
    threshold: weights.minThreshold,
    recommendations,
    sourceWarning,
  });
});

app.get('/api/engine/metrics', (_req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(_req);
  const corpus = db.listCachedCharacters({ limit: 120 });
  const profile = buildProfileContext(userId);
  const weights = userId ? db.getPreferences(userId) : DEFAULT_WEIGHTS;
  const metrics = computeEngineMetrics(corpus, profile, weights);
  res.json({ metrics });
});

app.get('/api/catalog', async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  const sourceParam = String(req.query['source'] || 'all');
  const categoryParam = String(req.query['category'] || 'all').toLowerCase();
  const search = String(req.query['search'] || '').trim();
  const page = Math.max(1, Math.min(8, Number(req.query['page'] || 1)));
  const limit = Math.max(1, Math.min(40, Number(req.query['limit'] || 24)));
  const force = req.query['refresh'] === '1';

  let sourceWarning: string | null = null;
  let items: CharacterRecord[] = [];

  if (sourceParam === 'waifu_pics') {
    const safeCat = categoryParam !== 'all' && isAllowedWaifuCategory(categoryParam) ? categoryParam : 'waifu';
    const result = await ensureSourceCached('waifu_pics', { category: safeCat, force, limit });
    items = result.items;
    sourceWarning = result.sourceWarning;
  } else if (sourceParam === 'jikan') {
    const result = await ensureSourceCached('jikan', { search, force, limit });
    items = result.items;
    sourceWarning = result.sourceWarning;
  } else if (sourceParam === 'anilist') {
    const result = await ensureSourceCached('anilist', { search, page, force, limit });
    items = result.items;
    sourceWarning = result.sourceWarning;
  } else {
    // "all": prioritize AniList live + whatever else is cached
    const ani = await ensureSourceCached('anilist', { search, page, force, limit: 24 });
    sourceWarning = ani.sourceWarning;
    items = db.listCachedCharacters({
      search,
      category: categoryParam !== 'all' ? categoryParam : 'all',
      limit: 48,
    });
    if (items.length === 0) items = ani.items;
  }

  // Client-facing live search fallback filter
  if (search) {
    const q = search.toLowerCase();
    items = items.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.series || '').toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q),
    );
  }

  const profile = buildProfileContext(userId);
  const weights = userId ? db.getPreferences(userId) : DEFAULT_WEIGHTS;
  const scored = scoreCandidates(items, profile, weights).slice(0, limit);

  res.json({
    items: scored,
    sourceWarning,
    total: scored.length,
    sfwCategories: WAIFU_PICS_SFW_ALLOWLIST,
  });
});

app.get('/api/characters/:charKey', (req: Request, res: Response) => {
  const charKey = String(req.params['charKey'] || '');
  const char = db.getCharacter(charKey);
  if (!char) {
    res.status(404).json({ error: 'Personnage introuvable.' });
    return;
  }
  const userId = getAuthenticatedUserId(req);
  const profile = buildProfileContext(userId);
  const weights = userId ? db.getPreferences(userId) : DEFAULT_WEIGHTS;
  const cachedPool = db.listCachedCharacters({ limit: 120 });
  const pool = [char, ...cachedPool.filter((c) => c.charKey !== char.charKey)];
  const scoredList = scoreCandidates(pool, profile, weights);
  const scored = scoredList.find((c) => c.charKey === char.charKey) || scoredList[0];
  res.json({ character: scored });
});

app.post('/api/compare', (req: Request, res: Response) => {
  const leftKey = String(req.body?.leftKey || '');
  const rightKey = String(req.body?.rightKey || '');
  const left = db.getCharacter(leftKey);
  const right = db.getCharacter(rightKey);
  if (!left || !right) {
    res.status(404).json({ error: 'Impossible de trouver ces deux personnages dans le cache.' });
    return;
  }
  const userId = getAuthenticatedUserId(req);
  const weights = userId ? db.getPreferences(userId) : DEFAULT_WEIGHTS;
  res.json({ comparison: compareCharacters(left, right, weights) });
});

// ============================================================================
// 3. Protected User Endpoints (strictly isolated by discord:<id>)
// ============================================================================

app.get('/api/favorites', (req: Request, res: Response) => {
  const userId = requireAuth(req, res);
  if (!userId) return;
  res.json({ items: db.listFavorites(userId) });
});

app.post('/api/favorites', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;

  const charKey = String(req.body?.charKey || '');
  const favorite = Boolean(req.body?.favorite);
  if (!db.getCharacter(charKey)) {
    res.status(404).json({ error: 'Personnage introuvable.' });
    return;
  }
  db.setFavorite(userId, charKey, favorite);
  res.json({ ok: true, charKey, favorite, stats: db.getUserStats(userId) });
});

app.post('/api/ratings', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;

  const charKey = String(req.body?.charKey || '');
  const score = Number(req.body?.score);
  if (!db.getCharacter(charKey)) {
    res.status(404).json({ error: 'Personnage introuvable.' });
    return;
  }
  if (!Number.isFinite(score) || score < 1 || score > 10) {
    res.status(400).json({ error: 'La note doit être comprise entre 1 et 10.' });
    return;
  }
  db.setRating(userId, charKey, score);
  res.json({ ok: true, charKey, score: Math.round(score), stats: db.getUserStats(userId) });
});

app.post('/api/feedback', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;

  const charKey = String(req.body?.charKey || '');
  const action = String(req.body?.action || '') as FeedbackAction;
  const validActions = new Set<FeedbackAction>(['like', 'neutral', 'dislike', 'not_interested']);
  if (!validActions.has(action)) {
    res.status(400).json({ error: 'Action de feedback invalide.' });
    return;
  }
  if (!db.getCharacter(charKey)) {
    res.status(404).json({ error: 'Personnage introuvable.' });
    return;
  }
  db.setFeedback(userId, charKey, action);
  res.json({ ok: true, charKey, action, stats: db.getUserStats(userId) });
});

app.get('/api/preferences', (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  res.json({ preferences: userId ? db.getPreferences(userId) : DEFAULT_WEIGHTS });
});

app.put('/api/preferences', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;
  const body = req.body as Partial<PreferenceWeights>;
  const saved = db.savePreferences(userId, {
    personality: body.personality ?? DEFAULT_WEIGHTS.personality,
    appearance: body.appearance ?? DEFAULT_WEIGHTS.appearance,
    archetype: body.archetype ?? DEFAULT_WEIGHTS.archetype,
    behavior: body.behavior ?? DEFAULT_WEIGHTS.behavior,
    universe: body.universe ?? DEFAULT_WEIGHTS.universe,
    role: body.role ?? DEFAULT_WEIGHTS.role,
    minThreshold: body.minThreshold ?? DEFAULT_WEIGHTS.minThreshold,
  });
  res.json({ ok: true, preferences: saved });
});

app.get('/api/appearance', (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  res.json({ appearance: userId ? db.getAppearance(userId) : DEFAULT_APPEARANCE });
});

app.put('/api/appearance', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;
  const body = req.body as Partial<AppearanceSettings>;
  const saved = db.saveAppearance(userId, {
    theme: body.theme || 'midnight',
    density: body.density || 'comfortable',
    animations: body.animations ?? true,
  });
  res.json({ ok: true, appearance: saved });
});

app.get('/api/sessions', (req: Request, res: Response) => {
  const userId = requireAuth(req, res);
  if (!userId) return;
  res.json({ sessions: db.listSessions(userId, 20) });
});

app.post('/api/reports', (req: Request, res: Response) => {
  if (!requireCsrfOrigin(req, res)) return;
  const userId = requireAuth(req, res);
  if (!userId) return;

  const charKey = String(req.body?.charKey || '');
  const reason = String(req.body?.reason || '').trim();
  const details = String(req.body?.details || '').trim();
  if (!charKey || !reason) {
    res.status(400).json({ error: 'Motif de signalement requis.' });
    return;
  }
  if (!db.getCharacter(charKey)) {
    res.status(404).json({ error: 'Personnage introuvable.' });
    return;
  }
  const id = db.addReport(userId, charKey, reason, details);
  res.json({ ok: true, reportId: id });
});

// ============================================================================
// Server Boot (Vite middleware in dev, dist/ in production)
// ============================================================================

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Waifu Recommendation Engine running on http://0.0.0.0:${port}`);
  });
}

startServer();
