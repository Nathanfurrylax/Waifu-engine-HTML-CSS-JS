import crypto from 'node:crypto';
import {
  WAIFU_PICS_SFW_ALLOWLIST,
  extractVerifiedTraits,
  isAllowedWaifuCategory,
  isValidHttpsUrl,
  sanitizeDescription,
} from './engine.ts';
import type { CharacterRecord } from './types.ts';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co/';
const JIKAN_BASE = 'https://api.jikan.moe/v4';
const WAIFU_PICS_BASE = 'https://api.waifu.pics/many/sfw';

const FETCH_TIMEOUT_MS = 6500;

async function fetchJsonWithTimeout(url: string, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WaifuRecommendationEngine/1.0',
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAniListCharacters(options?: {
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<CharacterRecord[]> {
  const search = options?.search?.trim() || undefined;
  const page = Math.max(1, Math.min(10, Number(options?.page || 1)));
  const perPage = Math.max(1, Math.min(30, Number(options?.perPage || 20)));

  const query = `
    query ($page: Int, $perPage: Int, $search: String) {
      Page(page: $page, perPage: $perPage) {
        characters(sort: FAVOURITES_DESC, search: $search) {
          id
          name { full native }
          image { large }
          description(asHtml: false)
          gender
          age
          favourites
          siteUrl
          media(perPage: 1, sort: POPULARITY_DESC) {
            nodes {
              title { romaji english }
              isAdult
            }
          }
        }
      }
    }
  `;

  const data = (await fetchJsonWithTimeout(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      variables: search ? { page, perPage, search } : { page, perPage },
    }),
  })) as {
    data?: {
      Page?: {
        characters?: Array<{
          id: number;
          name?: { full?: string; native?: string | null };
          image?: { large?: string };
          description?: string | null;
          gender?: string | null;
          age?: string | null;
          favourites?: number;
          siteUrl?: string | null;
          media?: { nodes?: Array<{ title?: { romaji?: string; english?: string }; isAdult?: boolean }> };
        }>;
      };
    };
  };

  const list = data?.data?.Page?.characters || [];
  const now = new Date().toISOString();
  const out: CharacterRecord[] = [];

  for (const ch of list) {
    const mediaNode = ch.media?.nodes?.[0];
    // Strictly SFW: exclude characters whose primary media is flagged adult
    if (mediaNode?.isAdult) continue;
    const imgUrl = ch.image?.large;
    if (!isValidHttpsUrl(imgUrl)) continue;
    const cleanDesc = sanitizeDescription(ch.description);
    const series = mediaNode?.title?.english || mediaNode?.title?.romaji || null;
    const traits = extractVerifiedTraits({ description: cleanDesc, series, category: 'anime' });

    out.push({
      charKey: `anilist:${ch.id}`,
      source: 'anilist',
      externalId: String(ch.id),
      name: ch.name?.full || `Character #${ch.id}`,
      nativeName: ch.name?.native || null,
      series,
      imageUrl: imgUrl!,
      description: cleanDesc,
      gender: ch.gender || null,
      age: ch.age || null,
      category: 'anime',
      favoritesCount: Number(ch.favourites || 0),
      traits,
      rawUrl: isValidHttpsUrl(ch.siteUrl) ? ch.siteUrl! : null,
      updatedAt: now,
    });
  }
  return out;
}

export async function fetchJikanCharacters(options?: {
  search?: string;
  limit?: number;
}): Promise<CharacterRecord[]> {
  const limit = Math.max(1, Math.min(25, Number(options?.limit || 18)));
  const search = options?.search?.trim();
  const url = search
    ? `${JIKAN_BASE}/characters?q=${encodeURIComponent(search)}&order_by=favorites&sort=desc&limit=${limit}`
    : `${JIKAN_BASE}/top/characters?limit=${limit}`;

  const data = (await fetchJsonWithTimeout(url)) as {
    data?: Array<{
      mal_id: number;
      url?: string;
      name?: string;
      name_kanji?: string | null;
      about?: string | null;
      favorites?: number;
      images?: { jpg?: { image_url?: string }; webp?: { image_url?: string } };
    }>;
  };

  const list = data?.data || [];
  const now = new Date().toISOString();
  const out: CharacterRecord[] = [];

  for (const ch of list) {
    const imgUrl = ch.images?.webp?.image_url || ch.images?.jpg?.image_url;
    if (!isValidHttpsUrl(imgUrl)) continue;
    const cleanDesc = sanitizeDescription(ch.about);
    const traits = extractVerifiedTraits({ description: cleanDesc, category: 'anime' });

    out.push({
      charKey: `jikan:${ch.mal_id}`,
      source: 'jikan',
      externalId: String(ch.mal_id),
      name: ch.name || `MAL #${ch.mal_id}`,
      nativeName: ch.name_kanji || null,
      series: null,
      imageUrl: imgUrl!,
      description: cleanDesc,
      gender: null,
      age: null,
      category: 'anime',
      favoritesCount: Number(ch.favorites || 0),
      traits,
      rawUrl: isValidHttpsUrl(ch.url) ? ch.url! : null,
      updatedAt: now,
    });
  }
  return out;
}

export async function fetchWaifuPicsCharacters(category = 'waifu', limit = 16): Promise<CharacterRecord[]> {
  const safeCat = isAllowedWaifuCategory(category) ? category.toLowerCase() : 'waifu';
  const data = (await fetchJsonWithTimeout(`${WAIFU_PICS_BASE}/${encodeURIComponent(safeCat)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exclude: [] }),
  })) as { files?: string[] };

  const files = Array.isArray(data?.files) ? data.files : [];
  const now = new Date().toISOString();
  const out: CharacterRecord[] = [];
  const seen = new Set<string>();

  for (const fileUrl of files) {
    if (out.length >= limit) break;
    if (!isValidHttpsUrl(fileUrl) || seen.has(fileUrl)) continue;
    seen.add(fileUrl);
    const hash = crypto.createHash('sha256').update(fileUrl).digest('hex').slice(0, 12);
    const prettyCat = safeCat.charAt(0).toUpperCase() + safeCat.slice(1);

    // Do NOT invent personality or traits for image-only entries!
    out.push({
      charKey: `waifu_pics:${safeCat}:${hash}`,
      source: 'waifu_pics',
      externalId: hash,
      name: `${prettyCat} · #${hash.slice(0, 5).toUpperCase()}`,
      nativeName: null,
      series: `Waifu.pics SFW (${prettyCat})`,
      imageUrl: fileUrl,
      description: `Illustration SFW issue de la catégorie vérifiée « ${prettyCat} » sur Waifu.pics. Aucun trait biographique n'étant fourni par la source, aucun trait n'est inventé et les axes inconnus ne pénalisent pas le score.`,
      gender: null,
      age: null,
      category: safeCat,
      favoritesCount: 0,
      traits: {
        personality: [],
        appearance: safeCat === 'neko' ? ['Attributs félin/renard'] : [],
        archetype: [],
        behavior: [],
        universe: [],
        role: [],
      },
      rawUrl: fileUrl,
      updatedAt: now,
    });
  }
  return out;
}

export { WAIFU_PICS_SFW_ALLOWLIST };
