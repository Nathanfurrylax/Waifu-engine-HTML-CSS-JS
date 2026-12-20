import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEIGHTS,
  compareCharacters,
  diversifyRecommendations,
  extractVerifiedTraits,
  isAllowedWaifuCategory,
  isValidHttpsUrl,
  sanitizeDescription,
  scoreCandidates,
} from './engine.ts';
import type { CharacterRecord } from './types.ts';

function makeChar(overrides: Partial<CharacterRecord> & { charKey: string; name: string }): CharacterRecord {
  return {
    source: 'anilist',
    externalId: overrides.charKey.split(':')[1] || '1',
    nativeName: null,
    series: 'Test Series',
    imageUrl: 'https://s4.anilist.co/file/anilistcdn/character/large/b1.png',
    description: '',
    gender: null,
    age: null,
    category: 'anime',
    favoritesCount: 500,
    traits: {
      personality: [],
      appearance: [],
      archetype: [],
      behavior: [],
      universe: [],
      role: [],
    },
    apiTags: [],
    rawUrl: null,
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

test('sanitizeDescription strips HTML, spoilers, and entities safely', () => {
  const dirty = '<p>A <b>calm</b> scholar of _Sousou no Frieren_ ~!big plot twist!~ [spoiler]hidden[/spoiler] &amp; ally.<br/>Second line.</p>';
  const clean = sanitizeDescription(dirty);
  assert.equal(clean.includes('<'), false);
  assert.equal(clean.includes('_'), false);
  assert.equal(clean.includes('big plot twist'), false);
  assert.equal(clean.includes('hidden'), false);
  assert.match(clean, /Sousou no Frieren/);
  assert.match(clean, /calm scholar/);
  assert.match(clean, /& ally\./);
  assert.match(clean, /Second line\./);
});

test('isValidHttpsUrl accepts only https URLs', () => {
  assert.equal(isValidHttpsUrl('https://s4.anilist.co/img.png'), true);
  assert.equal(isValidHttpsUrl('http://insecure.example/img.png'), false);
  assert.equal(isValidHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsUrl('data:image/svg+xml,<svg></svg>'), false);
  assert.equal(isValidHttpsUrl(''), false);
});

test('isAllowedWaifuCategory enforces strict SFW allowlist', () => {
  assert.equal(isAllowedWaifuCategory('waifu'), true);
  assert.equal(isAllowedWaifuCategory('neko'), true);
  assert.equal(isAllowedWaifuCategory('megumin'), true);
  assert.equal(isAllowedWaifuCategory('nsfw'), false);
  assert.equal(isAllowedWaifuCategory('../admin'), false);
});

test('extractVerifiedTraits never invents traits when description is empty', () => {
  const traits = extractVerifiedTraits({ description: '', series: null, category: 'anime' });
  assert.deepEqual(traits.personality, []);
  assert.deepEqual(traits.appearance, []);
  assert.deepEqual(traits.archetype, []);
  assert.deepEqual(traits.behavior, []);
  assert.deepEqual(traits.universe, []);
  assert.deepEqual(traits.role, []);
});

test('unknown traits never penalize compatibility score', () => {
  const liked = makeChar({
    charKey: 'anilist:1',
    name: 'Violet',
    series: 'Evergarden',
    description: 'Calm, loyal scholar in a fantasy kingdom.',
    traits: {
      personality: ['Calme', 'Loyale'],
      appearance: ['Cheveux blonds'],
      archetype: ['Érudite'],
      behavior: ['Polie'],
      universe: ['Fantasy'],
      role: ['Protagoniste'],
    },
  });

  const unknownChar = makeChar({
    charKey: 'waifu_pics:waifu:abc',
    name: 'Waifu #ABC',
    source: 'waifu_pics',
    series: 'Waifu.pics SFW',
    favoritesCount: 500,
    description: '',
    traits: { personality: [], appearance: [], archetype: [], behavior: [], universe: [], role: [] },
  });

  const conflictingChar = makeChar({
    charKey: 'anilist:2',
    name: 'Chaos',
    series: 'Evergarden',
    favoritesCount: 500,
    description: 'Impulsive antagonist.',
    traits: {
      personality: ['Espiègle'],
      appearance: ['Cheveux rouges'],
      archetype: ['Rivale'],
      behavior: ['Audacieuse'],
      universe: ['Science-fiction'],
      role: ['Antagoniste'],
    },
  });

  const scored = scoreCandidates(
    [unknownChar, conflictingChar],
    {
      likedChars: [liked],
      dislikedChars: [],
      notInterestedKeys: new Set(),
      interactionsByKey: new Map(),
    },
    DEFAULT_WEIGHTS,
  );

  const u = scored.find((s) => s.charKey === 'waifu_pics:waifu:abc')!;
  const c = scored.find((s) => s.charKey === 'anilist:2')!;
  assert.equal(u.breakdown.traitScore, null);
  assert.equal(u.unknownAxes.length, 6);
  assert.ok(u.score > c.score, `Unknown traits (${u.score}) should not be penalized below conflicting traits (${c.score})`);
});

test('diversifyRecommendations balances buckets and respects minThreshold', () => {
  const chars = [
    makeChar({ charKey: 'a:1', name: 'A1', favoritesCount: 5000, series: 'S1' }),
    makeChar({ charKey: 'a:2', name: 'A2', favoritesCount: 4000, series: 'S2' }),
    makeChar({ charKey: 'a:3', name: 'A3', favoritesCount: 3000, series: 'S3' }),
    makeChar({ charKey: 'a:4', name: 'A4', favoritesCount: 100, series: 'S4' }),
    makeChar({ charKey: 'a:5', name: 'A5', favoritesCount: 50, series: 'S5' }),
    makeChar({ charKey: 'a:6', name: 'A6', favoritesCount: 10, series: 'S6' }),
  ];
  const scored = scoreCandidates(
    chars,
    { likedChars: [], dislikedChars: [], notInterestedKeys: new Set(), interactionsByKey: new Map() },
    DEFAULT_WEIGHTS,
  );
  const diversified = diversifyRecommendations(scored, 4, 30);
  assert.equal(diversified.length, 4);
  assert.ok(diversified.every((item) => item.score >= 30));
});

test('compareCharacters marks missing axes as Inconnu (non pénalisé)', () => {
  const a = makeChar({
    charKey: 'a:1',
    name: 'Frieren',
    traits: {
      personality: ['Calme'],
      appearance: ['Cheveux argentés'],
      archetype: ['Magicienne'],
      behavior: [],
      universe: ['Fantasy'],
      role: [],
    },
  });
  const b = makeChar({
    charKey: 'a:2',
    name: 'Fern',
    traits: {
      personality: ['Calme', 'Disciplinée'],
      appearance: [],
      archetype: ['Magicienne'],
      behavior: ['Appliquée'],
      universe: ['Fantasy'],
      role: [],
    },
  });

  const cmp = compareCharacters(a, b, DEFAULT_WEIGHTS);
  assert.equal(cmp.coveragePercent, 50); // 3 of 6 axes documented on both sides
  const appearanceRow = cmp.rows.find((r) => r.axis === 'appearance')!;
  assert.equal(appearanceRow.status, 'unknown');
  assert.equal(appearanceRow.statusLabel, 'Inconnu (non pénalisé)');
  assert.ok(cmp.sharedTraits.includes('Calme'));
  assert.ok(cmp.sharedTraits.includes('Magicienne'));
});

test('predicts missing API tags from similar characters and flags liked tags', () => {
  const liked = makeChar({
    charKey: 'anilist:10',
    name: 'Frieren',
    series: 'Sousou no Frieren',
    description: 'Calm elf mage traveling in a fantasy world.',
    apiTags: ['Fantasy', 'Adventure', 'Magic', 'Elves'],
    traits: {
      personality: ['Calme'],
      appearance: ['Cheveux argentés'],
      archetype: ['Magicienne'],
      behavior: [],
      universe: ['Fantasy'],
      role: ['Protagoniste'],
    },
  });

  const neighbor = makeChar({
    charKey: 'anilist:11',
    name: 'Fern',
    series: 'Sousou no Frieren',
    description: 'Calm mage traveling with her master in a fantasy world.',
    apiTags: ['Fantasy', 'Adventure', 'Magic', 'Coming of Age'],
    traits: {
      personality: ['Calme'],
      appearance: [],
      archetype: ['Magicienne'],
      behavior: [],
      universe: ['Fantasy'],
      role: ['Alliée'],
    },
  });

  const candidate = makeChar({
    charKey: 'anilist:12',
    name: 'Roxy',
    series: 'Mushoku Tensei',
    description: 'Calm blue-haired mage teaching magic in a fantasy world.',
    apiTags: ['Fantasy', 'Magic'], // Missing "Adventure" and "Elves" / "Coming of Age"
    traits: {
      personality: ['Calme'],
      appearance: ['Cheveux bleus'],
      archetype: ['Magicienne'],
      behavior: [],
      universe: ['Fantasy'],
      role: ['Mentor'],
    },
  });

  const scored = scoreCandidates(
    [candidate, neighbor],
    {
      likedChars: [liked],
      dislikedChars: [],
      notInterestedKeys: new Set(),
      interactionsByKey: new Map(),
    },
    DEFAULT_WEIGHTS,
  );

  const roxy = scored.find((s) => s.charKey === 'anilist:12')!;
  assert.ok(roxy.predictedTags.length > 0, 'Should predict tags from similar characters');
  const advPred = roxy.predictedTags.find((p) => p.tag === 'Adventure');
  assert.ok(advPred, 'Should predict Adventure from Frieren/Fern');
  assert.equal(advPred.likelyLiked, true);
  assert.equal(roxy.apiTags.includes('Adventure'), false, 'Predicted tag must not mutate verified apiTags');
});

test('never predicts contradictory protagonist gender tags', () => {
  const candidate = makeChar({
    charKey: 'anilist:20',
    name: 'Maomao',
    series: 'The Apothecary Diaries',
    gender: 'Female',
    description: 'Curious detective apothecary solving mysteries in the palace.',
    apiTags: ['Drama', 'Mystery', 'Female Protagonist'],
    traits: {
      personality: ['Curieuse'],
      appearance: [],
      archetype: ['Détective'],
      behavior: [],
      universe: ['Mystère'],
      role: ['Protagoniste'],
    },
  });

  const maleNeighbor = makeChar({
    charKey: 'anilist:21',
    name: 'Kaneki',
    series: 'Tokyo Ghoul',
    gender: 'Male',
    description: 'Curious protagonist surviving dark mysteries.',
    apiTags: ['Drama', 'Mystery', 'Male Protagonist', 'Survival'],
    traits: {
      personality: ['Curieuse'],
      appearance: [],
      archetype: ['Détective'],
      behavior: [],
      universe: ['Mystère'],
      role: ['Protagoniste'],
    },
  });

  const scored = scoreCandidates(
    [candidate, maleNeighbor],
    { likedChars: [], dislikedChars: [], notInterestedKeys: new Set(), interactionsByKey: new Map() },
    DEFAULT_WEIGHTS,
  );
  const maomao = scored.find((s) => s.charKey === 'anilist:20')!;
  assert.equal(maomao.predictedTags.some((p) => p.tag === 'Male Protagonist'), false);
  assert.ok(maomao.predictedTags.some((p) => p.tag === 'Survival'));
});
