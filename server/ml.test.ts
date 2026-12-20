import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCorpusModel,
  computeBm25Score,
  evaluateTagPredictionLOO,
  mmrRerank,
  normalizeWeights,
  predictTagsForIndex,
  tokenizeWithBigrams,
  trainPreferenceModel,
} from './ml.ts';
import { DEFAULT_WEIGHTS, computeEngineMetrics, scoreCandidates } from './engine.ts';
import type { CharacterRecord, UserInteraction } from './types.ts';

function makeChar(overrides: Partial<CharacterRecord> & { charKey: string; name: string }): CharacterRecord {
  return {
    source: 'anilist',
    externalId: overrides.charKey.split(':')[1] || '1',
    nativeName: null,
    series: 'Test Series',
    imageUrl: 'https://example.com/img.jpg',
    description: '',
    gender: 'Female',
    age: null,
    category: 'anime',
    favoritesCount: 1000,
    traits: {
      personality: [],
      appearance: [],
      archetype: [],
      behavior: [],
      universe: [],
      role: [],
    },
    apiTags: [],
    apiTagRanks: {},
    rawUrl: null,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test('L2 TF-IDF vectors are unit-normalized and bigrams capture domain phrases', () => {
  const tokens = tokenizeWithBigrams('Ancient China mystery detective solving court mysteries');
  assert.ok(tokens.includes('ancient_china'));
  assert.ok(tokens.includes('mystery'));
  const chars = [
    makeChar({ charKey: 'a:1', name: 'One', description: 'Ancient China detective solving mystery poisons' }),
    makeChar({ charKey: 'a:2', name: 'Two', description: 'Cyberpunk hacker fighting corporate robots in space' }),
  ];
  const model = buildCorpusModel(chars);
  const normSq = Array.from(model.textVectors[0].values()).reduce((s, v) => s + v * v, 0);
  assert.ok(Math.abs(normSq - 1) < 1e-6, `Expected L2 norm = 1, got ${normSq}`);
  const bm25Same = computeBm25Score(model.bm25TermFreqs[0], 0, model);
  const bm25Diff = computeBm25Score(model.bm25TermFreqs[0], 1, model);
  assert.ok(bm25Same > bm25Diff, 'BM25 should score identical document higher than unrelated one');
});

test('PPMI + Bayesian k-NN tag predictor beats generic noise and exposes lift', () => {
  const corpus = [
    makeChar({ charKey: 'a:1', name: 'M1', apiTags: ['Mystery', 'Historical', 'Detective', 'Politics'], apiTagRanks: { mystery: 92, historical: 88, detective: 85, politics: 80 } }),
    makeChar({ charKey: 'a:2', name: 'M2', apiTags: ['Mystery', 'Historical', 'Detective', 'Court'], apiTagRanks: { mystery: 90, historical: 86, detective: 84, court: 78 } }),
    makeChar({ charKey: 'a:3', name: 'M3', apiTags: ['Mystery', 'Historical', 'Detective'], apiTagRanks: { mystery: 92, historical: 85, detective: 82 } }),
    makeChar({ charKey: 'a:4', name: 'S1', apiTags: ['Action', 'Shounen', 'Super Power'], apiTagRanks: { action: 95, shounen: 90, 'super power': 85 } }),
    makeChar({ charKey: 'a:5', name: 'S2', apiTags: ['Action', 'Shounen', 'Super Power'], apiTagRanks: { action: 94, shounen: 89, 'super power': 84 } }),
    makeChar({ charKey: 'a:6', name: 'S3', apiTags: ['Action', 'Shounen', 'Super Power'], apiTagRanks: { action: 93, shounen: 88, 'super power': 83 } }),
    makeChar({ charKey: 'a:7', name: 'S4', apiTags: ['Action', 'Shounen', 'Super Power'], apiTagRanks: { action: 92, shounen: 87, 'super power': 82 } }),
    makeChar({ charKey: 'a:8', name: 'S5', apiTags: ['Action', 'Shounen', 'Super Power'], apiTagRanks: { action: 91, shounen: 86, 'super power': 81 } }),
  ];

  const model = buildCorpusModel(corpus);
  const normW = normalizeWeights(DEFAULT_WEIGHTS);
  // M3 has Mystery + Historical + Detective, missing Politics & Court
  const preds = predictTagsForIndex(2, corpus, model, normW, { maxPredictions: 5, kNeighbors: 4 });
  const predNames = preds.map((p) => p.tag);
  assert.ok(predNames.includes('Politics') || predNames.includes('Court'), `Expected Politics/Court, got ${predNames.join(', ')}`);
  assert.equal(predNames.includes('Action'), false, 'Should not predict unrelated ubiquitous Action tag');
  assert.ok(preds[0].lift > 1.0, `Expected lift > 1.0, got ${preds[0].lift}`);
});

test('L2 logistic regression learns signed preferences and ranks liked archetypes above disliked ones', () => {
  const chars = [
    makeChar({ charKey: 'a:1', name: 'Mystery A', apiTags: ['Mystery', 'Detective', 'Historical'], traits: { personality: ['Curieuse'], appearance: [], archetype: ['Détective'], behavior: [], universe: ['Mystère'], role: ['Protagoniste'] } }),
    makeChar({ charKey: 'a:2', name: 'Mystery B', apiTags: ['Mystery', 'Detective', 'Politics'], traits: { personality: ['Curieuse'], appearance: [], archetype: ['Détective'], behavior: [], universe: ['Mystère'], role: ['Protagoniste'] } }),
    makeChar({ charKey: 'a:3', name: 'Gore A', apiTags: ['Gore', 'Horror', 'Survival'], traits: { personality: ['Stoïque'], appearance: [], archetype: ['Combattante'], behavior: [], universe: ['Surnaturel'], role: ['Antagoniste'] } }),
    makeChar({ charKey: 'a:4', name: 'Gore B', apiTags: ['Gore', 'Horror', 'Action'], traits: { personality: ['Stoïque'], appearance: [], archetype: ['Combattante'], behavior: [], universe: ['Surnaturel'], role: ['Antagoniste'] } }),
    makeChar({ charKey: 'a:5', name: 'Target Mystery', apiTags: ['Mystery', 'Historical'], traits: { personality: ['Curieuse'], appearance: [], archetype: ['Détective'], behavior: [], universe: ['Mystère'], role: [] } }),
    makeChar({ charKey: 'a:6', name: 'Target Gore', apiTags: ['Gore', 'Survival'], traits: { personality: ['Stoïque'], appearance: [], archetype: ['Combattante'], behavior: [], universe: ['Surnaturel'], role: [] } }),
  ];

  const interactions = new Map<string, UserInteraction>([
    ['a:1', { charKey: 'a:1', isFavorite: true, rating: 10, feedback: 'like' }],
    ['a:2', { charKey: 'a:2', isFavorite: false, rating: 9, feedback: 'like' }],
    ['a:3', { charKey: 'a:3', isFavorite: false, rating: 2, feedback: 'dislike' }],
    ['a:4', { charKey: 'a:4', isFavorite: false, rating: 1, feedback: 'not_interested' }],
  ]);

  const model = buildCorpusModel(chars);
  const ml = trainPreferenceModel(interactions, chars, model, normalizeWeights(DEFAULT_WEIGHTS));
  assert.equal(ml.trained, true);
  assert.equal(ml.trainingSamples, 4);
  assert.ok(ml.topPositiveFeatures.length > 0);
  assert.ok(ml.topNegativeFeatures.length > 0);

  const pMystery = ml.predict(chars[4], 4);
  const pGore = ml.predict(chars[5], 5);
  assert.ok(pMystery.probability > pGore.probability + 0.15, `Expected mystery prob (${pMystery.probability}) >> gore prob (${pGore.probability})`);
  assert.ok(pMystery.rocchioCos > pGore.rocchioCos, 'Rocchio cosine should prefer mystery cluster over gore cluster');
});

test('MMR diversification penalizes near-duplicates to surface diverse items', () => {
  const items = [
    { charKey: 'a:1', score: 95 },
    { charKey: 'a:2', score: 94 }, // duplicate of a:1
    { charKey: 'a:3', score: 88 }, // distinct
  ];
  const sim = (a: string, b: string) => {
    const pair = [a, b].sort().join('|');
    if (pair === 'a:1|a:2') return 0.98;
    return 0.05;
  };
  const reranked = mmrRerank(items, 3, sim, 0.7);
  assert.equal(reranked[0].charKey, 'a:1');
  assert.equal(reranked[1].charKey, 'a:3', 'MMR should pick diverse a:3 before near-duplicate a:2');
});

test('cold-start sets coldStart=true and leaves mlProbability null (no fake compatibility)', () => {
  const chars = [
    makeChar({ charKey: 'a:1', name: 'One', apiTags: ['Fantasy', 'Magic'] }),
    makeChar({ charKey: 'a:2', name: 'Two', apiTags: ['Fantasy', 'Adventure'] }),
  ];
  const scored = scoreCandidates(chars, {
    likedChars: [],
    dislikedChars: [],
    notInterestedKeys: new Set(),
    interactionsByKey: new Map(),
  });
  assert.equal(scored[0].coldStart, true);
  assert.equal(scored[0].breakdown.mlProbability, null);
});

test('live LOO-CV evaluation returns valid metrics and outperforms or matches on clustered corpus', () => {
  const corpus = [
    makeChar({ charKey: 'a:1', name: 'M1', series: 'Show M1', apiTags: ['Mystery', 'Historical', 'Detective', 'Politics'] }),
    makeChar({ charKey: 'a:2', name: 'M2', series: 'Show M2', apiTags: ['Mystery', 'Historical', 'Detective', 'Politics'] }),
    makeChar({ charKey: 'a:3', name: 'M3', series: 'Show M3', apiTags: ['Mystery', 'Historical', 'Detective', 'Politics'] }),
    makeChar({ charKey: 'a:4', name: 'C1', series: 'Show C1', apiTags: ['Sci-Fi', 'Cyberpunk', 'Mecha', 'Space'] }),
    makeChar({ charKey: 'a:5', name: 'C2', series: 'Show C2', apiTags: ['Sci-Fi', 'Cyberpunk', 'Mecha', 'Space'] }),
    makeChar({ charKey: 'a:6', name: 'C3', series: 'Show C3', apiTags: ['Sci-Fi', 'Cyberpunk', 'Mecha', 'Space'] }),
  ];
  const model = buildCorpusModel(corpus);
  const res = evaluateTagPredictionLOO(corpus, model, normalizeWeights(DEFAULT_WEIGHTS), 10);
  assert.equal(res.testedItems, 6);
  assert.ok(res.hitRateAt5 >= 50, `Expected strong HitRate@5 on clustered corpus, got ${res.hitRateAt5}`);
  assert.ok(res.mrr > 0.3, `Expected meaningful MRR, got ${res.mrr}`);
  const metrics = computeEngineMetrics(corpus, {
    likedChars: [],
    dislikedChars: [],
    notInterestedKeys: new Set(),
    interactionsByKey: new Map(),
  });
  assert.equal(metrics.corpusSize, 6);
  assert.equal(metrics.uniqueTags, 8);
});
