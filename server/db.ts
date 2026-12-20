import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_WEIGHTS, isValidHttpsUrl } from './engine.ts';
import type {
  AppearanceSettings,
  CharacterRecord,
  CharacterTraits,
  FeedbackAction,
  PreferenceWeights,
  UserInteraction,
} from './types.ts';

export interface DbUser {
  userId: string;
  discordId: string;
  username: string;
  globalName: string | null;
  avatarHash: string | null;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionLogEntry {
  id: number;
  strategy: string;
  itemCount: number;
  avgScore: number;
  summary: string[];
  createdAt: string;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'midnight',
  density: 'comfortable',
  animations: true,
};

function safeParseTraits(json: unknown): CharacterTraits {
  const empty: CharacterTraits = {
    personality: [],
    appearance: [],
    archetype: [],
    behavior: [],
    universe: [],
    role: [],
  };
  if (typeof json !== 'string') return empty;
  try {
    const parsed = JSON.parse(json) as Partial<CharacterTraits>;
    return {
      personality: Array.isArray(parsed.personality) ? parsed.personality.map(String) : [],
      appearance: Array.isArray(parsed.appearance) ? parsed.appearance.map(String) : [],
      archetype: Array.isArray(parsed.archetype) ? parsed.archetype.map(String) : [],
      behavior: Array.isArray(parsed.behavior) ? parsed.behavior.map(String) : [],
      universe: Array.isArray(parsed.universe) ? parsed.universe.map(String) : [],
      role: Array.isArray(parsed.role) ? parsed.role.map(String) : [],
    };
  } catch {
    return empty;
  }
}

function safeParseApiTags(json: unknown): string[] {
  if (typeof json !== 'string') return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t) => String(t).trim()).filter(Boolean).slice(0, 20);
  } catch {
    return [];
  }
}

function safeParseApiTagRanks(json: unknown): Record<string, number> {
  if (typeof json !== 'string') return {};
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const num = Number(v);
      if (Number.isFinite(num)) {
        out[k.toLowerCase()] = Math.max(0, Math.min(100, Math.round(num)));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function rowToCharacter(row: Record<string, unknown>): CharacterRecord {
  const img = String(row['image_url'] || '');
  const rawUrl = row['raw_url'] ? String(row['raw_url']) : null;
  return {
    charKey: String(row['char_key']),
    source: row['source'] as CharacterRecord['source'],
    externalId: String(row['external_id']),
    name: String(row['name']),
    nativeName: row['native_name'] ? String(row['native_name']) : null,
    series: row['series'] ? String(row['series']) : null,
    imageUrl: isValidHttpsUrl(img) || img.startsWith('/src/assets/images/') ? img : '',
    description: String(row['description'] || ''),
    gender: row['gender'] ? String(row['gender']) : null,
    age: row['age'] ? String(row['age']) : null,
    category: String(row['category'] || 'character'),
    favoritesCount: Number(row['favorites_count'] || 0),
    traits: safeParseTraits(row['traits_json']),
    apiTags: safeParseApiTags(row['api_tags_json']),
    apiTagRanks: safeParseApiTagRanks(row['api_tag_ranks_json']),
    rawUrl: isValidHttpsUrl(rawUrl) ? rawUrl : null,
    updatedAt: String(row['updated_at'] || ''),
  };
}

export function createDatabase(dbPathOverride?: string) {
  const configuredPath = dbPathOverride || process.env['SQLITE_DB_PATH']?.trim() || './data/waifu_engine.sqlite';
  if (configuredPath !== ':memory:') {
    const resolved = path.resolve(configuredPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new DatabaseSync(configuredPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      discord_id TEXT UNIQUE NOT NULL,
      username TEXT NOT NULL,
      global_name TEXT,
      avatar_hash TEXT,
      avatar_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS characters_cache (
      char_key TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      name TEXT NOT NULL,
      native_name TEXT,
      series TEXT,
      image_url TEXT NOT NULL,
      description TEXT NOT NULL,
      gender TEXT,
      age TEXT,
      category TEXT NOT NULL,
      favorites_count INTEGER NOT NULL DEFAULT 0,
      traits_json TEXT NOT NULL,
      api_tags_json TEXT NOT NULL DEFAULT '[]',
      api_tag_ranks_json TEXT NOT NULL DEFAULT '{}',
      raw_url TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL,
      char_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, char_key)
    );

    CREATE TABLE IF NOT EXISTS ratings (
      user_id TEXT NOT NULL,
      char_key TEXT NOT NULL,
      score INTEGER NOT NULL CHECK(score >= 1 AND score <= 10),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, char_key)
    );

    CREATE TABLE IF NOT EXISTS feedback (
      user_id TEXT NOT NULL,
      char_key TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('like', 'neutral', 'dislike', 'not_interested')),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, char_key)
    );

    CREATE TABLE IF NOT EXISTS preferences (
      user_id TEXT PRIMARY KEY,
      w_personality REAL NOT NULL DEFAULT 75,
      w_appearance REAL NOT NULL DEFAULT 50,
      w_archetype REAL NOT NULL DEFAULT 65,
      w_behavior REAL NOT NULL DEFAULT 60,
      w_universe REAL NOT NULL DEFAULT 55,
      w_role REAL NOT NULL DEFAULT 50,
      min_threshold INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appearance (
      user_id TEXT PRIMARY KEY,
      theme TEXT NOT NULL DEFAULT 'midnight',
      density TEXT NOT NULL DEFAULT 'comfortable',
      animations INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recommendation_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      strategy TEXT NOT NULL,
      item_count INTEGER NOT NULL,
      avg_score REAL NOT NULL,
      summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      char_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for pre-existing SQLite files
  const cols = db.prepare(`PRAGMA table_info(characters_cache)`).all();
  if (!cols.some((c) => String(c['name']) === 'api_tags_json')) {
    db.exec(`ALTER TABLE characters_cache ADD COLUMN api_tags_json TEXT NOT NULL DEFAULT '[]'`);
  }
  if (!cols.some((c) => String(c['name']) === 'api_tag_ranks_json')) {
    db.exec(`ALTER TABLE characters_cache ADD COLUMN api_tag_ranks_json TEXT NOT NULL DEFAULT '{}'`);
  }

  const upsertUserStmt = db.prepare(`
    INSERT INTO users (user_id, discord_id, username, global_name, avatar_hash, avatar_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      username = excluded.username,
      global_name = excluded.global_name,
      avatar_hash = excluded.avatar_hash,
      avatar_url = excluded.avatar_url,
      updated_at = excluded.updated_at
  `);

  const getUserStmt = db.prepare(`SELECT * FROM users WHERE user_id = ?`);

  const upsertCharStmt = db.prepare(`
    INSERT INTO characters_cache (
      char_key, source, external_id, name, native_name, series, image_url,
      description, gender, age, category, favorites_count, traits_json, api_tags_json, api_tag_ranks_json, raw_url, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(char_key) DO UPDATE SET
      name = excluded.name,
      native_name = excluded.native_name,
      series = excluded.series,
      image_url = excluded.image_url,
      description = excluded.description,
      gender = excluded.gender,
      age = excluded.age,
      category = excluded.category,
      favorites_count = excluded.favorites_count,
      traits_json = excluded.traits_json,
      api_tags_json = excluded.api_tags_json,
      api_tag_ranks_json = excluded.api_tag_ranks_json,
      raw_url = excluded.raw_url,
      updated_at = excluded.updated_at
  `);

  return {
    raw: db,

    upsertUser(input: {
      discordId: string;
      username: string;
      globalName: string | null;
      avatarHash: string | null;
    }): DbUser {
      const userId = `discord:${input.discordId}`;
      const avatarUrl = input.avatarHash
        ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(input.discordId)}/${encodeURIComponent(input.avatarHash)}.png?size=128`
        : null;
      const now = new Date().toISOString();
      upsertUserStmt.run(
        userId,
        input.discordId,
        input.username,
        input.globalName,
        input.avatarHash,
        avatarUrl,
        now,
        now,
      );
      return {
        userId,
        discordId: input.discordId,
        username: input.username,
        globalName: input.globalName,
        avatarHash: input.avatarHash,
        avatarUrl,
        createdAt: now,
        updatedAt: now,
      };
    },

    getUser(userId: string): DbUser | null {
      const row = getUserStmt.get(userId);
      if (!row) return null;
      return {
        userId: String(row['user_id']),
        discordId: String(row['discord_id']),
        username: String(row['username']),
        globalName: row['global_name'] ? String(row['global_name']) : null,
        avatarHash: row['avatar_hash'] ? String(row['avatar_hash']) : null,
        avatarUrl: row['avatar_url'] ? String(row['avatar_url']) : null,
        createdAt: String(row['created_at']),
        updatedAt: String(row['updated_at']),
      };
    },

    cacheCharacters(items: CharacterRecord[]): void {
      const now = new Date().toISOString();
      for (const item of items) {
        if (!item.charKey || !item.name) continue;
        upsertCharStmt.run(
          item.charKey,
          item.source,
          item.externalId,
          item.name,
          item.nativeName,
          item.series,
          item.imageUrl,
          item.description,
          item.gender,
          item.age,
          item.category,
          item.favoritesCount,
          JSON.stringify(item.traits),
          JSON.stringify(item.apiTags || []),
          JSON.stringify(item.apiTagRanks || {}),
          item.rawUrl,
          item.updatedAt || now,
        );
      }
    },

    getCharacter(charKey: string): CharacterRecord | null {
      const row = db.prepare(`SELECT * FROM characters_cache WHERE char_key = ?`).get(charKey);
      return row ? rowToCharacter(row) : null;
    },

    listCachedCharacters(filters?: {
      source?: string;
      category?: string;
      search?: string;
      limit?: number;
    }): CharacterRecord[] {
      const clauses: string[] = [];
      const params: Array<string | number | null> = [];

      if (filters?.source && filters.source !== 'all') {
        clauses.push('source = ?');
        params.push(filters.source);
      }
      if (filters?.category && filters.category !== 'all') {
        clauses.push('category = ?');
        params.push(filters.category);
      }
      if (filters?.search && filters.search.trim().length > 0) {
        const pattern = `%${filters.search.trim()}%`;
        clauses.push('(name LIKE ? OR COALESCE(series, \'\') LIKE ? OR description LIKE ?)');
        params.push(pattern, pattern, pattern);
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const limit = Math.max(1, Math.min(120, Number(filters?.limit || 60)));
      params.push(limit);

      const rows = db
        .prepare(`SELECT * FROM characters_cache ${where} ORDER BY favorites_count DESC, updated_at DESC LIMIT ?`)
        .all(...params);
      return rows.map(rowToCharacter);
    },

    getUserStats(userId: string): { favorites: number; ratings: number; feedback: number } {
      const fav = db.prepare(`SELECT COUNT(*) AS cnt FROM favorites WHERE user_id = ?`).get(userId);
      const rat = db.prepare(`SELECT COUNT(*) AS cnt FROM ratings WHERE user_id = ?`).get(userId);
      const fbk = db.prepare(`SELECT COUNT(*) AS cnt FROM feedback WHERE user_id = ?`).get(userId);
      return {
        favorites: Number(fav?.['cnt'] || 0),
        ratings: Number(rat?.['cnt'] || 0),
        feedback: Number(fbk?.['cnt'] || 0),
      };
    },

    getInteractionsMap(userId: string): Map<string, UserInteraction> {
      const map = new Map<string, UserInteraction>();
      const ensure = (key: string) => {
        let entry = map.get(key);
        if (!entry) {
          entry = { charKey: key, isFavorite: false, rating: null, feedback: null };
          map.set(key, entry);
        }
        return entry;
      };

      const favRows = db.prepare(`SELECT char_key FROM favorites WHERE user_id = ?`).all(userId);
      for (const r of favRows) ensure(String(r['char_key'])).isFavorite = true;

      const ratRows = db.prepare(`SELECT char_key, score FROM ratings WHERE user_id = ?`).all(userId);
      for (const r of ratRows) ensure(String(r['char_key'])).rating = Number(r['score']);

      const fbRows = db.prepare(`SELECT char_key, action FROM feedback WHERE user_id = ?`).all(userId);
      for (const r of fbRows) ensure(String(r['char_key'])).feedback = r['action'] as FeedbackAction;

      return map;
    },

    listFavorites(userId: string): Array<CharacterRecord & { userState: UserInteraction }> {
      const rows = db
        .prepare(`
          SELECT c.* FROM favorites f
          JOIN characters_cache c ON c.char_key = f.char_key
          WHERE f.user_id = ?
          ORDER BY f.created_at DESC
        `)
        .all(userId);
      const map = this.getInteractionsMap(userId);
      return rows.map((row) => {
        const ch = rowToCharacter(row);
        return {
          ...ch,
          userState: map.get(ch.charKey) || { charKey: ch.charKey, isFavorite: true, rating: null, feedback: null },
        };
      });
    },

    setFavorite(userId: string, charKey: string, favorite: boolean): void {
      if (favorite) {
        db.prepare(`
          INSERT INTO favorites (user_id, char_key, created_at) VALUES (?, ?, ?)
          ON CONFLICT(user_id, char_key) DO NOTHING
        `).run(userId, charKey, new Date().toISOString());
      } else {
        db.prepare(`DELETE FROM favorites WHERE user_id = ? AND char_key = ?`).run(userId, charKey);
      }
    },

    setRating(userId: string, charKey: string, score: number): void {
      const clamped = Math.max(1, Math.min(10, Math.round(score)));
      db.prepare(`
        INSERT INTO ratings (user_id, char_key, score, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, char_key) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at
      `).run(userId, charKey, clamped, new Date().toISOString());
    },

    setFeedback(userId: string, charKey: string, action: FeedbackAction): void {
      db.prepare(`
        INSERT INTO feedback (user_id, char_key, action, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, char_key) DO UPDATE SET action = excluded.action, updated_at = excluded.updated_at
      `).run(userId, charKey, action, new Date().toISOString());
    },

    getPreferences(userId: string): PreferenceWeights {
      const row = db.prepare(`SELECT * FROM preferences WHERE user_id = ?`).get(userId);
      if (!row) return { ...DEFAULT_WEIGHTS };
      return {
        personality: Number(row['w_personality']),
        appearance: Number(row['w_appearance']),
        archetype: Number(row['w_archetype']),
        behavior: Number(row['w_behavior']),
        universe: Number(row['w_universe']),
        role: Number(row['w_role']),
        minThreshold: Number(row['min_threshold']),
      };
    },

    savePreferences(userId: string, prefs: PreferenceWeights): PreferenceWeights {
      const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(Number(n) || 0)));
      const clean: PreferenceWeights = {
        personality: clamp(prefs.personality),
        appearance: clamp(prefs.appearance),
        archetype: clamp(prefs.archetype),
        behavior: clamp(prefs.behavior),
        universe: clamp(prefs.universe),
        role: clamp(prefs.role),
        minThreshold: clamp(prefs.minThreshold, 0, 95),
      };
      db.prepare(`
        INSERT INTO preferences (
          user_id, w_personality, w_appearance, w_archetype, w_behavior, w_universe, w_role, min_threshold, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          w_personality = excluded.w_personality,
          w_appearance = excluded.w_appearance,
          w_archetype = excluded.w_archetype,
          w_behavior = excluded.w_behavior,
          w_universe = excluded.w_universe,
          w_role = excluded.w_role,
          min_threshold = excluded.min_threshold,
          updated_at = excluded.updated_at
      `).run(
        userId,
        clean.personality,
        clean.appearance,
        clean.archetype,
        clean.behavior,
        clean.universe,
        clean.role,
        clean.minThreshold,
        new Date().toISOString(),
      );
      return clean;
    },

    getAppearance(userId: string): AppearanceSettings {
      const row = db.prepare(`SELECT * FROM appearance WHERE user_id = ?`).get(userId);
      if (!row) return { ...DEFAULT_APPEARANCE };
      return {
        theme: (row['theme'] as AppearanceSettings['theme']) || 'midnight',
        density: (row['density'] as AppearanceSettings['density']) || 'comfortable',
        animations: Boolean(Number(row['animations'])),
      };
    },

    saveAppearance(userId: string, settings: AppearanceSettings): AppearanceSettings {
      const allowedThemes = new Set(['midnight', 'light', 'cyberpunk', 'neon', 'vibrant']);
      const allowedDensities = new Set(['compact', 'comfortable', 'spacious']);
      const clean: AppearanceSettings = {
        theme: allowedThemes.has(settings.theme) ? settings.theme : 'midnight',
        density: allowedDensities.has(settings.density) ? settings.density : 'comfortable',
        animations: Boolean(settings.animations),
      };
      db.prepare(`
        INSERT INTO appearance (user_id, theme, density, animations, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          theme = excluded.theme,
          density = excluded.density,
          animations = excluded.animations,
          updated_at = excluded.updated_at
      `).run(userId, clean.theme, clean.density, clean.animations ? 1 : 0, new Date().toISOString());
      return clean;
    },

    recordSession(userId: string, strategy: string, itemCount: number, avgScore: number, summary: string[]): void {
      db.prepare(`
        INSERT INTO recommendation_sessions (user_id, strategy, item_count, avg_score, summary_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, strategy, itemCount, Math.round(avgScore * 10) / 10, JSON.stringify(summary.slice(0, 5)), new Date().toISOString());
    },

    listSessions(userId: string, limit = 15): SessionLogEntry[] {
      const rows = db
        .prepare(`
          SELECT * FROM recommendation_sessions
          WHERE user_id = ?
          ORDER BY id DESC
          LIMIT ?
        `)
        .all(userId, limit);
      return rows.map((r) => {
        let summary: string[] = [];
        try {
          const p = JSON.parse(String(r['summary_json'] || '[]'));
          if (Array.isArray(p)) summary = p.map(String);
        } catch {
          summary = [];
        }
        return {
          id: Number(r['id']),
          strategy: String(r['strategy']),
          itemCount: Number(r['item_count']),
          avgScore: Number(r['avg_score']),
          summary,
          createdAt: String(r['created_at']),
        };
      });
    },

    addReport(userId: string, charKey: string, reason: string, details: string): number {
      const res = db
        .prepare(`INSERT INTO reports (user_id, char_key, reason, details, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(userId, charKey, reason.slice(0, 120), details.slice(0, 800), new Date().toISOString());
      return Number(res.lastInsertRowid);
    },

    deleteUserAllData(userId: string): void {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`DELETE FROM reports WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM recommendation_sessions WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM appearance WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM preferences WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM feedback WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM ratings WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM favorites WHERE user_id = ?`).run(userId);
        db.prepare(`DELETE FROM users WHERE user_id = ?`).run(userId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export type AppDatabase = ReturnType<typeof createDatabase>;
