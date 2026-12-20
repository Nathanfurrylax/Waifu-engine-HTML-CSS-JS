import type {
  CharacterRecord,
  CharacterTraits,
  ComparisonResult,
  ComparisonRow,
  FeedbackAction,
  PreferenceWeights,
  RecommendationBucket,
  ScoredCharacter,
  TraitAxisKey,
  UserInteraction,
} from './types.ts';

export const WAIFU_PICS_SFW_ALLOWLIST = [
  'waifu',
  'neko',
  'shinobu',
  'megumin',
  'smile',
  'wave',
  'happy',
  'wink',
  'dance',
  'blush',
  'awoo',
  'cuddle',
  'hug',
  'pat',
  'smug',
] as const;

export const TRAIT_AXIS_LABELS: Record<TraitAxisKey, string> = {
  personality: 'Personnalité',
  appearance: 'Apparence / style',
  archetype: 'Archétype',
  behavior: 'Comportement',
  universe: 'Univers / ambiance',
  role: 'Rôle narratif',
};

export const ALL_TRAIT_AXES: TraitAxisKey[] = [
  'personality',
  'appearance',
  'archetype',
  'behavior',
  'universe',
  'role',
];

export const DEFAULT_WEIGHTS: PreferenceWeights = {
  personality: 75,
  appearance: 50,
  archetype: 65,
  behavior: 60,
  universe: 55,
  role: 50,
  minThreshold: 0,
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'into', 'about', 'after',
  'before', 'during', 'while', 'where', 'when', 'which', 'their', 'there', 'they',
  'them', 'have', 'has', 'had', 'were', 'was', 'are', 'but', 'not', 'you', 'your',
  'she', 'her', 'hers', 'him', 'his', 'who', 'will', 'can', 'could', 'would',
  'should', 'also', 'very', 'more', 'most', 'only', 'just', 'like', 'even', 'been',
  'being', 'over', 'such', 'than', 'then', 'once', 'some', 'many', 'other', 'each',
  'les', 'des', 'une', 'est', 'sont', 'pour', 'dans', 'par', 'sur', 'avec', 'plus',
  'tout', 'tous', 'elle', 'lui', 'son', 'ses', 'leur', 'leurs', 'mais', 'comme',
  'pas', 'qui', 'que', 'quoi', 'dont', 'aux', 'ces', 'cet', 'cette', 'etre', 'être',
]);

// Keyword dictionary strictly mapping EXPLICITLY evidenced text terms to normalized French tags.
// If no evidence is present in the source text/metadata, the axis stays empty (never invented).
const TRAIT_PATTERNS: Record<TraitAxisKey, Array<[RegExp, string]>> = {
  personality: [
    [/\b(calm|composed|tranquil|serene|calme|sereine?)\b/i, 'Calme'],
    [/\b(cheerful|bubbly|energetic|optimistic|joyeuse?|énergique|enjouée?)\b/i, 'Énergique'],
    [/\b(shy|timid|reserved|introverted|timide|réservée?)\b/i, 'Réservée'],
    [/\b(kind|gentle|compassionate|caring|warmhearted|douce?|bienveillante?)\b/i, 'Bienveillante'],
    [/\b(stoic|cold|aloof|cool-headed|stoïque|distante?)\b/i, 'Stoïque'],
    [/\b(intelligent|brilliant|genius|clever|smart|strategic|stratège|brillante?)\b/i, 'Stratège'],
    [/\b(stubborn|determined|strong-willed|resolute|déterminée?|têtue?)\b/i, 'Déterminée'],
    [/\b(loyal|devoted|faithful|loyale?|dévouée?)\b/i, 'Loyale'],
    [/\b(curious|inquisitive|curieuse?)\b/i, 'Curieuse'],
    [/\b(confident|proud|bold|confiante?|fière?)\b/i, 'Confiante'],
    [/\b(mischievous|playful|teasing|espiègle|taquine?)\b/i, 'Espiègle'],
    [/\b(serious|strict|disciplined|sérieuse?|disciplinée?)\b/i, 'Disciplinée'],
  ],
  appearance: [
    [/\b(silver hair|white hair|platinum hair|cheveux blancs|cheveux argentés)\b/i, 'Cheveux argentés'],
    [/\b(black hair|dark hair|cheveux noirs)\b/i, 'Cheveux noirs'],
    [/\b(blonde?|golden hair|cheveux blonds)\b/i, 'Cheveux blonds'],
    [/\b(red hair|crimson hair|scarlet hair|cheveux rouges)\b/i, 'Cheveux rouges'],
    [/\b(blue hair|cyan hair|cheveux bleus)\b/i, 'Cheveux bleus'],
    [/\b(pink hair|rose hair|cheveux roses)\b/i, 'Cheveux roses'],
    [/\b(purple hair|violet hair|lavender hair|cheveux violets)\b/i, 'Cheveux violets'],
    [/\b(glasses|spectacles|lunettes)\b/i, 'Lunettes'],
    [/\b(uniform|school uniform|blazer|uniforme)\b/i, 'Uniforme'],
    [/\b(armor|armour|cloak|cape|armure)\b/i, 'Armure / cape'],
    [/\b(dress|gown|kimono|robe)\b/i, 'Tenue habillée'],
    [/\b(neko|cat ears|fox ears|oreilles de chat)\b/i, 'Attributs félin/renard'],
  ],
  archetype: [
    [/\b(tsundere)\b/i, 'Tsundere'],
    [/\b(kuudere)\b/i, 'Kuudere'],
    [/\b(dandere)\b/i, 'Dandere'],
    [/\b(deredere|genki)\b/i, 'Genki'],
    [/\b(onee-?san|big sister|mentor)\b/i, 'Mentor'],
    [/\b(ojou-?sama|noble|princess|aristocrat|princesse)\b/i, 'Noble / Princesse'],
    [/\b(detective|investigator|enquêteur|détective)\b/i, 'Détective'],
    [/\b(scholar|scientist|researcher|librarian|scientifique|érudite?)\b/i, 'Érudite'],
    [/\b(rival|anti-?hero|rivale?)\b/i, 'Rivale'],
    [/\b(mage|wizard|witch|sorcerer|sorcière|magicienne?)\b/i, 'Magicienne'],
    [/\b(knight|warrior|swordsman|swordswoman|chevalière?|épéiste)\b/i, 'Combattante'],
    [/\b(idol|singer|musician|musicienne?|chanteuse?)\b/i, 'Artiste'],
  ],
  behavior: [
    [/\b(protects?|protective|guardian|protectrice?)\b/i, 'Protectrice'],
    [/\b(helps?|supportive|caretaker|aidante?)\b/i, 'Altruiste'],
    [/\b(sarcastic|witty|deadpan|sarcastique|ironique)\b/i, 'Ironique'],
    [/\b(independent|self-reliant|indépendante?)\b/i, 'Indépendante'],
    [/\b(observant|analytical|attentive|observatrice?|analytique)\b/i, 'Observatrice'],
    [/\b(polite|formal|courteous|polie?|courtoise?)\b/i, 'Courtoise'],
    [/\b(reckless|impulsive|impulsive?|audacieuse?)\b/i, 'Audacieuse'],
    [/\b(hardworking|diligent|studious|studieuse?|appliquée?)\b/i, 'Appliquée'],
  ],
  universe: [
    [/\b(fantasy|magic|kingdom|elf|dragon|guild|dungeon|royaume|magie|fantastique)\b/i, 'Fantasy'],
    [/\b(sci-?fi|cyber|future|space|mecha|android|pilot|futur|espace)\b/i, 'Science-fiction'],
    [/\b(high school|academy|school|student|club|classroom|lycée|académie)\b/i, 'Vie scolaire'],
    [/\b(mystery|crime|murder|police|conspiracy|mystère|enquête)\b/i, 'Mystère'],
    [/\b(music|band|concert|stage|orchestra|piano|guitar|musique)\b/i, 'Musical'],
    [/\b(historical|samurai|empire|era|dynasty|historique)\b/i, 'Historique'],
    [/\b(slice of life|daily|cafe|bakery|cooking|quotidien|café)\b/i, 'Tranche de vie'],
    [/\b(supernatural|spirit|demon|shrine|curse|surnaturel|esprit)\b/i, 'Surnaturel'],
  ],
  role: [
    [/\b(protagonist|main character|heroine|hero|protagoniste|héroïne)\b/i, 'Protagoniste'],
    [/\b(leader|captain|president|commander|capitaine|présidente?|commandante?)\b/i, 'Leader'],
    [/\b(support|healer|medic|tactician|soigneuse?|tacticienne?)\b/i, 'Soutien / Tactique'],
    [/\b(student council|council|conseil des élèves)\b/i, 'Conseil des élèves'],
    [/\b(companion|partner|ally|sidekick|alliée?|compagne?)\b/i, 'Alliée'],
    [/\b(antagonist|villain|antagoniste)\b/i, 'Antagoniste'],
    [/\b(assassin|spy|agent|espionne?)\b/i, 'Agent / Espionne'],
    [/\b(guild|adventurer|hunter|chasseuse?|aventurière?)\b/i, 'Aventurière'],
  ],
};

export function isAllowedWaifuCategory(category: string): boolean {
  return (WAIFU_PICS_SFW_ALLOWLIST as readonly string[]).includes(category.toLowerCase());
}

export function isValidHttpsUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function sanitizeDescription(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;
  // Remove AniList/MAL spoiler blocks completely
  text = text.replace(/~![\s\S]*?!~/g, '');
  text = text.replace(/\[spoiler[^\]]*\][\s\S]*?\[\/spoiler\]/gi, '');
  text = text.replace(/<span[^>]*class="[^"]*spoiler[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '');
  // Replace line breaks with spaces/newlines before stripping remaining HTML
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|li)>/gi, '\n');
  text = text.replace(/<[^>]+>/g, '');
  // Remove markdown formatting like __bold__, **bold**, _italic_, *italic*, [link](url)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1');
  text = text.replace(/(__|\*\*|~~)/g, '');
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, '$1$2');
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1$2');
  // Decode common HTML entities safely
  text = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
  // Normalize whitespace & limit extreme length
  text = text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length > 720) {
    text = text.slice(0, 717).trimEnd() + '…';
  }
  return text;
}

export function extractVerifiedTraits(input: {
  description?: string | null;
  series?: string | null;
  category?: string | null;
}): CharacterTraits {
  const traits: CharacterTraits = {
    personality: [],
    appearance: [],
    archetype: [],
    behavior: [],
    universe: [],
    role: [],
  };

  const combined = [input.description || '', input.series || '', input.category || '']
    .join(' \n ')
    .trim();

  if (!combined) return traits;

  for (const axis of ALL_TRAIT_AXES) {
    const found = new Set<string>();
    for (const [regex, label] of TRAIT_PATTERNS[axis]) {
      if (regex.test(combined)) {
        found.add(label);
      }
      if (found.size >= 4) break;
    }
    traits[axis] = Array.from(found);
  }

  return traits;
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok));
}

export function buildTfIdfVectors(docs: string[]): Array<Map<string, number>> {
  const n = docs.length;
  if (n === 0) return [];
  const tokenized = docs.map(tokenizeText);
  const df = new Map<string, number>();

  for (const tokens of tokenized) {
    const unique = new Set(tokens);
    for (const term of unique) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  return tokenized.map((tokens) => {
    const tf = new Map<string, number>();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }
    const vec = new Map<string, number>();
    const total = tokens.length || 1;
    for (const [term, count] of tf.entries()) {
      const idf = Math.log((n + 1) / ((df.get(term) || 0) + 1)) + 1;
      vec.set(term, (count / total) * idf);
    }
    return vec;
  });
}

export function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const [k, v] of a.entries()) {
    magA += v * v;
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  for (const v of b.values()) magB += v * v;
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function getTraitCoverage(traits: CharacterTraits): {
  coverage: number;
  knownAxes: TraitAxisKey[];
  unknownAxes: TraitAxisKey[];
} {
  const knownAxes: TraitAxisKey[] = [];
  const unknownAxes: TraitAxisKey[] = [];
  for (const axis of ALL_TRAIT_AXES) {
    if (traits[axis] && traits[axis].length > 0) {
      knownAxes.push(axis);
    } else {
      unknownAxes.push(axis);
    }
  }
  return {
    coverage: Math.round((knownAxes.length / ALL_TRAIT_AXES.length) * 100),
    knownAxes,
    unknownAxes,
  };
}

function jaccard(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a.map((v) => v.toLowerCase()));
  const setB = new Set(b.map((v) => v.toLowerCase()));
  let inter = 0;
  for (const item of setA) {
    if (setB.has(item)) inter += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : inter / union;
}

export interface UserProfileContext {
  likedChars: CharacterRecord[];
  dislikedChars: CharacterRecord[];
  notInterestedKeys: Set<string>;
  interactionsByKey: Map<string, UserInteraction>;
}

function normalizeWeights(weights: PreferenceWeights): Record<TraitAxisKey, number> {
  const raw: Record<TraitAxisKey, number> = {
    personality: Math.max(0, weights.personality),
    appearance: Math.max(0, weights.appearance),
    archetype: Math.max(0, weights.archetype),
    behavior: Math.max(0, weights.behavior),
    universe: Math.max(0, weights.universe),
    role: Math.max(0, weights.role),
  };
  const sum = Object.values(raw).reduce((s, v) => s + v, 0);
  if (sum <= 0) {
    return {
      personality: 1 / 6,
      appearance: 1 / 6,
      archetype: 1 / 6,
      behavior: 1 / 6,
      universe: 1 / 6,
      role: 1 / 6,
    };
  }
  return {
    personality: raw.personality / sum,
    appearance: raw.appearance / sum,
    archetype: raw.archetype / sum,
    behavior: raw.behavior / sum,
    universe: raw.universe / sum,
    role: raw.role / sum,
  };
}

function aggregateTraits(chars: CharacterRecord[]): CharacterTraits {
  const agg: CharacterTraits = {
    personality: [],
    appearance: [],
    archetype: [],
    behavior: [],
    universe: [],
    role: [],
  };
  for (const axis of ALL_TRAIT_AXES) {
    const seen = new Set<string>();
    for (const c of chars) {
      for (const val of c.traits[axis] || []) seen.add(val);
    }
    agg[axis] = Array.from(seen);
  }
  return agg;
}

export function scoreCandidates(
  candidates: CharacterRecord[],
  profile: UserProfileContext,
  weights: PreferenceWeights = DEFAULT_WEIGHTS,
): ScoredCharacter[] {
  if (candidates.length === 0) return [];

  const normW = normalizeWeights(weights);
  const likedAgg = aggregateTraits(profile.likedChars);
  const dislikedAgg = aggregateTraits(profile.dislikedChars);
  const likedSeries = new Set(
    profile.likedChars.map((c) => c.series?.toLowerCase()).filter(Boolean) as string[],
  );
  const maxPop = Math.max(1, ...candidates.map((c) => c.favoritesCount || 0));

  // Build TF-IDF vectors across all candidates + liked reference docs
  const allDocs = [
    ...candidates.map((c) => `${c.name} ${c.series || ''} ${c.description} ${Object.values(c.traits).flat().join(' ')}`),
    ...profile.likedChars.map((c) => `${c.name} ${c.series || ''} ${c.description} ${Object.values(c.traits).flat().join(' ')}`),
  ];
  const vectors = buildTfIdfVectors(allDocs);
  const likedStart = candidates.length;
  const likedVecIndices = profile.likedChars.map((_, idx) => likedStart + idx);

  const hasProfile = profile.likedChars.length > 0;

  return candidates.map((candidate, idx) => {
    const { coverage, unknownAxes } = getTraitCoverage(candidate.traits);
    const reasons: string[] = [];

    // 1. Verified trait similarity — UNKNOWN/MISSING AXES ARE STRICTLY SKIPPED (NEVER PENALIZED!)
    let weightedSimSum = 0;
    let activeWeightSum = 0;
    const matchedAxisLabels: string[] = [];

    if (hasProfile) {
      for (const axis of ALL_TRAIT_AXES) {
        const candVals = candidate.traits[axis] || [];
        const userVals = likedAgg[axis] || [];
        if (candVals.length === 0 || userVals.length === 0) {
          // Do NOT add to activeWeightSum: missing data never penalizes the score!
          continue;
        }
        const sim = jaccard(candVals, userVals);
        const w = normW[axis];
        weightedSimSum += sim * w;
        activeWeightSum += w;
        if (sim > 0) {
          const shared = candVals.filter((v) => userVals.includes(v));
          if (shared.length > 0) {
            matchedAxisLabels.push(`${TRAIT_AXIS_LABELS[axis]} : ${shared.slice(0, 2).join(', ')}`);
          }
        }
      }
    }

    const traitScore = activeWeightSum > 0 ? weightedSimSum / activeWeightSum : null;

    // 2. TF-IDF text similarity against liked characters
    let textScore = 0;
    if (likedVecIndices.length > 0) {
      const targetVec = vectors[idx];
      let best = 0;
      let sum = 0;
      for (const li of likedVecIndices) {
        const s = cosineSimilarity(targetVec, vectors[li]);
        if (s > best) best = s;
        sum += s;
      }
      textScore = best * 0.65 + (sum / likedVecIndices.length) * 0.35;
    }

    // 3. Soft penalty on dislikes / not_interested (never harsh zeroing unless explicitly dismissed)
    let preferenceAdjustment = 0;
    const interaction = profile.interactionsByKey.get(candidate.charKey);
    if (interaction?.feedback === 'not_interested' || profile.notInterestedKeys.has(candidate.charKey)) {
      preferenceAdjustment -= 35;
      reasons.push('Marqué « Pas intéressé » précédemment (fortement atténué).');
    } else if (interaction?.feedback === 'dislike') {
      preferenceAdjustment -= 16;
      reasons.push('Pénalité douce suite à un retour négatif.');
    } else if (profile.dislikedChars.length > 0) {
      let dislikeOverlap = 0;
      let comparedAxes = 0;
      for (const axis of ALL_TRAIT_AXES) {
        const candVals = candidate.traits[axis] || [];
        const disVals = dislikedAgg[axis] || [];
        if (candVals.length === 0 || disVals.length === 0) continue;
        comparedAxes += 1;
        dislikeOverlap += jaccard(candVals, disVals);
      }
      if (comparedAxes > 0 && dislikeOverlap / comparedAxes > 0.25) {
        const softPen = Math.round(Math.min(12, (dislikeOverlap / comparedAxes) * 18));
        preferenceAdjustment -= softPen;
        reasons.push(`Légère atténuation (−${softPen}) : quelques traits proches d’éléments écartés.`);
      }
    }

    if (interaction?.rating && interaction.rating >= 7) {
      preferenceAdjustment += Math.min(8, interaction.rating - 5);
    }

    // 4. Discovery potential (new universe or fresh archetype)
    const isNewSeries = Boolean(candidate.series && !likedSeries.has(candidate.series.toLowerCase()));
    const hasNovelArchetype = candidate.traits.archetype.some((a) => !likedAgg.archetype.includes(a));
    let discoveryBonus = 0;
    if (hasProfile) {
      if (isNewSeries) discoveryBonus += 6;
      if (hasNovelArchetype) discoveryBonus += 4;
    }

    // Final Score Calculation (0..100)
    const popNorm = Math.log10((candidate.favoritesCount || 1) + 1) / Math.log10(maxPop + 1);
    let rawScore: number;
    if (!hasProfile) {
      // Unauthenticated / cold start: combine popularity + trait documentation without inventing taste
      rawScore = 58 + popNorm * 32 + (coverage / 100) * 6;
    } else if (traitScore === null) {
      // Candidate has zero comparable traits: rely on TF-IDF + neutral baseline + discovery (NO trait penalty!)
      rawScore = 62 + textScore * 22 + discoveryBonus * 0.8 + popNorm * 6 + preferenceAdjustment;
    } else {
      rawScore =
        46 +
        traitScore * 34 +
        textScore * 16 +
        discoveryBonus +
        popNorm * 4 +
        preferenceAdjustment;
    }

    const score = Math.max(5, Math.min(99, Math.round(rawScore)));

    // Confidence Calculation (depends on documented coverage + number of user signals)
    const sampleFactor = hasProfile ? Math.min(1, profile.likedChars.length / 4) : 0.35;
    const confidence = Math.max(
      18,
      Math.min(96, Math.round(25 + coverage * 0.48 + sampleFactor * 24)),
    );
    const confidenceLabel: 'faible' | 'moyenne' | 'élevée' =
      confidence >= 70 ? 'élevée' : confidence >= 45 ? 'moyenne' : 'faible';

    // Determine recommendation bucket for diversification
    let bucket: RecommendationBucket;
    if (!hasProfile) {
      bucket = popNorm >= 0.72 ? 'similarite_directe' : popNorm >= 0.45 ? 'decouverte_proche' : 'exploration_libre';
    } else if ((traitScore !== null && traitScore >= 0.35) || textScore >= 0.25) {
      bucket = 'similarite_directe';
    } else if (isNewSeries && (traitScore === null || traitScore >= 0.12)) {
      bucket = 'decouverte_proche';
    } else {
      bucket = 'exploration_libre';
    }

    // Build human-readable explanations
    if (!hasProfile) {
      if (candidate.favoritesCount > 0) {
        reasons.push(`Populaire auprès de la communauté (${candidate.favoritesCount.toLocaleString('fr-FR')} favoris).`);
      } else {
        reasons.push(`Sélection SFW issue de ${candidate.source === 'waifu_pics' ? 'Waifu.pics' : candidate.source === 'jikan' ? 'Jikan / MAL' : 'AniList'}.`);
      }
      if (unknownAxes.length > 0) {
        reasons.push(`${unknownAxes.length} axe(s) non renseigné(s) : neutre, aucune pénalité appliquée.`);
      }
    } else {
      if (matchedAxisLabels.length > 0) {
        reasons.push(`Affinité vérifiée — ${matchedAxisLabels.slice(0, 2).join(' · ')}.`);
      }
      if (textScore >= 0.12) {
        reasons.push(`Proximité thématique TF-IDF détectée (${Math.round(textScore * 100)} %).`);
      }
      if (isNewSeries && candidate.series) {
        reasons.push(`Nouvel univers à découvrir : ${candidate.series}.`);
      }
      if (unknownAxes.length > 0) {
        reasons.push(`${unknownAxes.length} axe(s) inconnu(s) non pénalisé(s).`);
      }
      if (reasons.length === 0) {
        reasons.push('Proposition d’exploration pour élargir votre profil.');
      }
    }

    return {
      ...candidate,
      score,
      confidence,
      confidenceLabel,
      coverage,
      unknownAxes,
      bucket,
      reasons: reasons.slice(0, 3),
      breakdown: {
        traitScore: traitScore === null ? null : Math.round(traitScore * 100),
        textScore: Math.round(textScore * 100),
        preferenceAdjustment,
        discoveryBonus,
      },
      userState: interaction,
    };
  });
}

export function diversifyRecommendations(
  scored: ScoredCharacter[],
  limit = 18,
  minThreshold = 0,
): ScoredCharacter[] {
  const filtered = scored
    .filter((item) => item.score >= minThreshold)
    .sort((a, b) => b.score - a.score);

  const direct = filtered.filter((c) => c.bucket === 'similarite_directe');
  const near = filtered.filter((c) => c.bucket === 'decouverte_proche');
  const explore = filtered.filter((c) => c.bucket === 'exploration_libre');

  const result: ScoredCharacter[] = [];
  const used = new Set<string>();

  const pushNext = (list: ScoredCharacter[], maxCount: number) => {
    let added = 0;
    for (const item of list) {
      if (result.length >= limit || added >= maxCount) break;
      if (!used.has(item.charKey)) {
        used.add(item.charKey);
        result.push(item);
        added += 1;
      }
    }
  };

  // Target mix: ~50% similarité directe, ~30% découverte proche, ~20% exploration libre
  const targetDirect = Math.ceil(limit * 0.5);
  const targetNear = Math.ceil(limit * 0.3);
  const targetExplore = Math.max(1, limit - targetDirect - targetNear);

  pushNext(direct, targetDirect);
  pushNext(near, targetNear);
  pushNext(explore, targetExplore);

  // Fill remaining slots if one bucket is smaller than target
  pushNext(filtered, limit - result.length);

  return result;
}

export function compareCharacters(
  left: CharacterRecord,
  right: CharacterRecord,
  weights: PreferenceWeights = DEFAULT_WEIGHTS,
): ComparisonResult {
  const normW = normalizeWeights(weights);
  const rows: ComparisonRow[] = [];
  const sharedTraits: string[] = [];

  let weightedSim = 0;
  let activeW = 0;
  let documentedBoth = 0;

  for (const axis of ALL_TRAIT_AXES) {
    const lv = left.traits[axis] || [];
    const rv = right.traits[axis] || [];
    if (lv.length === 0 || rv.length === 0) {
      rows.push({
        axis,
        label: TRAIT_AXIS_LABELS[axis],
        leftValues: lv,
        rightValues: rv,
        status: 'unknown',
        statusLabel: 'Inconnu (non pénalisé)',
      });
      continue;
    }

    documentedBoth += 1;
    const sim = jaccard(lv, rv);
    weightedSim += sim * normW[axis];
    activeW += normW[axis];

    const shared = lv.filter((v) => rv.includes(v));
    for (const s of shared) {
      if (!sharedTraits.includes(s)) sharedTraits.push(s);
    }

    if (sim >= 0.75) {
      rows.push({
        axis,
        label: TRAIT_AXIS_LABELS[axis],
        leftValues: lv,
        rightValues: rv,
        status: 'match',
        statusLabel: 'Commun',
      });
    } else if (sim > 0) {
      rows.push({
        axis,
        label: TRAIT_AXIS_LABELS[axis],
        leftValues: lv,
        rightValues: rv,
        status: 'partial',
        statusLabel: 'Partiel',
      });
    } else {
      rows.push({
        axis,
        label: TRAIT_AXIS_LABELS[axis],
        leftValues: lv,
        rightValues: rv,
        status: 'different',
        statusLabel: 'Distinct',
      });
    }
  }

  // Blend verified trait similarity with TF-IDF text similarity when available
  const vecs = buildTfIdfVectors([
    `${left.name} ${left.series || ''} ${left.description}`,
    `${right.name} ${right.series || ''} ${right.description}`,
  ]);
  const textSim = cosineSimilarity(vecs[0], vecs[1]);
  const traitSim = activeW > 0 ? weightedSim / activeW : null;

  const similarityPercent =
    traitSim === null
      ? Math.round(textSim * 100)
      : Math.round((traitSim * 0.75 + textSim * 0.25) * 100);

  const coveragePercent = Math.round((documentedBoth / ALL_TRAIT_AXES.length) * 100);

  const note =
    coveragePercent === 0
      ? 'Aucun axe n’est renseigné en commun sur les fiches sources : la comparaison s’appuie uniquement sur le texte disponible sans pénaliser les inconnus.'
      : `${documentedBoth} sur ${ALL_TRAIT_AXES.length} axes documentés des deux côtés. Les axes marqués « Inconnu (non pénalisé) » sont exclus du calcul.`;

  return {
    left,
    right,
    similarityPercent,
    coveragePercent,
    sharedTraits,
    rows,
    note,
  };
}
