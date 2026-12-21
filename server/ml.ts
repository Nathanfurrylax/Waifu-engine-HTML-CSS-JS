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
  const t = raw;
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

export function dotDense(a: Float64Array, b: Float64Array): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i += 1) sum += a[i] * b[i];
  return sum;
}

function l2NormalizeDense(vec: Float64Array<ArrayBuffer>): Float64Array<ArrayBuffer> {
  let sq = 0;
  for (let i = 0; i < vec.length; i += 1) sq += vec[i] * vec[i];
  const out = new Float64Array(vec.length);
  if (sq <= 1e-12) return out;
  const inv = 1 / Math.sqrt(sq);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] * inv;
  return out;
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
// 2. Truncated SVD on Shifted PPMI (Levy & Goldberg 2014, Deterministic)
// ============================================================================

export interface SvdResult {
  dim: number;
  singularValues: number[];
  tagEmbeddings: Map<string, Float64Array>;
}

/**
 * Computes deterministic Truncated SVD over the symmetric shrunk PPMI matrix
 * using Power Iteration on M^2 + Gram-Schmidt orthogonal deflation.
 * Keeps positive associative semantic factors (Rayleigh quotient > 0),
 * producing L2-normalized dense embeddings E_i = normalize(U_i * sqrt(sigma)).
 */
export function computeTruncatedSvd(
  ppmi: Map<string, Map<string, number>>,
  tagDf: Map<string, number>,
  targetDim = 18,
  maxVocab = 220,
): SvdResult {
  const vocab = Array.from(ppmi.keys())
    .filter((tk) => (ppmi.get(tk)?.size || 0) > 0)
    .sort((a, b) => {
      const dfDiff = (tagDf.get(b) || 0) - (tagDf.get(a) || 0);
      if (dfDiff !== 0) return dfDiff;
      return a.localeCompare(b);
    })
    .slice(0, maxVocab);

  const vSize = vocab.length;
  if (vSize < 3) {
    return { dim: 0, singularValues: [], tagEmbeddings: new Map() };
  }

  const indexOf = new Map<string, number>();
  vocab.forEach((tk, i) => indexOf.set(tk, i));

  // Adjacency list representation of symmetric sparse PPMI matrix M
  const rows: Array<Array<{ col: number; val: number }>> = Array.from({ length: vSize }, () => []);
  for (let i = 0; i < vSize; i += 1) {
    const rowMap = ppmi.get(vocab[i]);
    if (!rowMap) continue;
    for (const [tb, val] of rowMap.entries()) {
      const j = indexOf.get(tb);
      if (j === undefined || val <= 0) continue;
      rows[i].push({ col: j, val });
    }
  }

  const matVec = (x: Float64Array, out: Float64Array): void => {
    for (let i = 0; i < vSize; i += 1) {
      let s = 0;
      const r = rows[i];
      for (let e = 0; e < r.length; e += 1) {
        s += r[e].val * x[r[e].col];
      }
      out[i] = s;
    }
  };

  const maxModes = Math.min(targetDim + 6, vSize - 1);
  const allModes: Float64Array[] = [];
  const keptModes: Array<{ vec: Float64Array; sigma: number }> = [];
  const bufA = new Float64Array(vSize);
  const bufB = new Float64Array(vSize);

  for (let mode = 0; mode < maxModes && keptModes.length < targetDim; mode += 1) {
    // Deterministic starting vector (golden ratio / pi phase hash, zero Math.random)
    let v = new Float64Array(vSize);
    for (let i = 0; i < vSize; i += 1) {
      v[i] = Math.sin((i + 1) * 1.6180339887 + (mode + 1) * 3.1415926535);
    }
    // Orthogonalize initial vector against already extracted eigenvectors
    for (const prev of allModes) {
      const proj = dotDense(v, prev);
      for (let i = 0; i < vSize; i += 1) v[i] -= proj * prev[i];
    }
    v = l2NormalizeDense(v);

    let normSq = dotDense(v, v);
    if (normSq < 1e-8) break;

    // Power iteration on M^2 (always PSD, never misses a positive mode behind a negative one)
    for (let iter = 0; iter < 26; iter += 1) {
      matVec(v, bufA);
      matVec(bufA, bufB);

      // Gram-Schmidt deflation against all prior modes
      for (const prev of allModes) {
        const proj = dotDense(bufB, prev);
        for (let i = 0; i < vSize; i += 1) bufB[i] -= proj * prev[i];
      }

      const next = l2NormalizeDense(bufB);
      normSq = dotDense(next, next);
      if (normSq < 1e-10) break;

      const conv = Math.abs(dotDense(v, next));
      v = next;
      if (conv > 1 - 1e-5) break;
    }

    if (normSq < 1e-8) break;

    matVec(v, bufA);
    const rayleigh = dotDense(v, bufA); // signed eigenvalue of M
    const sigma = Math.sqrt(Math.max(0, dotDense(bufA, bufA))); // singular value
    if (sigma < 0.05) break;

    allModes.push(v);
    // Keep strictly positive associative semantic factors
    if (rayleigh > 0.05) {
      keptModes.push({ vec: v, sigma });
    }
  }

  const dim = keptModes.length;
  if (dim === 0) {
    return { dim: 0, singularValues: [], tagEmbeddings: new Map() };
  }

  const singularValues = keptModes.map((m) => Math.round(m.sigma * 1000) / 1000);
  // Symmetric factor scaling U * sqrt(Sigma), row L2-normalized for cosine queries
  const sqrtSigmas = keptModes.map((m) => Math.sqrt(m.sigma));
  const tagEmbeddings = new Map<string, Float64Array>();

  for (let i = 0; i < vSize; i += 1) {
    const raw = new Float64Array(dim);
    let energy = 0;
    for (let d = 0; d < dim; d += 1) {
      const val = keptModes[d].vec[i] * sqrtSigmas[d];
      raw[d] = val;
      energy += val * val;
    }
    if (energy > 1e-10) {
      tagEmbeddings.set(vocab[i], l2NormalizeDense(raw));
    }
  }

  return { dim, singularValues, tagEmbeddings };
}

export function computeLatentCharVector(
  tagVec: Map<string, number>,
  tagEmbeddings: Map<string, Float64Array>,
  dim: number,
): Float64Array | null {
  if (dim <= 0 || tagVec.size === 0 || tagEmbeddings.size === 0) return null;
  const acc = new Float64Array(dim);
  let totalW = 0;
  for (const [tk, weight] of tagVec.entries()) {
    const emb = tagEmbeddings.get(tk);
    if (!emb || weight <= 0) continue;
    for (let d = 0; d < dim; d += 1) {
      acc[d] += emb[d] * weight;
    }
    totalW += weight;
  }
  if (totalW <= 0) return null;
  const norm = l2NormalizeDense(acc);
  return dotDense(norm, norm) > 1e-10 ? norm : null;
}

// ============================================================================
// 3. Corpus Index: TF-IDF + BM25 + IDF Tags + PPMI + Truncated SVD + CSLS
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
  // Latent semantic embeddings (Truncated SVD over PPMI)
  svdDim: number;
  svdSingularValues: number[];
  tagEmbeddings: Map<string, Float64Array>;
  latentCharVectors: Array<Float64Array | null>;
  // CSLS hubness local scales r_k(j)
  cslsScales: number[];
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
  // Normalize 0..100 rank smoothly into [0.45, 1.0]
  return 0.45 + (Math.max(0, Math.min(100, val)) / 100) * 0.55;
}

function buildCharDocumentText(c: CharacterRecord): string {
  // Keep textView complementary to tagView
  return `${c.name} ${c.series || ''} ${c.description || ''}`;
}

/**
 * Conneau et al. (2018) Cross-Domain Similarity Local Scaling:
 * CSLS(i, j) = 2 * sim(i, j) - r_k(i) - r_k(j)
 * Reduces hubness bias where generic high-connectivity items dominate top-K neighbors.
 */
export function computeCslsSimilarity(simIJ: number, localScaleI: number, localScaleJ: number): number {
  return 2 * simIJ - localScaleI - localScaleJ;
}

export function buildTextVectorForDoc(
  char: CharacterRecord,
  tokenIdf: Map<string, number>,
): { textVec: Map<string, number>; bm25Tf: Map<string, number>; docLen: number } {
  const tokens = tokenizeWithBigrams(buildCharDocumentText(char));
  const bm25Tf = new Map<string, number>();
  for (const t of tokens) bm25Tf.set(t, (bm25Tf.get(t) || 0) + 1);
  const vec = new Map<string, number>();
  for (const [term, count] of bm25Tf.entries()) {
    const idf = tokenIdf.get(term);
    if (idf === undefined) continue;
    const subTf = 1 + Math.log(count);
    const isBigram = term.includes('_');
    vec.set(term, subTf * idf * (isBigram ? 1.15 : 1.0));
  }
  return { textVec: l2Normalize(vec), bm25Tf, docLen: tokens.length };
}

export function computeCslsLocalScales(
  chars: CharacterRecord[],
  tagVectors: Array<Map<string, number>>,
  latentCharVectors: Array<Float64Array | null>,
  kScale = 5,
): number[] {
  const n = chars.length;
  const scales = new Array<number>(n).fill(0);
  if (n <= 1) return scales;

  for (let i = 0; i < n; i += 1) {
    if (tagVectors[i].size === 0 && !latentCharVectors[i]) continue;
    const sims: number[] = [];
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      if (tagVectors[j].size === 0 && !latentCharVectors[j]) continue;

      let sum = 0;
      let w = 0;
      if (tagVectors[i].size > 0 && tagVectors[j].size > 0) {
        sum += sparseDot(tagVectors[i], tagVectors[j]) * 0.68;
        w += 0.68;
      }
      if (latentCharVectors[i] && latentCharVectors[j]) {
        sum += Math.max(0, dotDense(latentCharVectors[i]!, latentCharVectors[j]!)) * 0.32;
        w += 0.32;
      }
      if (w > 0) sims.push(sum / w);
    }
    if (sims.length > 0) {
      sims.sort((a, b) => b - a);
      const top = sims.slice(0, Math.min(kScale, sims.length));
      scales[i] = top.reduce((s, v) => s + v, 0) / top.length;
    }
  }
  return scales;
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
    bm25Idf.set(term, Math.log(1 + (n - df + 0.5) / (df + 0.5)));
  }

  const textVectors = bm25TermFreqs.map((tf) => {
    const vec = new Map<string, number>();
    for (const [term, count] of tf.entries()) {
      const subTf = 1 + Math.log(count);
      const isBigram = term.includes('_');
      vec.set(term, subTf * (tokenIdf.get(term) || 1) * (isBigram ? 1.15 : 1.0));
    }
    return l2Normalize(vec);
  });

  // --- Verified API Tags: IDF + Co-occurrence + Shrunk PPMI ---
  const tagDisplay = new Map<string, string>();
  const tagDf = new Map<string, number>();
  const tagCooc = new Map<string, Map<string, number>>();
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

  // Bayesian-shrunk Positive Pointwise Mutual Information (PPMI)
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
      const supportDiscount = coWeight / (coWeight + shrinkageAlpha);
      const value = Math.max(0, rawPmi * supportDiscount);
      if (value > 0.05) pRow.set(tb, value);
    }
    if (pRow.size > 0) ppmi.set(ta, pRow);
  }

  // --- Truncated SVD dense latent embeddings over shrunk PPMI ---
  const svd = computeTruncatedSvd(ppmi, tagDf, 18, 220);
  const latentCharVectors = tagVectors.map((tv) =>
    computeLatentCharVector(tv, svd.tagEmbeddings, svd.dim),
  );

  // --- CSLS hubness local scales r_k(j) ---
  const cslsScales = computeCslsLocalScales(chars, tagVectors, latentCharVectors, 5);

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
    svdDim: svd.dim,
    svdSingularValues: svd.singularValues,
    tagEmbeddings: svd.tagEmbeddings,
    latentCharVectors,
    cslsScales,
    traitIdf,
    maxFavorites,
    medianFavorites,
  };
}

// ============================================================================
// 4. Multi-View Similarity (BM25 + TF-IDF + IDF Tags + SVD Latent + 6 Axes)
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
  latentSim: number | null;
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
    const shrinkage = sharedTagCount / (sharedTagCount + 1.0);
    tagSim = rawCos * shrinkage;
  }

  // 3. Dense Truncated-SVD latent semantic cosine
  const latA = model.latentCharVectors[idxA];
  const latB = model.latentCharVectors[idxB];
  const latentSim = latA && latB ? Math.max(0, dotDense(latA, latB)) : null;

  // 4. Text similarity: sublinear TF-IDF cosine + symmetric BM25 blend
  const textCos = sparseDot(model.textVectors[idxA], model.textVectors[idxB]);
  const bm25AB = computeBm25Score(model.bm25TermFreqs[idxA], idxB, model);
  const bm25BA = computeBm25Score(model.bm25TermFreqs[idxB], idxA, model);
  const bm25Sym = (bm25AB + bm25BA) / 2;
  const textSim = textCos * 0.6 + bm25Sym * 0.4;

  // Dynamic weight renormalization over ONLY the available views (unknowns never penalize)
  let total = 0;
  let weight = 0;
  if (traitSim !== null) {
    total += traitSim * 0.28;
    weight += 0.28;
  }
  if (tagSim !== null) {
    total += tagSim * 0.36;
    weight += 0.36;
  }
  if (latentSim !== null) {
    total += latentSim * 0.18;
    weight += 0.18;
  }
  if (model.textVectors[idxA].size > 0 && model.textVectors[idxB].size > 0) {
    total += textSim * 0.18;
    weight += 0.18;
  }

  const combined = weight > 0 ? total / weight : 0;
  return { combined, traitSim, tagSim, latentSim, textSim, sharedTagCount };
}

// ============================================================================
// 5. Tag Prediction: CSLS Bayesian k-NN + Support-Shrunk PPMI + SVD + Lift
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
    overrideLatentVec?: Float64Array | null;
    overrideTextVec?: Map<string, number>;
    overrideBm25Tf?: Map<string, number>;
    skipKey?: string;
    excludeSameSeries?: boolean;
    useCsls?: boolean;
  },
): PredictedTag[] {
  const candidate = options?.overrideCandidate || (targetIdx >= 0 ? chars[targetIdx] : undefined);
  if (!candidate) return [];

  const maxPredictions = options?.maxPredictions ?? 5;
  const kNeighbors = options?.kNeighbors ?? 12;
  const useCsls = options?.useCsls ?? true;
  const excluded = buildExcludedTags(candidate);
  const candSeriesLower = (candidate.series || '').toLowerCase().trim();

  const candTagVec =
    options?.overrideTagVec ??
    (targetIdx >= 0 ? model.tagVectors[targetIdx] : new Map<string, number>());
  const candTagKeys = Array.from(candTagVec.keys());
  const hasCandTags = candTagKeys.length > 0;

  const candLatentVec =
    options?.overrideLatentVec !== undefined
      ? options.overrideLatentVec
      : options?.overrideTagVec
        ? computeLatentCharVector(candTagVec, model.tagEmbeddings, model.svdDim)
        : targetIdx >= 0
          ? model.latentCharVectors[targetIdx]
          : null;

  const candTextVec =
    options?.overrideTextVec ??
    (targetIdx >= 0 ? model.textVectors[targetIdx] : new Map<string, number>());
  const candBm25Tf =
    options?.overrideBm25Tf ??
    (targetIdx >= 0 ? model.bm25TermFreqs[targetIdx] : new Map<string, number>());

  // First pass: collect raw multi-view similarities to candidate
  const rawNeighbors: Array<{ idx: number; sim: number; cslsSim: number }> = [];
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
      const latOther = model.latentCharVectors[j];
      const latentSim =
        candLatentVec && latOther ? Math.max(0, dotDense(candLatentVec, latOther)) : null;

      let textSim = 0;
      if (candTextVec.size > 0 && model.textVectors[j].size > 0) {
        textSim =
          sparseDot(candTextVec, model.textVectors[j]) * 0.6 +
          computeBm25Score(candBm25Tf, j, model) * 0.4;
      }

      let sum = 0;
      let w = 0;
      if (traitSim !== null) {
        sum += traitSim * 0.25;
        w += 0.25;
      }
      if (tagSim !== null) {
        sum += tagSim * 0.42;
        w += 0.42;
      }
      if (latentSim !== null) {
        sum += latentSim * 0.18;
        w += 0.18;
      }
      if (textSim > 0) {
        sum += textSim * 0.15;
        w += 0.15;
      }
      sim = w > 0 ? sum / w : 0;
    } else {
      sim = computePairwiseSimilarity(targetIdx, j, chars, model, normW).combined;
    }

    if (sim >= 0.04) {
      rawNeighbors.push({ idx: j, sim, cslsSim: sim });
    }
  }

  // Gentle CSLS hubness local scaling so hub items are balanced without breaking recall
  if (useCsls && rawNeighbors.length > 0) {
    const sortedForScale = [...rawNeighbors].sort((a, b) => b.sim - a.sim).slice(0, 5);
    const localScaleCand =
      sortedForScale.reduce((s, r) => s + r.sim, 0) / sortedForScale.length;

    for (const nb of rawNeighbors) {
      const rJ = model.cslsScales[nb.idx] || 0;
      const cslsRaw = computeCslsSimilarity(nb.sim, localScaleCand, rJ);
      nb.cslsSim = Math.max(0.01, nb.sim + 0.18 * cslsRaw);
    }
    rawNeighbors.sort((a, b) => b.cslsSim - a.cslsSim);
  } else {
    rawNeighbors.sort((a, b) => b.sim - a.sim);
  }

  const topN = rawNeighbors.slice(0, kNeighbors).map((nb) => {
    const eff = useCsls ? nb.cslsSim : nb.sim;
    return {
      idx: nb.idx,
      sim: nb.sim,
      weight: Math.pow(Math.max(0.01, eff), 1.6),
    };
  });
  const totalW = topN.reduce((s, n) => s + n.weight, 0);

  // Collect candidate tags from top-K neighborhood (real conditional evidence)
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

  // Add only strongly corroborated PPMI tags (avoid rare df=1 fluke expansion)
  if (hasCandTags) {
    for (const srcTag of candTagKeys) {
      const row = model.ppmi.get(srcTag);
      if (!row) continue;
      for (const [tk, val] of row.entries()) {
        if (excluded.has(tk) || val < 0.7 || (model.tagDf.get(tk) || 0) < 2) continue;
        if (!candidatesMap.has(tk)) {
          candidatesMap.set(tk, { weightedHit: 0, hitCount: 0, sources: [] });
        }
      }
    }
  }

  if (candidatesMap.size === 0) return [];

  // Empirical Bayes smoothing toward corpus prior P(t) — calibrated for small/medium corpora
  const alphaPrior = 1.2;
  const results: Array<PredictedTag & { rankScore: number }> = [];

  for (const [tk, entry] of candidatesMap.entries()) {
    const prior = model.tagPrior.get(tk) ?? 1 / Math.max(2, model.size + 1);
    const knnPosterior =
      totalW > 0
        ? (entry.weightedHit + alphaPrior * prior) / (totalW + alphaPrior)
        : prior;

    // Support-shrunk mean PPMI (damps single fluke co-occurrence spikes)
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
    let meanPmi = 0;
    if (hasCandTags && pmiHits > 0) {
      const denom = Math.max(1, Math.min(candTagKeys.length, 4));
      const supportAlpha = candTagKeys.length >= 3 ? 1.2 : 0.6;
      const supportShrink = pmiHits / (pmiHits + supportAlpha);
      meanPmi = (pmiSum / denom) * supportShrink;
    }

    // Dense Truncated-SVD latent cosine alignment: cos(c_latent, tag_emb[t])
    const tagEmb = model.tagEmbeddings.get(tk);
    const svdScore =
      candLatentVec && tagEmb ? Math.max(0, Math.min(1, dotDense(candLatentVec, tagEmb))) : 0;

    // Statistical lift: P(tag | candidate) / P(tag)
    const rawLift =
      entry.hitCount > 0 ? (prior > 0 ? knnPosterior / prior : 1) : Math.pow(2, meanPmi);
    const lift = Math.min(12, Math.max(0.1, rawLift));

    // Only reject pure-PPMI candidates with weak multi-tag support, or zero-evidence noise
    if (entry.hitCount === 0 && (meanPmi < 0.6 || pmiHits < 2)) continue;
    // Reject tags that are genuinely anti-correlated with neighborhood AND unrelated in PPMI/SVD
    if (entry.hitCount > 0 && lift < 0.75 && meanPmi < 0.15 && svdScore < 0.35) continue;

    // Bayes-optimal calibrated posterior probability P(tag | candidate)
    const pmiProb = Math.min(0.85, meanPmi / (meanPmi + 1.6));
    const hasSvd = Boolean(candLatentVec && tagEmb);
    const calibratedProb =
      entry.hitCount > 0
        ? Math.min(0.95, knnPosterior * (0.86 + 0.14 * (pmiProb + svdScore * 0.5)))
        : hasSvd
          ? Math.min(0.65, 0.5 * pmiProb + 0.35 * svdScore)
          : Math.min(0.6, 0.65 * pmiProb);

    const confidence = Math.max(6, Math.min(95, Math.round(calibratedProb * 100)));

    // Multiplicative refinement around Bayes-optimal posterior (prevents rare df=1 tags dominating)
    const liftFactor = Math.log2(1 + Math.min(6, Math.max(0.1, lift)));
    const learnedWeight = options?.learnedTagWeights?.get(tk) ?? null;
    const likelyLiked = learnedWeight !== null && learnedWeight > 0.03;
    const prefBoost = likelyLiked ? 1 + Math.min(0.3, learnedWeight * 0.22) : 1;
    const rankScore =
      knnPosterior *
      (1 + 0.14 * meanPmi + 0.18 * svdScore + 0.06 * liftFactor) *
      prefBoost;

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
      svdScore: hasSvd ? Math.round(svdScore * 100) / 100 : undefined,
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
// 6. Preference Learner: Adam + Adaptive L2 Logistic Regression + Rocchio
// ============================================================================

export interface LearnedPreferenceModel {
  trained: boolean;
  optimizer: string;
  trainingSamples: number;
  positiveSamples: number;
  negativeSamples: number;
  activeFeatures: number;
  trainLoss: number | null;
  brierScore: number | null;
  rankingAuc: number | null;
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

function computeRankingAuc(
  preds: Array<{ p: number; yTarget: number }>,
): number | null {
  const positives = preds.filter((x) => x.yTarget > 0.1);
  const negatives = preds.filter((x) => x.yTarget < -0.1);
  if (positives.length === 0 || negatives.length === 0) return null;

  let concordant = 0;
  let pairs = 0;
  for (const pos of positives) {
    for (const neg of negatives) {
      pairs += 1;
      if (pos.p > neg.p + 1e-9) concordant += 1;
      else if (Math.abs(pos.p - neg.p) <= 1e-9) concordant += 0.5;
    }
  }
  return Math.round((concordant / pairs) * 1000) / 1000;
}

export function trainPreferenceModel(
  interactionsByKey: Map<string, UserInteraction>,
  chars: CharacterRecord[],
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
): LearnedPreferenceModel {
  const optimizer = 'Adam + L2 adaptatif';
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

  const n = examples.length;
  // Adaptive L2 penalty: stronger shrinkage with very few samples, relaxes as n grows
  const lambda =
    Math.round(Math.max(0.18, Math.min(1.2, 0.9 / Math.sqrt(Math.max(1, n)))) * 100) / 100;

  if (n === 0) {
    return {
      trained: false,
      optimizer,
      trainingSamples: 0,
      positiveSamples: 0,
      negativeSamples: 0,
      activeFeatures: 0,
      trainLoss: null,
      brierScore: null,
      rankingAuc: null,
      regularizationLambda: lambda,
      topPositiveFeatures: [],
      topNegativeFeatures: [],
      learnedTagWeights: new Map(),
      predict: () => ({ probability: 0.5, logit: 0, rocchioCos: 0, contributions: [] }),
    };
  }

  // --- A. Deterministic Adam Optimizer for Adaptive L2 Logistic Regression ---
  const weights = new Map<string, number>();
  const mW = new Map<string, number>();
  const vW = new Map<string, number>();
  let bias = 0;
  let mB = 0;
  let vB = 0;

  const lr = 0.08;
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  const maxEpochs = 180;
  let finalLoss = 0;
  const hasBothClasses = positiveSamples > 0 && negativeSamples > 0;

  for (let epoch = 1; epoch <= maxEpochs; epoch += 1) {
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

    let regSum = 0;
    for (const [fk, wVal] of weights.entries()) {
      regSum += wVal * wVal;
      gradW.set(fk, (gradW.get(fk) || 0) + lambda * wVal);
    }
    finalLoss = loss / n + (0.5 * lambda * regSum) / n;

    const bc1 = 1 - Math.pow(beta1, epoch);
    const bc2 = 1 - Math.pow(beta2, epoch);
    let maxStep = 0;

    if (hasBothClasses) {
      const gB = gradB / n;
      mB = beta1 * mB + (1 - beta1) * gB;
      vB = beta2 * vB + (1 - beta2) * gB * gB;
      const stepB = (lr * (mB / bc1)) / (Math.sqrt(vB / bc2) + eps);
      bias -= stepB;
      maxStep = Math.max(maxStep, Math.abs(stepB));
    }

    for (const [fk, rawG] of gradW.entries()) {
      const g = rawG / n;
      const nextM = beta1 * (mW.get(fk) || 0) + (1 - beta1) * g;
      const nextV = beta2 * (vW.get(fk) || 0) + (1 - beta2) * g * g;
      mW.set(fk, nextM);
      vW.set(fk, nextV);
      const step = (lr * (nextM / bc1)) / (Math.sqrt(nextV / bc2) + eps);
      weights.set(fk, (weights.get(fk) || 0) - step);
      if (Math.abs(step) > maxStep) maxStep = Math.abs(step);
    }

    if (epoch >= 20 && maxStep < 1e-4) break;
  }

  // Calibration (Brier score) & pairwise ranking AUC diagnostics
  let brierSum = 0;
  const trainPreds: Array<{ p: number; yTarget: number }> = [];
  for (const ex of examples) {
    let z = bias;
    for (const [fk, fv] of ex.x.entries()) {
      z += (weights.get(fk) || 0) * fv;
    }
    const p = sigmoid(z);
    const diff = p - ex.yProb;
    brierSum += diff * diff;
    trainPreds.push({ p, yTarget: ex.yTarget });
  }
  const brierScore = Math.round((brierSum / n) * 1000) / 1000;
  const rankingAuc = computeRankingAuc(trainPreds);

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
    optimizer,
    trainingSamples: n,
    positiveSamples,
    negativeSamples,
    activeFeatures: allContribs.length,
    trainLoss: Math.round(finalLoss * 1000) / 1000,
    brierScore,
    rankingAuc,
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
// 7. Leak-Free Cross-Validation: 5-Fold GroupKFold by Series + LOO-CV
// ============================================================================

export interface LooEvaluationResult {
  method: string;
  folds?: number;
  testedItems: number;
  hitRateAt5: number;
  baselineHitRateAt5: number;
  precisionAt3: number;
  recallAt5: number;
  mrr: number;
  ndcgAt5: number;
  predictionCoverage: number;
}

/**
 * Strictly leak-free K-Fold GroupKFold grouped by series:
 * On every fold, IDF, tag priors, PPMI, Truncated SVD, and CSLS scales are
 * refit EXCLUSIVELY on the training folds (zero test-series leakage!).
 */
export function evaluateTagPredictionGroupKFold(
  chars: CharacterRecord[],
  normW: Record<TraitAxisKey, number>,
  numFolds = 5,
  maxItems = 80,
): LooEvaluationResult {
  // Group eligible characters (>= 3 verified tags) by normalized series name
  const seriesGroups = new Map<string, number[]>();
  for (let i = 0; i < chars.length; i += 1) {
    if ((chars[i].apiTags || []).length < 3) continue;
    const gKey = (chars[i].series || '').toLowerCase().trim() || chars[i].charKey;
    const list = seriesGroups.get(gKey);
    if (list) list.push(i);
    else seriesGroups.set(gKey, [i]);
  }

  const orderedGroups = Array.from(seriesGroups.entries()).sort((a, b) => {
    const sizeDiff = b[1].length - a[1].length;
    if (sizeDiff !== 0) return sizeDiff;
    return a[0].localeCompare(b[0]);
  });

  const actualFolds = Math.min(numFolds, orderedGroups.length);
  if (actualFolds < 2) {
    return {
      method: 'GroupKFold inter-séries (corpus insuffisant)',
      folds: 0,
      testedItems: 0,
      hitRateAt5: 0,
      baselineHitRateAt5: 0,
      precisionAt3: 0,
      recallAt5: 0,
      mrr: 0,
      ndcgAt5: 0,
      predictionCoverage: 0,
    };
  }

  // Deterministic snake-order assignment for balanced folds
  const foldSeries: Array<Set<string>> = Array.from({ length: actualFolds }, () => new Set());
  const foldTestIndices: number[][] = Array.from({ length: actualFolds }, () => []);
  orderedGroups.forEach(([gKey, idxs], gPos) => {
    const row = Math.floor(gPos / actualFolds);
    const mod = gPos % actualFolds;
    const foldIdx = row % 2 === 0 ? mod : actualFolds - 1 - mod;
    foldSeries[foldIdx].add(gKey);
    for (const ci of idxs) foldTestIndices[foldIdx].push(ci);
  });

  let hits5 = 0;
  let baselineHits5 = 0;
  let precision3Sum = 0;
  let recall5Sum = 0;
  let mrrSum = 0;
  let ndcg5Sum = 0;
  let covered = 0;
  let tested = 0;

  for (let f = 0; f < actualFolds && tested < maxItems; f += 1) {
    const testSeriesSet = foldSeries[f];
    const testIdxs = foldTestIndices[f];
    if (testIdxs.length === 0) continue;

    // Training split excludes ALL characters from held-out test series
    const trainChars = chars.filter((c) => {
      const gKey = (c.series || '').toLowerCase().trim() || c.charKey;
      return !testSeriesSet.has(gKey);
    });
    if (trainChars.length < 3) continue;

    // Refit IDF, prior, PPMI, Truncated SVD, and CSLS ONLY on train folds
    const foldModel = buildCorpusModel(trainChars);
    const foldTopTags = Array.from(foldModel.tagDf.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);

    for (let ti = 0; ti < testIdxs.length && tested < maxItems; ti += 1) {
      const ch = chars[testIdxs[ti]];
      const tags = ch.apiTags || [];
      const holdIdx = tested % tags.length;
      const heldTagLower = tags[holdIdx].toLowerCase().trim();
      const keptTags = tags.filter((_, idx) => idx !== holdIdx);

      const maskedVec = new Map<string, number>();
      for (const raw of keptTags) {
        const tk = raw.toLowerCase().trim();
        if (!tk) continue;
        const idf = foldModel.tagIdf.get(tk);
        if (idf === undefined) continue;
        maskedVec.set(tk, getTagRankWeight(ch, raw) * idf);
      }
      const maskedNorm = l2Normalize(maskedVec);
      const maskedLatent = computeLatentCharVector(
        maskedNorm,
        foldModel.tagEmbeddings,
        foldModel.svdDim,
      );
      const { textVec: maskedTextVec, bm25Tf: maskedBm25Tf } = buildTextVectorForDoc(
        ch,
        foldModel.tokenIdf,
      );
      const maskedCandidate: CharacterRecord = { ...ch, apiTags: keptTags };

      const preds = predictTagsForIndex(-1, trainChars, foldModel, normW, {
        maxPredictions: 5,
        kNeighbors: 12,
        overrideCandidate: maskedCandidate,
        overrideTagVec: maskedNorm,
        overrideLatentVec: maskedLatent,
        overrideTextVec: maskedTextVec,
        overrideBm25Tf: maskedBm25Tf,
        excludeSameSeries: true,
        useCsls: true,
      });

      tested += 1;
      if (preds.length > 0) covered += 1;

      const predKeys = preds.map((p) => p.tag.toLowerCase().trim());
      const rankPos = predKeys.indexOf(heldTagLower);
      if (rankPos >= 0) {
        hits5 += 1;
        recall5Sum += 1;
        mrrSum += 1 / (rankPos + 1);
        ndcg5Sum += 1 / Math.log2(rankPos + 2);
        if (rankPos < 3) precision3Sum += 1 / 3;
      }

      const keptSet = new Set(keptTags.map((t) => t.toLowerCase().trim()));
      const baseTop5 = foldTopTags.filter((t) => !keptSet.has(t)).slice(0, 5);
      if (baseTop5.includes(heldTagLower)) baselineHits5 += 1;
    }
  }

  if (tested === 0) {
    return {
      method: `GroupKFold ${actualFolds} plis inter-séries`,
      folds: actualFolds,
      testedItems: 0,
      hitRateAt5: 0,
      baselineHitRateAt5: 0,
      precisionAt3: 0,
      recallAt5: 0,
      mrr: 0,
      ndcgAt5: 0,
      predictionCoverage: 0,
    };
  }

  return {
    method: `GroupKFold ${actualFolds} plis inter-séries (sans fuite IDF/PPMI/SVD)`,
    folds: actualFolds,
    testedItems: tested,
    hitRateAt5: Math.round((hits5 / tested) * 1000) / 10,
    baselineHitRateAt5: Math.round((baselineHits5 / tested) * 1000) / 10,
    precisionAt3: Math.round((precision3Sum / tested) * 1000) / 10,
    recallAt5: Math.round((recall5Sum / tested) * 1000) / 10,
    mrr: Math.round((mrrSum / tested) * 1000) / 1000,
    ndcgAt5: Math.round((ndcg5Sum / tested) * 1000) / 1000,
    predictionCoverage: Math.round((covered / tested) * 1000) / 10,
  };
}

export function evaluateTagPredictionLOO(
  chars: CharacterRecord[],
  model: CorpusModel,
  normW: Record<TraitAxisKey, number>,
  maxItems = 60,
): LooEvaluationResult {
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
      ndcgAt5: 0,
      predictionCoverage: 0,
    };
  }

  const globalTopTags = Array.from(model.tagDf.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);

  let hits5 = 0;
  let baselineHits5 = 0;
  let precision3Sum = 0;
  let recall5Sum = 0;
  let mrrSum = 0;
  let ndcg5Sum = 0;
  let covered = 0;

  for (let k = 0; k < indices.length; k += 1) {
    const idx = indices[k];
    const ch = chars[idx];
    const tags = ch.apiTags || [];
    const holdIdx = k % tags.length;
    const heldTagLower = tags[holdIdx].toLowerCase().trim();
    const keptTags = tags.filter((_, ti) => ti !== holdIdx);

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
      excludeSameSeries: true,
    });

    if (preds.length > 0) covered += 1;

    const predKeys = preds.map((p) => p.tag.toLowerCase().trim());
    const rankPos = predKeys.indexOf(heldTagLower);
    if (rankPos >= 0) {
      hits5 += 1;
      recall5Sum += 1;
      mrrSum += 1 / (rankPos + 1);
      ndcg5Sum += 1 / Math.log2(rankPos + 2);
      if (rankPos < 3) precision3Sum += 1 / 3;
    }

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
    ndcgAt5: Math.round((ndcg5Sum / total) * 1000) / 1000,
    predictionCoverage: Math.round((covered / total) * 1000) / 10,
  };
}

// ============================================================================
// 8. Maximal Marginal Relevance (MMR) Diversity Re-ranking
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
