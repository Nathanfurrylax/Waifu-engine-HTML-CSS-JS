import type {
  CharacterRecord,
  FeatureContribution,
  PredictedTag,
  PreferenceWeights,
  TraitAxisKey,
  UserInteraction,
} from './types.ts';

export const IMMUTABLE_AXES: readonly TraitAxisKey[] = Object.freeze([
  'personality',
  'appearance',
  'archetype',
  'behavior',
  'universe',
  'role',
]);

const AXIS_LABELS_FR: Readonly<Record<TraitAxisKey, string>> = Object.freeze({
  personality: 'Personnalité',
  appearance: 'Apparence / style',
  archetype: 'Archétype',
  behavior: 'Comportement',
  universe: 'Univers / ambiance',
  role: 'Rôle narratif',
});

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'into', 'about', 'after',
  'before', 'during', 'while', 'where', 'when', 'which', 'their', 'there', 'they',
  'them', 'have', 'has', 'had', 'were', 'was', 'are', 'but', 'not', 'you', 'your',
  'she', 'her', 'hers', 'him', 'his', 'who', 'will', 'can', 'could', 'would',
  'should', 'also', 'very', 'more', 'most', 'only', 'just', 'like', 'even', 'been',
  'being', 'over', 'such', 'than', 'then', 'once', 'some', 'many', 'other', 'each',
  'its', 'own', 'all', 'any', 'both', 'out', 'off', 'one', 'two', 'yet', 'may',
  'les', 'des', 'une', 'est', 'sont', 'pour', 'dans', 'par', 'sur', 'avec', 'plus',
  'tout', 'tous', 'elle', 'lui', 'son', 'ses', 'leur', 'leurs', 'mais', 'comme',
  'pas', 'qui', 'que', 'quoi', 'dont', 'aux', 'ces', 'cet', 'cette', 'etre', 'être',
]);

const MUTUALLY_EXCLUSIVE_TAGS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['female protagonist', 'male protagonist'],
  ['primarily female cast', 'primarily male cast'],
  ['primarily teen cast', 'primarily adult cast'],
]);

// ============================================================================
// 1. Text Processing, Stemming, Bigrams, Sublinear TF-IDF & Okapi BM25
// ============================================================================

export function stemToken(raw: string): string {
  let t = raw;
  if (t.length <= 4) return t;
  if (t.endsWith('ies') && t.length > 5) return `${t.slice(0, -3)}y`;
  if (t.endsWith('ing') && t.length > 6) return t.slice(0, -3);
  if (t.endsWith('tion') && t.length > 6) return t.slice(0, -3);
  if (t.endsWith('ment') && t.length > 6) return t.slice(0, -4);
  if (t.endsWith('ness') && t.length > 6) return t.slice(0, -4);
  if (t.endsWith('able') && t.length > 6) return t.slice(0, -4);
  if (t.endsWith('ers') && t.length > 5) return t.slice(0, -2);
  if (t.endsWith('ed') && t.length > 5) return t.slice(0, -2);
  if (t.endsWith('es') && t.length > 5 && !t.endsWith('ses')) return t.slice(0, -2);
  if (t.endsWith('s') && t.length > 4 && !t.endsWith('ss') && !t.endsWith('us')) return t.slice(0, -1);
  return t;
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^-+|-+$/g, ''))
    .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok));
}

export function tokenizeWithBigrams(text: string): string[] {
  const unigrams = tokenizeText(text).map(stemToken);
  const terms: string[] = [...unigrams];
  for (let i = 0; i < unigrams.length - 1; i += 1) {
    if (unigrams[i] !== unigrams[i + 1]) {
      terms.push(`${unigrams[i]}_${unigrams[i + 1]}`);
    }
  }
  return terms;
}

export function l2Normalize(vec: Map<string, number>): Map<string, number> {
  let sq = 0;
  for (const v of vec.values()) sq += v * v;
  if (sq <= 0) return new Map();
  const norm = Math.sqrt(sq);
  const out = new Map<string, number>();
  for (const [k, v] of vec.entries()) out.set(k, v / norm);
  return out;
}

export function sparseDot(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let sum = 0;
  for (const [k, v] of small.entries()) {
    const bv = big.get(k);
    if (bv !== undefined) sum += v * bv;
  }
  return sum;
}

export function cosineSparse(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let ma = 0;
  let mb = 0;
  for (const [k, v] of a.entries()) {
    ma += v * v;
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  for (const v of b.values()) mb += v * v;
  if (ma <= 0 || mb <= 0) return 0;
  return dot / (Math.sqrt(ma) * Math.sqrt(mb));
}

export function normalizeWeights(weights: PreferenceWeights): Record<TraitAxisKey, number> {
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

// ============================================================================
// 2. Corpus Index: Sublinear TF-IDF + BM25 + IDF Tags + PPMI Co-occurrence
// ============================================================================

export interface CorpusModel {
  size: number;
  indexByKey: Map<string, number>;
  // Text (TF-IDF L2 + BM25)
  tokenIdf: Map<string, number>;
  textVectors: Array<Map<string, number>>; // L2-normalized sublinear TF-IDF
  bm25TermFreqs: Array<Map<string, number>>;
  bm25DocLens: number[];
  bm25AvgLen: number;
  bm25Idf: Map<string, number>;
  // Tags (IDF + real API rank + PPMI co-occurrence)
  tagDisplay: Map<string, string>;
  tagDf: Map<string, number>;
  tagIdf: Map<string, number>;
  tagPrior: Map<string, number>; // Laplace-smoothed base rate P(t)
  tagVectors: Array<Map<string, number>>; // L2-normalized rank*IDF vectors
  tagCooc: Map<string, Map<string, number>>; // Symmetric weighted co-occurrence
  tagWeightedTotal: number;
  ppmi: Map<string, Map<string, number>>; // Shifted Positive PMI
  // Immutable 6-axis traits (IDF per axis:value)
  traitIdf: Map<string, number>;
  // Popularity distribution (Bayesian baseline for cold-start)
  maxFavorites: number;
  medianFavorites: number;
}

export function getTagRankWeight(char: CharacterRecord, rawTag: string): number {
  const ranks = char.apiTagRanks;
  if (!ranks) return 1.0;
  const key = rawTag.toLowerCase();
  const val = ranks[rawTag] ?? ranks[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0.85;
  // Normalize 0..100 rank smoothly into [0.45, 1.0] so genres & high-rank tags both contribute cleanly
  return 0.45 + Math.max(0, Math.min(100, val)) / 100 * 0.55;
}

function buildCharDocumentText(c: CharacterRecord): string {
  // Note: Exclude exact raw tag list dilution from pure text so textView and tagView stay complementary
  return `${c.name} ${c.series || ''} ${c.description || ''}`;
}

export function buildCorpusModel(chars: CharacterRecord[]): CorpusModel {
  const n = chars.length;
  const indexByKey = new Map<string, number>();
  chars.forEach((c, i) => indexByKey.set(c.charKey, i));

  // --- Text TF-IDF + BM25 ---
  const tokenizedDocs = chars.map((c) => tokenizeWithBigrams(buildCharDocumentText(c)));
  const tokenDf = new Map<string, number>();
  const bm25TermFreqs: Array<Map<string, number>> = [];
  const bm25DocLens: number[] = [];
  let totalLen = 0;

  for (const tokens of tokenizedDocs) {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    bm25TermFreqs.push(tf);
    bm25DocLens.push(tokens.length);
    totalLen += tokens.length;
    for (const t of tf.keys()) tokenDf.set(t, (tokenDf.get(t) || 0) + 1);
  }
  const bm25AvgLen = n > 0 ? totalLen / n : 1;

  const tokenIdf = new Map<string, number>();
  const bm25Idf = new Map<string, number>();
  for (const [term, df] of tokenDf.entries()) {
    tokenIdf.set(term, Math.log((n + 1) / (df + 1)) + 1);
    // Standard Lucene BM25 smoothed IDF (always positive)
    bm25Idf.set(term, Math.log(1 + (n - df + 0.5) / (df + 0.5)));
  }

  const textVectors = bm25TermFreqs.map((tf) => {
    const vec = new Map<string, number>();
    for (const [term, count] of tf.entries()) {
      const subTf = 1 + Math.log(count); // sublinear TF scaling
      const isBigram = term.includes('_');
      vec.set(term, subTf * (tokenIdf.get(term) || 1) * (isBigram ? 1.15 : 1.0));
    }
    return l2Normalize(vec);
  });

  // --- Verified API Tags: IDF + Co-occurrence + Shrunk PPMI ---
  const tagDisplay = new Map<string, string>();
  const tagDf = new Map<string, number>();
  const tagCooc = new Map<string, Map<string, number>>();
  const tagNodeWeight = new Map<string, number>();
  let tagWeightedTotal = 0;

  for (const ch of chars) {
    const tags = ch.apiTags || [];
    const unique = new Map<string, number>();
    for (const raw of tags) {
      const key = raw.toLowerCase().trim();
      if (!key) continue;
      if (!tagDisplay.has(key)) tagDisplay.set(key, raw.trim());
      const rw = getTagRankWeight(ch, raw);
      const prev = unique.get(key) || 0;
      if (rw > prev) unique.set(key, rw);
    }

    const entries = Array.from(unique.entries());
    for (const [tk, rw] of entries) {
      tagDf.set(tk, (tagDf.get(tk) || 0) + 1);
      tagNodeWeight.set(tk, (tagNodeWeight.get(tk) || 0) + rw);
      tagWeightedTotal += rw;
    }
    for (let a = 0; a < entries.length; a += 1) {
      const [ta, wa] = entries[a];
      let row = tagCooc.get(ta);
      if (!row) {
        row = new Map<string, number>();
        tagCooc.set(ta, row);
      }
      for (let b = a + 1; b < entries.length; b += 1) {
        const [tb, wb] = entries[b];
        const co = Math.sqrt(wa * wb);
        row.set(tb, (row.get(tb) || 0) + co);
        let rowB = tagCooc.get(tb);
        if (!rowB) {
          rowB = new Map<string, number>();
          tagCooc.set(tb, rowB);
        }
        rowB.set(ta, (rowB.get(ta) || 0) + co);
      }
    }
  }

  const tagIdf = new Map<string, number>();
  const tagPrior = new Map<string, number>();
  const taggedDocsCount = Math.max(1, chars.filter((c) => (c.apiTags || []).length > 0).length);

  for (const [tk, df] of tagDf.entries()) {
    tagIdf.set(tk, Math.log((taggedDocsCount + 1) / (df + 1)) + 1);
    // Laplace-smoothed base rate prior P(t)
    tagPrior.set(tk, (df + 0.5) / (taggedDocsCount + 1));
  }

  const tagVectors = chars.map((ch) => {
    const vec = new Map<string, number>();
    for (const raw of ch.apiTags || []) {
      const tk = raw.toLowerCase().trim();
      if (!tk) continue;
      const rw = getTagRankWeight(ch, raw);
      const idf = tagIdf.get(tk) || 1;
      vec.set(tk, Math.max(vec.get(tk) || 0, rw * idf));
    }
    return l2Normalize(vec);
  });

  // Compute Bayesian-shrunk Positive Pointwise Mutual Information (PPMI)
  // Using doc-level probabilities with shrinkage prevents 1-off rare tags from dominating
  const ppmi = new Map<string, Map<string, number>>();
  const shrinkageAlpha = 1.5;
  for (const [ta, row] of tagCooc.entries()) {
    const dfA = tagDf.get(ta) || 1;
    const pA = dfA / taggedDocsCount;
    const pRow = new Map<string, number>();
    for (const [tb, coWeight] of row.entries()) {
      const dfB = tagDf.get(tb) || 1;
      const pB = dfB / taggedDocsCount;
      const pAB = (coWeight + 0.05) / (taggedDocsCount + 0.5);
      const rawPmi = Math.log2(pAB / Math.max(1e-9, pA * pB));
      // Discount rare co-occurrences smoothly (Church & Hanks / Levy & Goldberg style shrinkage)
      const supportDiscount = coWeight / (coWeight + shrinkageAlpha);
      const value = Math.max(0, rawPmi * supportDiscount);
      if (value > 0.05) pRow.set(tb, value);
    }
    if (pRow.size > 0) ppmi.set(ta, pRow);
  }

  // --- Immutable 6-axis Trait IDF ---
  const traitDf = new Map<string, number>();
  for (const ch of chars) {
    for (const axis of IMMUTABLE_AXES) {
      const vals = ch.traits[axis] || [];
      const seen = new Set(vals.map((v) => v.toLowerCase()));
      for (const v of seen) {
        const key = `${axis}:${v}`;
        traitDf.set(key, (traitDf.get(key) || 0) + 1);
      }
    }
  }
  const traitIdf = new Map<string, number>();
  for (const [key, df] of traitDf.entries()) {
    traitIdf.set(key, Math.log((n + 1) / (df + 1)) + 1);
  }

  const favs = chars.map((c) => Math.max(0, c.favoritesCount || 0)).sort((a, b) => a - b);
  const maxFavorites = favs.length > 0 ? Math.max(1, favs[favs.length - 1]) : 1;
  const medianFavorites = favs.length > 0 ? favs[Math.floor(favs.length / 2)] : 1;

  return {
    size: n,
    indexByKey,
    tokenIdf,
    textVectors,
    bm25TermFreqs,
    bm25DocLens,
    bm25AvgLen,
    bm25Idf,
    tagDisplay,
    tagDf,
    tagIdf,
    tagPrior,
    tagVectors,
    tagCooc,
    tagWeightedTotal,
    ppmi,
    traitIdf,
    maxFavorites,
    medianFavorites,
  };
}

// ============================================================================
// 3. Multi-View Similarity (BM25 + TF-IDF + IDF Tags + 6 Immutable Axes)
// ============================================================================

export function computeBm25Score(
  queryTerms: Map<string, number>,
  docIdx: number,
  model: CorpusModel,
  k1 = 1.5,
  b = 0.75,
): number {
  const docTf = model.bm25TermFreqs[docIdx];
  if (!docTf || docTf.size === 0 || queryTerms.size === 0) return 0;
  const docLen = model.bm25DocLens[docIdx] || 1;
  const avgLen = Math.max(1, model.bm25AvgLen);

  let score = 0;
  let maxPossible = 0;
  for (const [term, qWeight] of queryTerms.entries()) {
    const idf = model.bm25Idf.get(term);
    if (!idf) continue;
    maxPossible += qWeight * idf * (k1 + 1);
    const tf = docTf.get(term) || 0;
    if (tf > 0) {
      const denom = tf + k1 * (1 - b + b * (docLen / avgLen));
      score += qWeight * idf * ((tf * (k1 + 1)) / denom);
    }
  }
  return maxPossible > 0 ? Math.min(1, score / maxPossible) : 0;
}

export interface PairwiseSimilarity {
  combined: number;
  traitSim: number | null;
  tagSim: number | null;
  textSim: number;
  sharedTagCount: number;
}

export function computeTraitAxisCosine(
  a: CharacterRecord,
  b: CharacterRecord,
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
): number | null {
  let wSimSum = 0;
  let wSum = 0;

  for (const axis of IMMUTABLE_AXES) {
    const av = a.traits[axis] || [];
    const bv = b.traits[axis] || [];
    // Strictly ignore unknown/missing axes — NEVER penalize
    if (av.length === 0 || bv.length === 0) continue;

    const vecA = new Map<string, number>();
    const vecB = new Map<string, number>();
    for (const v of av) {
      const key = `${axis}:${v.toLowerCase()}`;
      vecA.set(key, model.traitIdf.get(key) || 1);
    }
    for (const v of bv) {
      const key = `${axis}:${v.toLowerCase()}`;
      vecB.set(key, model.traitIdf.get(key) || 1);
    }
    const cos = cosineSparse(vecA, vecB);
    wSimSum += cos * normW[axis];
    wSum += normW[axis];
  }

  return wSum > 0 ? wSimSum / wSum : null;
}

export function computePairwiseSimilarity(
  idxA: number,
  idxB: number,
  chars: CharacterRecord[],
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
): PairwiseSimilarity {
  const a = chars[idxA];
  const b = chars[idxB];

  // 1. Immutable 6-axis IDF-weighted cosine (missing axes masked out)
  const traitSim = computeTraitAxisCosine(a, b, model, normW);

  // 2. Real API Tag IDF+Rank cosine with significance shrinkage
  const tagVecA = model.tagVectors[idxA];
  const tagVecB = model.tagVectors[idxB];
  let tagSim: number | null = null;
  let sharedTagCount = 0;
  if (tagVecA.size > 0 && tagVecB.size > 0) {
    const rawCos = sparseDot(tagVecA, tagVecB);
    for (const k of tagVecA.keys()) {
      if (tagVecB.has(k)) sharedTagCount += 1;
    }
    // Significance shrinkage: 1 shared ubiquitous tag alone cannot yield 0.90 similarity
    const shrinkage = sharedTagCount / (sharedTagCount + 1.0);
    tagSim = rawCos * shrinkage;
  }

  // 3. Text similarity: sublinear TF-IDF cosine + symmetric BM25 blend
  const textCos = sparseDot(model.textVectors[idxA], model.textVectors[idxB]);
  const bm25AB = computeBm25Score(model.bm25TermFreqs[idxA], idxB, model);
  const bm25BA = computeBm25Score(model.bm25TermFreqs[idxB], idxA, model);
  const bm25Sym = (bm25AB + bm25BA) / 2;
  const textSim = textCos * 0.6 + bm25Sym * 0.4;

  // Dynamic weight renormalization over ONLY the available views (unknowns never penalize)
  let total = 0;
  let weight = 0;
  if (traitSim !== null) {
    total += traitSim * 0.35;
    weight += 0.35;
  }
  if (tagSim !== null) {
    total += tagSim * 0.45;
    weight += 0.45;
  }
  if (model.textVectors[idxA].size > 0 && model.textVectors[idxB].size > 0) {
    total += textSim * 0.2;
    weight += 0.2;
  }

  const combined = weight > 0 ? total / weight : 0;
  return { combined, traitSim, tagSim, textSim, sharedTagCount };
}

// ============================================================================
// 4. Conditional Tag Prediction: Bayesian k-NN Posterior + PPMI + Lift
// ============================================================================

function buildExcludedTags(candidate: CharacterRecord): Set<string> {
  const existing = new Set((candidate.apiTags || []).map((t) => t.toLowerCase().trim()));
  const excluded = new Set<string>(existing);
  const genderLower = (candidate.gender || '').toLowerCase();

  if (genderLower === 'female') excluded.add('male protagonist');
  if (genderLower === 'male') excluded.add('female protagonist');

  for (const [a, b] of MUTUALLY_EXCLUSIVE_TAGS) {
    if (existing.has(a)) excluded.add(b);
    if (existing.has(b)) excluded.add(a);
  }
  return excluded;
}

export function predictTagsForIndex(
  targetIdx: number,
  chars: CharacterRecord[],
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
  options?: {
    maxPredictions?: number;
    kNeighbors?: number;
    learnedTagWeights?: Map<string, number>;
    overrideCandidate?: CharacterRecord;
    overrideTagVec?: Map<string, number>;
    skipKey?: string;
    excludeSameSeries?: boolean;
  },
): PredictedTag[] {
  const candidate = options?.overrideCandidate || chars[targetIdx];
  if (!candidate) return [];

  const maxPredictions = options?.maxPredictions ?? 5;
  const kNeighbors = options?.kNeighbors ?? 8;
  const excluded = buildExcludedTags(candidate);
  const candSeriesLower = (candidate.series || '').toLowerCase().trim();
  const candTagVec = options?.overrideTagVec || model.tagVectors[targetIdx];
  const candTagKeys = Array.from(candTagVec.keys());
  const hasCandTags = candTagKeys.length > 0;

  // Find top-K nearest neighbors using multi-view similarity (sharp kernel weighting)
  const neighbors: Array<{ idx: number; sim: number; weight: number }> = [];
  for (let j = 0; j < chars.length; j += 1) {
    if (j === targetIdx && !options?.overrideCandidate) continue;
    const other = chars[j];
    if (!other || (options?.skipKey && other.charKey === options.skipKey)) continue;
    if ((other.apiTags || []).length === 0) continue;
    if (
      options?.excludeSameSeries &&
      candSeriesLower &&
      (other.series || '').toLowerCase().trim() === candSeriesLower
    ) {
      continue;
    }

    let sim: number;
    if (options?.overrideCandidate) {
      // LOO-CV path: compare masked candidate vector directly without touching corpus tag matrix
      const traitSim = computeTraitAxisCosine(candidate, other, model, normW);
      let tagSim: number | null = null;
      if (candTagVec.size > 0 && model.tagVectors[j].size > 0) {
        const rawCos = sparseDot(candTagVec, model.tagVectors[j]);
        let shared = 0;
        for (const tk of candTagVec.keys()) {
          if (model.tagVectors[j].has(tk)) shared += 1;
        }
        tagSim = rawCos * (shared / (shared + 1.0));
      }
      const textSim =
        model.textVectors[targetIdx].size > 0 && model.textVectors[j].size > 0
          ? sparseDot(model.textVectors[targetIdx], model.textVectors[j]) * 0.6 +
            computeBm25Score(model.bm25TermFreqs[targetIdx], j, model) * 0.4
          : 0;

      let sum = 0;
      let w = 0;
      if (traitSim !== null) {
        sum += traitSim * 0.35;
        w += 0.35;
      }
      if (tagSim !== null) {
        sum += tagSim * 0.45;
        w += 0.45;
      }
      if (textSim > 0) {
        sum += textSim * 0.2;
        w += 0.2;
      }
      sim = w > 0 ? sum / w : 0;
    } else {
      sim = computePairwiseSimilarity(targetIdx, j, chars, model, normW).combined;
    }

    if (sim >= 0.06) {
      // Exponential kernel sharpness (gamma = 1.6) so truly close neighbors outweigh weak matches
      neighbors.push({ idx: j, sim, weight: Math.pow(sim, 1.6) });
    }
  }

  neighbors.sort((a, b) => b.sim - a.sim);
  const topN = neighbors.slice(0, kNeighbors);
  const totalW = topN.reduce((s, n) => s + n.weight, 0);

  // Collect candidate tags from both k-NN neighborhood AND PPMI co-occurrence graph
  const candidatesMap = new Map<
    string,
    { weightedHit: number; hitCount: number; sources: Array<{ name: string; w: number }> }
  >();

  for (const nb of topN) {
    const ch = chars[nb.idx];
    for (const raw of ch.apiTags || []) {
      const tk = raw.toLowerCase().trim();
      if (!tk || excluded.has(tk)) continue;
      const rw = getTagRankWeight(ch, raw);
      let entry = candidatesMap.get(tk);
      if (!entry) {
        entry = { weightedHit: 0, hitCount: 0, sources: [] };
        candidatesMap.set(tk, entry);
      }
      entry.weightedHit += nb.weight * rw;
      entry.hitCount += 1;
      entry.sources.push({ name: ch.name, w: nb.weight * rw });
    }
  }

  // Also include strong PPMI co-occurring tags that might not be in the top-K alone
  if (hasCandTags) {
    for (const srcTag of candTagKeys) {
      const row = model.ppmi.get(srcTag);
      if (!row) continue;
      for (const [tk, val] of row.entries()) {
        if (excluded.has(tk) || val < 0.35) continue;
        if (!candidatesMap.has(tk)) {
          candidatesMap.set(tk, { weightedHit: 0, hitCount: 0, sources: [] });
        }
      }
    }
  }

  if (candidatesMap.size === 0) return [];

  // Bayesian shrinkage constant toward corpus prior P(t)
  const alphaPrior = 0.25;
  const results: Array<PredictedTag & { rankScore: number }> = [];

  for (const [tk, entry] of candidatesMap.entries()) {
    const prior = model.tagPrior.get(tk) ?? 1 / Math.max(2, model.size + 1);
    const knnPosterior =
      totalW > 0
        ? (entry.weightedHit + alphaPrior * prior) / (totalW + alphaPrior)
        : prior;

    // Mean PPMI with candidate's verified tags (positive associative strength)
    let pmiSum = 0;
    let pmiHits = 0;
    if (hasCandTags) {
      for (const srcTag of candTagKeys) {
        const val = model.ppmi.get(srcTag)?.get(tk);
        if (val !== undefined && val > 0) {
          pmiSum += val;
          pmiHits += 1;
        }
      }
    }
    const meanPmi = hasCandTags ? pmiSum / Math.max(1, Math.min(candTagKeys.length, 4)) : 0;

    // Statistical lift: how much more likely is this tag here than at random in the corpus?
    // For pure PPMI candidates (not in top-K neighbors), derive lift from meanPmi = log2(P(t|u)/P(t))
    const rawLift = entry.hitCount > 0 ? (prior > 0 ? knnPosterior / prior : 1) : Math.pow(2, meanPmi);
    const lift = Math.min(12, Math.max(0.1, rawLift));

    // Reject weak or anti-correlated tags (lift < 1.05 or generic ubiquitous noise)
    if (entry.hitCount > 0 && lift < 1.05 && meanPmi < 0.35) continue;
    if (prior >= 0.4 && lift < 1.18 && meanPmi < 0.3) continue;
    if (entry.hitCount === 0 && meanPmi < 0.65) continue;

    // Calibrated combined posterior probability (NO artificial inflation!)
    const pmiProb = Math.min(0.85, meanPmi / (meanPmi + 1.4));
    const calibratedProb = hasCandTags
      ? entry.hitCount > 0
        ? 0.68 * knnPosterior + 0.32 * pmiProb
        : 0.62 * pmiProb
      : knnPosterior;

    const confidence = Math.max(8, Math.min(95, Math.round(calibratedProb * 100)));

    // Rank score rewards BOTH high posterior AND meaningful lift / PPMI specificity
    const liftFactor = Math.log2(1 + Math.max(0.1, lift));
    const learnedWeight = options?.learnedTagWeights?.get(tk) ?? null;
    const likelyLiked = learnedWeight !== null && learnedWeight > 0.03;
    const prefBoost = likelyLiked ? 1 + Math.min(0.35, learnedWeight * 0.25) : 1;
    const rankScore = (0.55 * calibratedProb + 0.25 * pmiProb + 0.2 * Math.min(1, liftFactor / 2.2)) * prefBoost;

    // Sort source neighbors by actual contribution weight
    const topSources = entry.sources
      .sort((a, b) => b.w - a.w)
      .reduce<string[]>((acc, s) => {
        if (acc.length < 2 && !acc.includes(s.name)) acc.push(s.name);
        return acc;
      }, []);

    results.push({
      tag: model.tagDisplay.get(tk) || tk,
      confidence,
      lift: Math.round(lift * 10) / 10,
      pmi: Math.round(meanPmi * 100) / 100,
      fromCharacters: topSources,
      likelyLiked,
      learnedWeight: learnedWeight !== null ? Math.round(learnedWeight * 100) / 100 : null,
      rankScore,
    });
  }

  return results
    .sort((a, b) => {
      if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
      return b.confidence - a.confidence;
    })
    .slice(0, maxPredictions)
    .map(({ rankScore: _r, ...rest }) => rest);
}

// ============================================================================
// 5. Real Online Preference Learner: L2 Logistic Regression + Rocchio Centroid
// ============================================================================

export interface LearnedPreferenceModel {
  trained: boolean;
  trainingSamples: number;
  positiveSamples: number;
  negativeSamples: number;
  activeFeatures: number;
  trainLoss: number | null;
  regularizationLambda: number;
  topPositiveFeatures: FeatureContribution[];
  topNegativeFeatures: FeatureContribution[];
  learnedTagWeights: Map<string, number>;
  predict: (
    char: CharacterRecord,
    idx: number,
  ) => {
    probability: number;
    logit: number;
    rocchioCos: number;
    contributions: FeatureContribution[];
  };
}

interface FeatureMeta {
  label: string;
  kind: 'trait' | 'tag' | 'series' | 'text';
}

function interactionToTarget(inter: UserInteraction): number | null {
  const parts: number[] = [];
  if (inter.rating !== null && Number.isFinite(inter.rating)) {
    parts.push((Math.max(1, Math.min(10, inter.rating)) - 5.5) / 4.5);
  }
  if (inter.feedback === 'not_interested') {
    parts.push(-1.0);
  } else if (inter.feedback === 'dislike') {
    parts.push(-0.75);
  } else if (inter.feedback === 'like') {
    parts.push(0.85);
  } else if (inter.feedback === 'neutral') {
    parts.push(0.0);
  }
  if (inter.isFavorite) {
    parts.push(1.0);
  }
  if (parts.length === 0) return null;
  const avg = parts.reduce((s, v) => s + v, 0) / parts.length;
  return Math.max(-1, Math.min(1, avg));
}

function buildFeatureVector(
  char: CharacterRecord,
  idx: number,
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
  metaRegistry?: Map<string, FeatureMeta>,
): Map<string, number> {
  const vec = new Map<string, number>();

  // 1. Immutable 6-axis features scaled by user slider weights
  for (const axis of IMMUTABLE_AXES) {
    const vals = char.traits[axis] || [];
    const axisScale = Math.sqrt(Math.max(0.05, normW[axis] * 6));
    for (const v of vals) {
      const fKey = `trait:${axis}:${v.toLowerCase()}`;
      const idf = model.traitIdf.get(`${axis}:${v.toLowerCase()}`) || 1;
      vec.set(fKey, idf * axisScale * 0.9);
      if (metaRegistry && !metaRegistry.has(fKey)) {
        metaRegistry.set(fKey, { label: `${AXIS_LABELS_FR[axis]} : ${v}`, kind: 'trait' });
      }
    }
  }

  // 2. Real API tags weighted by IDF and API rank
  const tVec = model.tagVectors[idx];
  if (tVec) {
    for (const [tk, weight] of tVec.entries()) {
      const fKey = `tag:${tk}`;
      vec.set(fKey, weight * 1.4);
      if (metaRegistry && !metaRegistry.has(fKey)) {
        metaRegistry.set(fKey, { label: `Tag ${model.tagDisplay.get(tk) || tk}`, kind: 'tag' });
      }
    }
  }

  // 3. Series feature (mild weight so recommendations still explore beyond one franchise)
  if (char.series) {
    const sk = char.series.toLowerCase().trim();
    const fKey = `series:${sk}`;
    vec.set(fKey, 0.55);
    if (metaRegistry && !metaRegistry.has(fKey)) {
      metaRegistry.set(fKey, { label: `Série : ${char.series}`, kind: 'series' });
    }
  }

  // 4. Top-10 informative TF-IDF / bigram terms
  const textVec = model.textVectors[idx];
  if (textVec && textVec.size > 0) {
    const topTerms = Array.from(textVec.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    for (const [tok, w] of topTerms) {
      const fKey = `tok:${tok}`;
      vec.set(fKey, w * 0.55);
      if (metaRegistry && !metaRegistry.has(fKey)) {
        metaRegistry.set(fKey, { label: `Terme « ${tok.replace(/_/g, ' ')} »`, kind: 'text' });
      }
    }
  }

  return l2Normalize(vec);
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

export function trainPreferenceModel(
  interactionsByKey: Map<string, UserInteraction>,
  chars: CharacterRecord[],
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
): LearnedPreferenceModel {
  const lambda = 0.35;
  const metaRegistry = new Map<string, FeatureMeta>();

  const examples: Array<{ x: Map<string, number>; yTarget: number; yProb: number }> = [];
  let positiveSamples = 0;
  let negativeSamples = 0;

  for (let i = 0; i < chars.length; i += 1) {
    const inter = interactionsByKey.get(chars[i].charKey);
    if (!inter) continue;
    const y = interactionToTarget(inter);
    if (y === null) continue;
    if (y > 0.1) positiveSamples += 1;
    else if (y < -0.1) negativeSamples += 1;
    const x = buildFeatureVector(chars[i], i, model, normW, metaRegistry);
    if (x.size === 0) continue;
    examples.push({ x, yTarget: y, yProb: (y + 1) / 2 });
  }

  if (examples.length === 0) {
    return {
      trained: false,
      trainingSamples: 0,
      positiveSamples: 0,
      negativeSamples: 0,
      activeFeatures: 0,
      trainLoss: null,
      regularizationLambda: lambda,
      topPositiveFeatures: [],
      topNegativeFeatures: [],
      learnedTagWeights: new Map(),
      predict: () => ({ probability: 0.5, logit: 0, rocchioCos: 0, contributions: [] }),
    };
  }

  // --- A. Deterministic L2-Regularized Logistic Regression ---
  const weights = new Map<string, number>();
  let bias = 0;
  const lr = 0.45;
  const maxEpochs = 140;
  const n = examples.length;
  let finalLoss = 0;

  const hasBothClasses = positiveSamples > 0 && negativeSamples > 0;
  for (let epoch = 0; epoch < maxEpochs; epoch += 1) {
    const gradW = new Map<string, number>();
    let gradB = 0;
    let loss = 0;

    for (const ex of examples) {
      let z = bias;
      for (const [fk, fv] of ex.x.entries()) {
        z += (weights.get(fk) || 0) * fv;
      }
      const p = sigmoid(z);
      const err = p - ex.yProb;
      gradB += err;
      for (const [fk, fv] of ex.x.entries()) {
        gradW.set(fk, (gradW.get(fk) || 0) + err * fv);
      }
      const pClamped = Math.max(1e-7, Math.min(1 - 1e-7, p));
      loss -= ex.yProb * Math.log(pClamped) + (1 - ex.yProb) * Math.log(1 - pClamped);
    }

    // L2 regularization term
    let regSum = 0;
    for (const [fk, wVal] of weights.entries()) {
      regSum += wVal * wVal;
      gradW.set(fk, (gradW.get(fk) || 0) + lambda * wVal);
    }
    finalLoss = loss / n + (0.5 * lambda * regSum) / n;

    let maxStep = 0;
    if (hasBothClasses) {
      const stepB = (lr * gradB) / n;
      bias -= stepB;
      maxStep = Math.max(maxStep, Math.abs(stepB));
    }

    for (const [fk, gVal] of gradW.entries()) {
      const step = (lr * gVal) / n;
      const next = (weights.get(fk) || 0) - step;
      weights.set(fk, next);
      if (Math.abs(step) > maxStep) maxStep = Math.abs(step);
    }

    if (maxStep < 1e-4) break;
  }

  // --- B. Rocchio Prototype Centroid (robust in sparse 1–3 interaction regime) ---
  const rocchio = new Map<string, number>();
  const posList = examples.filter((e) => e.yTarget > 0.1);
  const negList = examples.filter((e) => e.yTarget < -0.1);

  if (posList.length > 0) {
    const posWeightSum = posList.reduce((s, e) => s + e.yTarget, 0) || 1;
    for (const ex of posList) {
      const scale = ex.yTarget / posWeightSum;
      for (const [fk, fv] of ex.x.entries()) {
        rocchio.set(fk, (rocchio.get(fk) || 0) + fv * scale);
      }
    }
  }
  if (negList.length > 0) {
    const negWeightSum = negList.reduce((s, e) => s + Math.abs(e.yTarget), 0) || 1;
    for (const ex of negList) {
      const scale = (0.55 * Math.abs(ex.yTarget)) / negWeightSum;
      for (const [fk, fv] of ex.x.entries()) {
        rocchio.set(fk, (rocchio.get(fk) || 0) - fv * scale);
      }
    }
  }
  const rocchioNorm = l2Normalize(rocchio);

  // Extract learned weights summary & tag weights map
  const learnedTagWeights = new Map<string, number>();
  const allContribs: FeatureContribution[] = [];
  for (const [fk, wVal] of weights.entries()) {
    if (fk.startsWith('tag:') && Math.abs(wVal) >= 0.005) {
      learnedTagWeights.set(fk.slice(4), wVal);
    }
    if (Math.abs(wVal) < 0.015) continue;
    const meta = metaRegistry.get(fk);
    if (meta) {
      allContribs.push({
        label: meta.label,
        kind: meta.kind,
        weight: Math.round(wVal * 100) / 100,
      });
    }
  }

  const topPositiveFeatures = allContribs
    .filter((c) => c.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 6);

  const topNegativeFeatures = allContribs
    .filter((c) => c.weight < 0)
    .sort((a, b) => a.weight - b.weight)
    .slice(0, 6);

  return {
    trained: true,
    trainingSamples: n,
    positiveSamples,
    negativeSamples,
    activeFeatures: allContribs.length,
    trainLoss: Math.round(finalLoss * 1000) / 1000,
    regularizationLambda: lambda,
    topPositiveFeatures,
    topNegativeFeatures,
    learnedTagWeights,
    predict(char: CharacterRecord, idx: number) {
      const x = buildFeatureVector(char, idx, model, normW);
      let logit = bias;
      const contributions: FeatureContribution[] = [];
      for (const [fk, fv] of x.entries()) {
        const wVal = weights.get(fk) || 0;
        if (Math.abs(wVal) < 0.005) continue;
        const prod = wVal * fv;
        logit += prod;
        const meta = metaRegistry.get(fk);
        if (meta) {
          contributions.push({
            label: meta.label,
            kind: meta.kind,
            weight: Math.round(prod * 100) / 100,
          });
        }
      }
      const probability = sigmoid(logit);
      const rocchioCos = sparseDot(x, rocchioNorm);
      return { probability, logit, rocchioCos, contributions };
    },
  };
}

// ============================================================================
// 6. Live Leave-One-Out Cross-Validation (LOO-CV) for Tag Prediction
// ============================================================================

export interface LooEvaluationResult {
  method: string;
  testedItems: number;
  hitRateAt5: number;
  baselineHitRateAt5: number;
  precisionAt3: number;
  recallAt5: number;
  mrr: number;
  predictionCoverage: number;
}

export function evaluateTagPredictionLOO(
  chars: CharacterRecord[],
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
  maxItems = 60,
): LooEvaluationResult {
  // Deterministic sample of characters with >= 3 verified API tags
  const eligible: number[] = [];
  for (let i = 0; i < chars.length; i += 1) {
    if ((chars[i].apiTags || []).length >= 3) eligible.push(i);
  }
  const indices = eligible.slice(0, maxItems);

  if (indices.length === 0) {
    return {
      method: 'LOO-CV (1 tag masqué / fiche)',
      testedItems: 0,
      hitRateAt5: 0,
      baselineHitRateAt5: 0,
      precisionAt3: 0,
      recallAt5: 0,
      mrr: 0,
      predictionCoverage: 0,
    };
  }

  // Popularity baseline: top-5 globally most frequent tags not already in remaining tags
  const globalTopTags = Array.from(model.tagDf.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);

  let hits5 = 0;
  let baselineHits5 = 0;
  let precision3Sum = 0;
  let recall5Sum = 0;
  let mrrSum = 0;
  let covered = 0;

  for (let k = 0; k < indices.length; k += 1) {
    const idx = indices[k];
    const ch = chars[idx];
    const tags = ch.apiTags || [];
    // Deterministically pick 1 held-out tag per character (prefer non-generic middle/specific tags fairly)
    const holdIdx = k % tags.length;
    const heldTagLower = tags[holdIdx].toLowerCase().trim();
    const keptTags = tags.filter((_, ti) => ti !== holdIdx);

    // Build masked candidate vector without leaking held-out tag
    const maskedVec = new Map<string, number>();
    for (const raw of keptTags) {
      const tk = raw.toLowerCase().trim();
      if (!tk) continue;
      maskedVec.set(tk, getTagRankWeight(ch, raw) * (model.tagIdf.get(tk) || 1));
    }
    const maskedNorm = l2Normalize(maskedVec);
    const maskedCandidate: CharacterRecord = { ...ch, apiTags: keptTags };

    const preds = predictTagsForIndex(idx, chars, model, normW, {
      maxPredictions: 5,
      kNeighbors: 8,
      overrideCandidate: maskedCandidate,
      overrideTagVec: maskedNorm,
      excludeSameSeries: true, // Strictly zero same-series leakage!
    });

    if (preds.length > 0) covered += 1;

    const predKeys = preds.map((p) => p.tag.toLowerCase().trim());
    const rankPos = predKeys.indexOf(heldTagLower);
    if (rankPos >= 0) {
      hits5 += 1;
      recall5Sum += 1;
      mrrSum += 1 / (rankPos + 1);
      if (rankPos < 3) precision3Sum += 1 / 3;
    }

    // Naive baseline: top-5 most common tags not in keptTags
    const keptSet = new Set(keptTags.map((t) => t.toLowerCase().trim()));
    const baseTop5 = globalTopTags.filter((t) => !keptSet.has(t)).slice(0, 5);
    if (baseTop5.includes(heldTagLower)) baselineHits5 += 1;
  }

  const total = indices.length;
  return {
    method: 'LOSO-CV inter-séries (1 tag masqué, même série exclue)',
    testedItems: total,
    hitRateAt5: Math.round((hits5 / total) * 1000) / 10,
    baselineHitRateAt5: Math.round((baselineHits5 / total) * 1000) / 10,
    precisionAt3: Math.round((precision3Sum / total) * 1000) / 10,
    recallAt5: Math.round((recall5Sum / total) * 1000) / 10,
    mrr: Math.round((mrrSum / total) * 1000) / 1000,
    predictionCoverage: Math.round((covered / total) * 1000) / 10,
  };
}

// ============================================================================
// 7. Maximal Marginal Relevance (MMR) Diversity Re-ranking
// ============================================================================

export function mmrRerank<T extends { charKey: string; score: number }>(
  items: T[],
  limit: number,
  getSim: (aKey: string, bKey: string) => number,
  lambda = 0.72,
): T[] {
  if (items.length <= 1 || limit <= 1) return items.slice(0, limit);

  const sorted = [...items].sort((a, b) => b.score - a.score);
  const maxScore = Math.max(1, sorted[0].score);

  const selected: T[] = [sorted[0]];
  const remaining = sorted.slice(1);

  while (selected.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      const rel = Math.max(0, cand.score / maxScore);
      let maxSim = 0;
      for (const chosen of selected) {
        const s = getSim(cand.charKey, chosen.charKey);
        if (s > maxSim) maxSim = s;
      }
      const mmr = lambda * rel - (1 - lambda) * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }

    selected.push(remaining[bestIdx]);
    remaining.splice(bestIdx, 1);
  }

  return selected;
}
