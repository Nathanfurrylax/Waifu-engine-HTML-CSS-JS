import {
  buildCorpusModel,
  computeBm25Score,
  computePairwiseSimilarity,
  cosineSparse,
  evaluateTagPredictionGroupKFold,
  l2Normalize,
  mmrRerank,
  normalizeWeights,
  predictTagsForIndex,
  sparseDot,
  tokenizeText,
  tokenizeWithBigrams,
  trainPreferenceModel,
} from './ml.ts';
import type { CorpusModel } from './ml.ts';
import type {
  CharacterRecord,
  CharacterTraits,
  ComparisonResult,
  ComparisonRow,
  EngineMetrics,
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

// Immutable core algorithm axes — never remove or rename these 6 elements
export const TRAIT_AXIS_LABELS: Readonly<Record<TraitAxisKey, string>> = Object.freeze({
  personality: 'Personnalité',
  appearance: 'Apparence / style',
  archetype: 'Archétype',
  behavior: 'Comportement',
  universe: 'Univers / ambiance',
  role: 'Rôle narratif',
});

export const ALL_TRAIT_AXES: readonly TraitAxisKey[] = Object.freeze([
  'personality',
  'appearance',
  'archetype',
  'behavior',
  'universe',
  'role',
]);

export const DEFAULT_WEIGHTS: PreferenceWeights = {
  personality: 75,
  appearance: 50,
  archetype: 65,
  behavior: 60,
  universe: 55,
  role: 50,
  minThreshold: 0,
};

// Evidence-based dictionary strictly mapping EXPLICITLY stated terms to the 6 immutable axes.
// If no evidence is present in the source metadata/description, the axis stays empty (never invented).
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
    [/\b(reckless|impulsive|audacieuse?)\b/i, 'Audacieuse'],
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
  text = text.replace(/~![\s\S]*?!~/g, '');
  text = text.replace(/\[spoiler[^\]]*\][\s\S]*?\[\/spoiler\]/gi, '');
  text = text.replace(/<span[^>]*class="[^"]*spoiler[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|li)>/gi, '\n');
  text = text.replace(/<[^>]+>/g, '');
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1');
  text = text.replace(/(__|\*\*|~~)/g, '');
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, '$1$2');
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1$2');
  text = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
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

export { tokenizeText };

export function buildTfIdfVectors(docs: string[]): Array<Map<string, number>> {
  const n = docs.length;
  if (n === 0) return [];
  const tokenized = docs.map(tokenizeWithBigrams);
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
    for (const [term, count] of tf.entries()) {
      const idf = Math.log((n + 1) / ((df.get(term) || 0) + 1)) + 1;
      vec.set(term, (1 + Math.log(count)) * idf);
    }
    return l2Normalize(vec);
  });
}

export function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  return cosineSparse(a, b);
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

export interface UserProfileContext {
  likedChars: CharacterRecord[];
  dislikedChars: CharacterRecord[];
  notInterestedKeys: Set<string>;
  interactionsByKey: Map<string, UserInteraction>;
}

function mergePool(
  candidates: CharacterRecord[],
  extraChars: CharacterRecord[],
): CharacterRecord[] {
  const seen = new Set<string>();
  const merged: CharacterRecord[] = [];
  for (const c of candidates) {
    if (!seen.has(c.charKey)) {
      seen.add(c.charKey);
      merged.push(c);
    }
  }
  for (const c of extraChars) {
    if (!seen.has(c.charKey)) {
      seen.add(c.charKey);
      merged.push(c);
    }
  }
  return merged;
}

function synthesizeInteractions(profile: UserProfileContext): Map<string, UserInteraction> {
  const map = new Map<string, UserInteraction>(profile.interactionsByKey);
  for (const ch of profile.likedChars) {
    if (!map.has(ch.charKey)) {
      map.set(ch.charKey, { charKey: ch.charKey, isFavorite: true, rating: null, feedback: 'like' });
    }
  }
  for (const ch of profile.dislikedChars) {
    if (!map.has(ch.charKey)) {
      map.set(ch.charKey, {
        charKey: ch.charKey,
        isFavorite: false,
        rating: null,
        feedback: profile.notInterestedKeys.has(ch.charKey) ? 'not_interested' : 'dislike',
      });
    }
  }
  return map;
}

export function scoreCandidates(
  candidates: CharacterRecord[],
  profile: UserProfileContext,
  weights: PreferenceWeights = DEFAULT_WEIGHTS,
): ScoredCharacter[] {
  if (candidates.length === 0) return [];

  const normW = normalizeWeights(weights);
  const fullPool = mergePool(candidates, [...profile.likedChars, ...profile.dislikedChars]);
  const corpusModel: CorpusModel = buildCorpusModel(fullPool);
  const interactions = synthesizeInteractions(profile);
  const mlModel = trainPreferenceModel(interactions, fullPool, corpusModel, normW);

  const likedIndices: number[] = [];
  for (const liked of profile.likedChars) {
    const idx = corpusModel.indexByKey.get(liked.charKey);
    if (idx !== undefined) likedIndices.push(idx);
  }
  const hasProfile = mlModel.trained || likedIndices.length > 0;
  const coldStart = !hasProfile;

  const likedSeries = new Set(
    profile.likedChars.map((c) => c.series?.toLowerCase()).filter(Boolean) as string[],
  );

  // Precompute pairwise text/tag/trait context vs liked items for interpretable breakdowns
  return candidates.map((candidate) => {
    const poolIdx = corpusModel.indexByKey.get(candidate.charKey) ?? 0;
    const { coverage, unknownAxes } = getTraitCoverage(candidate.traits);
    const reasons: string[] = [];
    const candTags = candidate.apiTags || [];

    // 1. Multi-view nearest-neighbor similarities to user's liked characters (unknown axes strictly skipped)
    let bestTrait: number | null = null;
    let bestTag: number | null = null;
    let bestLatent: number | null = null;
    let maxText = 0;
    let maxCombined = 0;
    let neighborSupport = 0;
    let closestLikedName: string | null = null;
    const traitSamples: number[] = [];
    const tagSamples: number[] = [];
    const latentSamples: number[] = [];

    for (const li of likedIndices) {
      if (li === poolIdx) continue;
      const pw = computePairwiseSimilarity(poolIdx, li, fullPool, corpusModel, normW);
      if (pw.traitSim !== null) {
        traitSamples.push(pw.traitSim);
        if (bestTrait === null || pw.traitSim > bestTrait) bestTrait = pw.traitSim;
      }
      if (pw.tagSim !== null) {
        tagSamples.push(pw.tagSim);
        if (bestTag === null || pw.tagSim > bestTag) bestTag = pw.tagSim;
      }
      if (pw.latentSim !== null) {
        latentSamples.push(pw.latentSim);
        if (bestLatent === null || pw.latentSim > bestLatent) bestLatent = pw.latentSim;
      }
      if (pw.textSim > maxText) maxText = pw.textSim;
      if (pw.combined >= 0.05) neighborSupport += pw.combined;
      if (pw.combined > maxCombined) {
        maxCombined = pw.combined;
        closestLikedName = fullPool[li].name;
      }
    }

    const traitScore =
      traitSamples.length > 0
        ? (bestTrait ?? 0) * 0.6 + (traitSamples.reduce((s, v) => s + v, 0) / traitSamples.length) * 0.4
        : null;

    const tagScore =
      tagSamples.length > 0
        ? (bestTag ?? 0) * 0.65 + (tagSamples.reduce((s, v) => s + v, 0) / tagSamples.length) * 0.35
        : null;

    const latentScore =
      latentSamples.length > 0
        ? (bestLatent ?? 0) * 0.6 + (latentSamples.reduce((s, v) => s + v, 0) / latentSamples.length) * 0.4
        : null;

    // 2. Real Adam + Adaptive L2 Logistic Regression + Rocchio Prototype prediction
    const mlPred = mlModel.predict(candidate, poolIdx);
    const mlProb = mlModel.trained ? mlPred.probability : null;
    const rocchioNorm = mlModel.trained ? Math.max(0, Math.min(1, (mlPred.rocchioCos + 1) / 2)) : null;

    // 3. Real CSLS Bayesian k-NN + Support-Shrunk PPMI + SVD + Lift tag prediction
    const predictedTags = predictTagsForIndex(poolIdx, fullPool, corpusModel, normW, {
      maxPredictions: 5,
      kNeighbors: 12,
      learnedTagWeights: mlModel.trained ? mlModel.learnedTagWeights : undefined,
      excludeSameSeries: true,
      useCsls: true,
    });
    const likedPredicted = predictedTags.filter((p) => p.likelyLiked);

    // 4. Explicit interaction adjustment (never harsh zeroing unless explicitly dismissed)
    let preferenceAdjustment = 0;
    const interaction = profile.interactionsByKey.get(candidate.charKey);
    if (interaction?.feedback === 'not_interested' || profile.notInterestedKeys.has(candidate.charKey)) {
      preferenceAdjustment -= 40;
      reasons.push('Marqué « Pas intéressé » (fortement atténué).');
    } else if (interaction?.feedback === 'dislike') {
      preferenceAdjustment -= 14;
      reasons.push('Atténué suite à votre retour négatif.');
    }

    // 5. Novelty, Discovery Potential & UCB Uncertainty Exploration Bonus
    const novelty = hasProfile ? Math.max(0, Math.min(1, 1 - maxCombined)) : 0.5;
    const isNewSeries = Boolean(candidate.series && !likedSeries.has(candidate.series.toLowerCase()));
    const discoveryBonus = hasProfile ? Math.round((isNewSeries ? 4 : 0) + novelty * 3) : 0;
    const ucbUncertainty = hasProfile ? 1 / Math.sqrt(neighborSupport + 1) : 0;
    const ucbBonus = hasProfile && preferenceAdjustment >= 0 ? Math.round(ucbUncertainty * 4) : 0;

    // 6. Honest Score Computation
    const popNorm =
      Math.log10((candidate.favoritesCount || 0) + 10) / Math.log10(corpusModel.maxFavorites + 10);
    const tagRichness = Math.min(1, candTags.length / 8);

    let score: number;
    if (coldStart) {
      // Honest cold-start: Bayesian popularity + information completeness (NO fake 93% compatibility!)
      const bayesianPop = popNorm * 0.78 + 0.22 * (Math.log10(corpusModel.medianFavorites + 10) / Math.log10(corpusModel.maxFavorites + 10));
      const infoCompleteness = (coverage / 100) * 0.5 + tagRichness * 0.5;
      score = Math.round(Math.max(15, Math.min(95, (bayesianPop * 0.65 + infoCompleteness * 0.35) * 100)));
    } else {
      // Real ensemble: Adam L2 Logistic + Rocchio + Multi-View k-NN (6 axes, IDF tags, SVD latent, BM25/TF-IDF)
      let weightedSum = 0;
      let totalW = 0;

      if (mlProb !== null) {
        weightedSum += mlProb * 0.34;
        totalW += 0.34;
      }
      if (rocchioNorm !== null) {
        weightedSum += rocchioNorm * 0.2;
        totalW += 0.2;
      }
      if (traitScore !== null) {
        weightedSum += traitScore * 0.14;
        totalW += 0.14;
      }
      if (tagScore !== null) {
        weightedSum += tagScore * 0.14;
        totalW += 0.14;
      }
      if (latentScore !== null) {
        weightedSum += latentScore * 0.1;
        totalW += 0.1;
      }
      if (maxText > 0) {
        weightedSum += maxText * 0.08;
        totalW += 0.08;
      }

      const ensemble = totalW > 0 ? weightedSum / totalW : 0.5;
      const predLiftBoost = likedPredicted.length > 0 ? Math.min(0.06, likedPredicted.length * 0.025) : 0;
      const rawPct =
        (ensemble + predLiftBoost) * 100 + discoveryBonus * 0.55 + ucbBonus * 0.6 + preferenceAdjustment;
      score = Math.max(4, Math.min(99, Math.round(rawPct)));
    }

    // 7. Honest Confidence (reflects data coverage + API tag depth + real training sample count)
    const sampleFactor = mlModel.trained ? Math.min(1, mlModel.trainingSamples / 8) : 0;
    const rawConf =
      18 +
      coverage * 0.32 +
      tagRichness * 22 +
      (coldStart ? 0 : sampleFactor * 26);
    const confidence = Math.max(15, Math.min(95, Math.round(rawConf)));
    const confidenceLabel: 'faible' | 'moyenne' | 'élevée' =
      confidence >= 70 ? 'élevée' : confidence >= 45 ? 'moyenne' : 'faible';

    // 8. Bucket Assignment (relevance vs. novelty)
    let bucket: RecommendationBucket;
    if (coldStart) {
      bucket =
        popNorm >= 0.8 && tagRichness >= 0.5
          ? 'similarite_directe'
          : novelty >= 0.45 && tagRichness >= 0.35
            ? 'decouverte_proche'
            : 'exploration_libre';
    } else if (maxCombined >= 0.34 || (mlProb !== null && mlProb >= 0.68)) {
      bucket = 'similarite_directe';
    } else if (isNewSeries && (maxCombined >= 0.14 || likedPredicted.length > 0 || (mlProb !== null && mlProb >= 0.52))) {
      bucket = 'decouverte_proche';
    } else {
      bucket = 'exploration_libre';
    }

    // 9. Transparent, Mathematically Grounded Explanations
    const positiveFactors = mlPred.contributions
      .filter((c) => c.weight > 0.01)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 4);
    const negativeFactors = mlPred.contributions
      .filter((c) => c.weight < -0.01)
      .sort((a, b) => a.weight - b.weight)
      .slice(0, 4);

    if (coldStart) {
      if (candTags.length > 0) {
        reasons.push(`Tags API : ${candTags.slice(0, 3).join(', ')}.`);
      }
      if (predictedTags.length > 0) {
        const top = predictedTags[0];
        reasons.push(
          `Tag prédit : ${top.tag} (${top.confidence} %, lift ${top.lift}×${top.pmi > 0 ? `, PPMI ${top.pmi}` : ''}).`,
        );
      } else if (unknownAxes.length > 0) {
        reasons.push(`${unknownAxes.length} axe(s) non renseigné(s) (neutre, non pénalisé).`);
      }
      if (reasons.length < 2) {
        reasons.push('Mode exploration : aimez ou notez des fiches pour entraîner le modèle.');
      }
    } else {
      if (positiveFactors.length > 0) {
        reasons.push(
          `Facteurs positifs (régression L2) : ${positiveFactors
            .slice(0, 2)
            .map((f) => `${f.label} (+${f.weight.toFixed(2)})`)
            .join(' · ')}.`,
        );
      }
      if (closestLikedName && maxCombined >= 0.18) {
        reasons.push(
          `Voisin proche : ${closestLikedName} (similarité multi-vues ${Math.round(maxCombined * 100)} %).`,
        );
      }
      if (likedPredicted.length > 0) {
        reasons.push(
          `Tag prédit aligné : ${likedPredicted[0].tag} (${likedPredicted[0].confidence} %, lift ${likedPredicted[0].lift}×).`,
        );
      }
      if (negativeFactors.length > 0 && reasons.length < 3) {
        reasons.push(
          `Frein appris : ${negativeFactors[0].label} (${negativeFactors[0].weight.toFixed(2)}).`,
        );
      }
      if (reasons.length < 3 && unknownAxes.length > 0) {
        reasons.push(`${unknownAxes.length} axe(s) inconnu(s) ignoré(s) sans pénalité.`);
      }
    }

    return {
      ...candidate,
      score,
      coldStart,
      confidence,
      confidenceLabel,
      coverage,
      unknownAxes,
      bucket,
      reasons: reasons.slice(0, 3),
      predictedTags,
      breakdown: {
        traitScore: traitScore === null ? null : Math.round(traitScore * 100),
        textScore: Math.round(maxText * 100),
        tagScore: tagScore === null ? null : Math.round(tagScore * 100),
        latentScore: latentScore === null ? null : Math.round(latentScore * 100),
        mlProbability: mlProb === null ? null : Math.round(mlProb * 100),
        rocchioScore: rocchioNorm === null ? null : Math.round(rocchioNorm * 100),
        noveltyScore: Math.round(novelty * 100),
        preferenceAdjustment,
        discoveryBonus,
        ucbBonus,
      },
      modelFactors: mlModel.trained
        ? { positive: positiveFactors, negative: negativeFactors }
        : undefined,
      userState: interaction,
    };
  });
}

export function diversifyRecommendations(
  scored: ScoredCharacter[],
  limit = 18,
  minThreshold = 0,
): ScoredCharacter[] {
  const filtered = scored.filter((item) => item.score >= minThreshold);
  if (filtered.length <= 1) return filtered.slice(0, limit);

  // Build corpus model for true Maximal Marginal Relevance (MMR) diversity penalty
  const model = buildCorpusModel(filtered);
  const normW = normalizeWeights(DEFAULT_WEIGHTS);
  const simCache = new Map<string, number>();

  const getSim = (aKey: string, bKey: string): number => {
    const k = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
    const cached = simCache.get(k);
    if (cached !== undefined) return cached;
    const ia = model.indexByKey.get(aKey);
    const ib = model.indexByKey.get(bKey);
    if (ia === undefined || ib === undefined) return 0;
    const s = computePairwiseSimilarity(ia, ib, filtered, model, normW).combined;
    // Extra light penalty for same-series duplicates so top results span diverse works
    const sameSeries =
      filtered[ia].series &&
      filtered[ib].series &&
      filtered[ia].series!.toLowerCase() === filtered[ib].series!.toLowerCase()
        ? 0.18
        : 0;
    const val = Math.min(1, s + sameSeries);
    simCache.set(k, val);
    return val;
  };

  return mmrRerank(filtered, limit, getSim, 0.72);
}

export function compareCharacters(
  left: CharacterRecord,
  right: CharacterRecord,
  weights: PreferenceWeights = DEFAULT_WEIGHTS,
): ComparisonResult {
  const normW = normalizeWeights(weights);
  const model = buildCorpusModel([left, right]);
  const rows: ComparisonRow[] = [];
  const sharedTraits: string[] = [];

  const leftTags = left.apiTags || [];
  const rightTagLower = new Set((right.apiTags || []).map((t) => t.toLowerCase()));
  const sharedApiTags = leftTags.filter((t) => rightTagLower.has(t.toLowerCase()));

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
    const shared = lv.filter((v) => rv.includes(v));
    for (const s of shared) {
      if (!sharedTraits.includes(s)) sharedTraits.push(s);
    }

    const union = new Set([...lv.map((v) => v.toLowerCase()), ...rv.map((v) => v.toLowerCase())]).size;
    const jac = union > 0 ? shared.length / union : 0;

    if (jac >= 0.75) {
      rows.push({
        axis,
        label: TRAIT_AXIS_LABELS[axis],
        leftValues: lv,
        rightValues: rv,
        status: 'match',
        statusLabel: 'Commun',
      });
    } else if (jac > 0) {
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

  const pw = computePairwiseSimilarity(0, 1, [left, right], model, normW);
  const tagSimilarityPercent =
    pw.tagSim === null ? null : Math.round(sparseDot(model.tagVectors[0], model.tagVectors[1]) * 100);
  const latentSimilarityPercent = pw.latentSim === null ? null : Math.round(pw.latentSim * 100);
  const textSimilarityPercent = Math.round(
    (sparseDot(model.textVectors[0], model.textVectors[1]) * 0.6 +
      ((computeBm25Score(model.bm25TermFreqs[0], 1, model) + computeBm25Score(model.bm25TermFreqs[1], 0, model)) / 2) *
        0.4) *
      100,
  );
  const similarityPercent = Math.round(pw.combined * 100);
  const coveragePercent = Math.round((documentedBoth / ALL_TRAIT_AXES.length) * 100);

  const note =
    coveragePercent === 0
      ? 'Aucun axe n’est renseigné en commun sur les fiches sources : la similarité s’appuie sur les tags API (cosinus IDF) et le texte (BM25 + TF-IDF) sans pénaliser les inconnus.'
      : `${documentedBoth} sur ${ALL_TRAIT_AXES.length} axes documentés des deux côtés. Les axes marqués « Inconnu (non pénalisé) » sont exclus du calcul.`;

  return {
    left,
    right,
    similarityPercent,
    coveragePercent,
    sharedTraits,
    sharedApiTags,
    tagSimilarityPercent,
    latentSimilarityPercent,
    textSimilarityPercent,
    rows,
    note,
  };
}

export function computeEngineMetrics(
  corpus: CharacterRecord[],
  profile: UserProfileContext,
  weights: PreferenceWeights = DEFAULT_WEIGHTS,
): EngineMetrics {
  const normW = normalizeWeights(weights);
  const model = buildCorpusModel(corpus);
  const evaluation = evaluateTagPredictionGroupKFold(corpus, normW, 5, 80);
  const interactions = synthesizeInteractions(profile);
  const userModel = trainPreferenceModel(interactions, corpus, model, normW);

  return {
    algorithm:
      'Ensemble hybride v2 : Régression logistique Adam L2 adaptative + Rocchio + k-NN CSLS multi-vues (6 axes IDF, Tags IDF/Rank, SVD latent, BM25/TF-IDF) + PPMI/Lift + UCB + MMR',
    corpusSize: corpus.length,
    taggedCharacters: corpus.filter((c) => (c.apiTags || []).length > 0).length,
    uniqueTags: model.tagDf.size,
    uniqueTerms: model.tokenIdf.size,
    svdDimensions: model.svdDim,
    evaluation,
    userModel: {
      trained: userModel.trained,
      optimizer: userModel.optimizer,
      trainingSamples: userModel.trainingSamples,
      positiveSamples: userModel.positiveSamples,
      negativeSamples: userModel.negativeSamples,
      activeFeatures: userModel.activeFeatures,
      trainLoss: userModel.trainLoss,
      brierScore: userModel.brierScore,
      rankingAuc: userModel.rankingAuc,
      regularizationLambda: userModel.regularizationLambda,
      topPositiveFeatures: userModel.topPositiveFeatures,
      topNegativeFeatures: userModel.topNegativeFeatures,
    },
  };
}
