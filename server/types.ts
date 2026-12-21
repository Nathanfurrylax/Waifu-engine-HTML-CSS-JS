export type DataSource = 'anilist' | 'jikan' | 'waifu_pics';

export type FeedbackAction = 'like' | 'neutral' | 'dislike' | 'not_interested';

export type TraitAxisKey =
  | 'personality'
  | 'appearance'
  | 'archetype'
  | 'behavior'
  | 'universe'
  | 'role';

export type CharacterTraits = Record<TraitAxisKey, string[]>;

export interface PredictedTag {
  tag: string;
  confidence: number; // Calibrated Bayesian posterior probability 0..99
  lift: number; // Ratio P(tag | candidate) / P(tag) in corpus
  pmi: number; // Support-shrunk mean positive pointwise mutual information
  svdScore?: number; // Dense Truncated-SVD latent cosine similarity (0..1)
  fromCharacters: string[];
  likelyLiked: boolean;
  learnedWeight: number | null; // Weight from L2 logistic preference model when trained
}

export interface FeatureContribution {
  label: string;
  kind: 'trait' | 'tag' | 'series' | 'text';
  weight: number; // Signed contribution to preference logit
}

export interface CharacterRecord {
  charKey: string; // e.g. "anilist:1234", "jikan:417", "waifu_pics:waifu:abc"
  source: DataSource;
  externalId: string;
  name: string;
  nativeName: string | null;
  series: string | null;
  imageUrl: string;
  description: string;
  gender: string | null;
  age: string | null;
  category: string;
  favoritesCount: number;
  traits: CharacterTraits;
  apiTags: string[];
  apiTagRanks?: Record<string, number>; // Real 0..100 tag relevance scores from API (e.g. AniList)
  rawUrl: string | null;
  updatedAt: string;
}

export interface PreferenceWeights {
  personality: number; // 0..100
  appearance: number;
  archetype: number;
  behavior: number;
  universe: number;
  role: number;
  minThreshold: number; // 0..95
}

export interface AppearanceSettings {
  theme: 'midnight' | 'light' | 'cyberpunk' | 'neon' | 'vibrant';
  density: 'compact' | 'comfortable' | 'spacious';
  animations: boolean;
}

export interface UserInteraction {
  charKey: string;
  isFavorite: boolean;
  rating: number | null;
  feedback: FeedbackAction | null;
}

export type RecommendationBucket =
  | 'similarite_directe'
  | 'decouverte_proche'
  | 'exploration_libre';

export interface ScoredCharacter extends CharacterRecord {
  score: number; // 0..100 (personalized probability/relevance or Bayesian exploration index in cold-start)
  coldStart: boolean; // True when user has 0 interactions — never misrepresented as personal compatibility
  confidence: number; // 0..100
  confidenceLabel: 'faible' | 'moyenne' | 'élevée';
  coverage: number; // 0..100 (% of 6 immutable axes documented)
  unknownAxes: TraitAxisKey[];
  bucket: RecommendationBucket;
  reasons: string[];
  predictedTags: PredictedTag[];
  breakdown: {
    traitScore: number | null; // IDF-weighted cosine over immutable 6 axes
    textScore: number; // Combined sublinear TF-IDF cosine + BM25 score
    tagScore: number | null; // IDF & rank-weighted API tag cosine
    latentScore: number | null; // Truncated SVD latent semantic cosine (0..100)
    mlProbability: number | null; // Calibrated L2 logistic regression probability (0..100)
    rocchioScore: number | null; // Rocchio prototype cosine (0..100)
    noveltyScore: number; // 1 - max similarity to liked items (0..100)
    preferenceAdjustment: number;
    discoveryBonus: number;
    ucbBonus: number; // UCB exploration bonus 1/sqrt(support + 1)
  };
  modelFactors?: {
    positive: FeatureContribution[];
    negative: FeatureContribution[];
  };
  userState?: UserInteraction;
}

export interface ComparisonRow {
  axis: TraitAxisKey;
  label: string;
  leftValues: string[];
  rightValues: string[];
  status: 'match' | 'partial' | 'different' | 'unknown';
  statusLabel: string;
}

export interface ComparisonResult {
  left: CharacterRecord;
  right: CharacterRecord;
  similarityPercent: number;
  coveragePercent: number;
  sharedTraits: string[];
  sharedApiTags: string[];
  tagSimilarityPercent: number | null;
  latentSimilarityPercent?: number | null;
  textSimilarityPercent: number;
  rows: ComparisonRow[];
  note: string;
}

export interface EngineMetrics {
  algorithm: string;
  corpusSize: number;
  taggedCharacters: number;
  uniqueTags: number;
  uniqueTerms: number;
  svdDimensions?: number;
  evaluation: {
    method: string;
    folds?: number;
    testedItems: number;
    hitRateAt5: number; // %
    baselineHitRateAt5: number; // % (naive corpus popularity baseline)
    precisionAt3: number; // %
    recallAt5: number; // %
    mrr: number; // 0..1
    ndcgAt5: number; // 0..1
    predictionCoverage: number; // %
  };
  userModel: {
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
  };
}
