export type RingId = 'outer' | 'middle' | 'inner';
export type DifficultyMode = 'mixto' | 'facil' | 'medio' | 'dificil';

export interface WordCard {
  outerWord: string;
  middleWord: string;
  innerWord: string;
  outerOffset: number;
  middleOffset: number;
  innerOffset: number;
  activeRing: RingId;
}

export interface RingMeta {
  id: RingId;
  label: string;
  shortLabel: string;
  colorName: string;
  hex: string;
  basePoints: number;
}

export declare const RING_META: Record<RingId, RingMeta>;
export declare const INNER_WORDS: readonly string[];
export declare const MIDDLE_WORDS: readonly string[];
export declare const OUTER_WORDS: readonly string[];

export declare function toRingLetters(word: string): string[];
export declare function normalizeSpanish(input: string): string;
export declare function doesTranscriptMatchWord(transcript: string, targetWord: string): boolean;
export declare function getActiveWord(card: WordCard): string;
export declare function getCardWords(card: WordCard): string[];
export declare function generateCard(difficulty?: DifficultyMode, usedWords?: string[]): WordCard;
export declare function calculateRoundPoints(activeRing: RingId, roundStartedAtMs: number, nowMs?: number): number;
