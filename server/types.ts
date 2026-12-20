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
  score: number; // 0..100
  confidence: number; // 0..100
  confidenceLabel: 'faible' | 'moyenne' | 'élevée';
  coverage: number; // 0..100 (% of 6 axes documented)
  unknownAxes: TraitAxisKey[];
  bucket: RecommendationBucket;
  reasons: string[];
  breakdown: {
    traitScore: number | null;
    textScore: number;
    preferenceAdjustment: number;
    discoveryBonus: number;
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
  rows: ComparisonRow[];
  note: string;
}
