import type { CardData, HandEvaluation, Player } from '../../types/game';
import { evaluateHand } from '../../game/rules89';

export type VictoryLevel = 1 | 2 | 3;

export interface VictoryPayload {
  /** Unique key per room+round to prevent duplicate animations & reconnect replays */
  roundKey: string;
  level: VictoryLevel;
  winnerId: string;
  winnerName: string;
  isViewerWinner: boolean;
  delta: number;
  finalScore: number;
  startingScore: number;
  handLabel: string;
  multiplier: 1 | 2 | 3;
  isNatural89: boolean;
  resultNote: string | null;
  /** Safe visual clones of winning cards — never references live game state objects */
  winningCards: CardData[];
}

export interface VictoryTimingConfig {
  totalMs: number;
  continueRevealMs: number;
  sounds: {
    cardRisingMs?: number;
    energyBuildupMs?: number;
    goldenExplosionMs?: number;
    victoryTextMs: number;
    crownAppearingMs?: number;
    fireworksMs?: number[];
  };
}

/**
 * Centralized, independently configurable animation & audio timeline
 * for all three victory tiers (all under 2.5s so game flow stays fast).
 */
export const VICTORY_TIMINGS: Record<VictoryLevel, VictoryTimingConfig> = {
  1: {
    totalMs: 2200,
    continueRevealMs: 1650,
    sounds: {
      goldenExplosionMs: 60,
      victoryTextMs: 320,
    },
  },
  2: {
    totalMs: 2400,
    continueRevealMs: 1850,
    sounds: {
      cardRisingMs: 40,
      energyBuildupMs: 520,
      goldenExplosionMs: 880,
      victoryTextMs: 1120,
    },
  },
  3: {
    totalMs: 2450,
    continueRevealMs: 1950,
    sounds: {
      energyBuildupMs: 60,
      crownAppearingMs: 260,
      goldenExplosionMs: 680,
      victoryTextMs: 980,
      fireworksMs: [820, 1180, 1520],
    },
  },
};

export const VICTORY_LEVEL_LABELS: Record<VictoryLevel, string> = {
  1: 'Normal Victory',
  2: 'Special Victory',
  3: 'Exceptional Victory',
};

/**
 * Approved Trigger Option A (maps purely to existing official 89 Legends hand tiers
 * without modifying any scoring or win conditions):
 * - Level 3 (Exceptional): 3× Trips (e.g. 3-3-3), 3× Same Suit, OR Two Face Cards (JJ/QQ/KK/JQ/JK/QK)
 * - Level 2 (Special):     2× Pair / 2× Same Suit OR Natural 8/9
 * - Level 1 (Normal):      Standard 1× point victory (default)
 */
export function classifyVictoryLevel(handEval: HandEvaluation | null): VictoryLevel {
  if (!handEval) return 1;
  if (handEval.multiplier >= 3 || handEval.isTwoFaceCards) {
    return 3;
  }
  if (handEval.multiplier === 2 || handEval.isNatural89) {
    return 2;
  }
  return 1;
}

/**
 * Safely deep-clones card objects for visual-only celebration animations so
 * live game cards are never mutated or shared by reference.
 */
export function cloneCardsForVisuals(cards: CardData[]): CardData[] {
  return cards.map((card, idx) => ({
    id: `vclone-${idx}-${card.id}`,
    suit: card.suit,
    rank: card.rank,
    faceUp: true,
  }));
}

/**
 * Builds an authoritative VictoryPayload from confirmed showdown data.
 * - If the viewer themselves won (delta > 0), celebrates the viewer's win.
 * - Otherwise in multiplayer (when `includeOtherWinners` is true), showcases the
 *   server-confirmed round winner so all connected players see the correct winner.
 */
export function buildVictoryPayload(
  players: Player[],
  viewerId: string,
  roundKey: string,
  includeOtherWinners: boolean
): VictoryPayload | null {
  const viewer = players.find((p) => p.id === viewerId) ?? null;

  let winner: Player | null = null;
  let isViewerWinner = false;

  if (viewer && (viewer.lastRoundDelta ?? 0) > 0) {
    winner = viewer;
    isViewerWinner = true;
  } else if (includeOtherWinners) {
    const positivePlayers = players
      .filter((p) => (p.lastRoundDelta ?? 0) > 0)
      .sort((a, b) => (b.lastRoundDelta ?? 0) - (a.lastRoundDelta ?? 0));
    winner = positivePlayers[0] ?? null;
  }

  if (!winner || (winner.lastRoundDelta ?? 0) <= 0) {
    return null;
  }

  const delta = winner.lastRoundDelta ?? 0;
  const handEval = winner.hand.length >= 2 ? evaluateHand(winner.hand) : null;
  const level = classifyVictoryLevel(handEval);

  return {
    roundKey,
    level,
    winnerId: winner.id,
    winnerName: winner.name,
    isViewerWinner,
    delta,
    finalScore: winner.score,
    startingScore: winner.score - delta,
    handLabel: handEval?.label ?? 'Victory',
    multiplier: handEval?.multiplier ?? 1,
    isNatural89: handEval?.isNatural89 ?? false,
    resultNote: winner.lastResultNote,
    winningCards: cloneCardsForVisuals(winner.hand),
  };
}

/**
 * Detects slower/compact devices to trim simultaneous particles while preserving
 * 60 FPS smoothness and visual drama.
 */
export function isCompactPerformanceMode(): boolean {
  if (typeof window === 'undefined') return false;
  const narrow = window.innerWidth <= 640;
  const lowCores =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency <= 4;
  return narrow || lowCores;
}
