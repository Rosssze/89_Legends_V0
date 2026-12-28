import type { Player } from '../../types/game';
import { evaluateHand } from '../../game/rules89';

export type MultiplierDramaKind =
  | 'god_of_wealth'
  | 'god_of_gamblers'
  | 'mini_ai_2x'
  | 'mini_ai_3x'
  | 'banker_loss_vignette';

export interface MultiplierDramaEvent {
  roundKey: string;
  kind: MultiplierDramaKind;
  multiplier: 2 | 3;
  winnerId?: string;
  winnerName: string;
  delta: number;
  handLabel: string;
  /** Duration in ms (2x ~2000ms, 3x ~2800ms, mini ~2100ms, vignette ~1250ms) */
  durationMs: number;
  /** True when the full-screen character blocks settlement until exit or tap-to-skip */
  holdsSettlement: boolean;
}

export const CHARACTER_CELEBRATION_DURATIONS = {
  god_of_wealth: 2050,
  god_of_gamblers: 2800,
  mini_ai_2x: 2100,
  mini_ai_3x: 2300,
  banker_loss_vignette: 1250,
} as const;

/**
 * Classifies confirmed showdown results into a dramatic 3D multiplier character
 * celebration without altering any game rules or payout calculation:
 *
 * 1. Human viewer won with a 2x hand -> Full-screen God of Wealth (財神, ~2s)
 * 2. Human viewer won with a 3x hand -> Full-screen God of Gamblers (賭神, ~2.8s)
 * 3. Human viewer lost to Banker's 2x/3x hand -> Brief dark vignette + low drum (NO character!)
 * 4. Otherwise, an AI/opponent won with a 2x/3x hand -> Compact non-blocking mini side character
 */
export function buildMultiplierDramaEvent(
  players: Player[],
  viewerId: string,
  bankerIndex: number,
  roundKey: string
): MultiplierDramaEvent | null {
  const viewer = players.find((p) => p.id === viewerId) ?? null;
  const banker = players[bankerIndex] ?? players.find((p) => p.role === 'banker') ?? null;

  // 1. Human player's own 2x or 3x win -> full-screen character celebration
  if (viewer && (viewer.lastRoundDelta ?? 0) > 0 && viewer.hand.length >= 2) {
    const viewerEval = evaluateHand(viewer.hand);
    if (viewerEval.multiplier >= 3) {
      return {
        roundKey,
        kind: 'god_of_gamblers',
        multiplier: 3,
        winnerId: viewer.id,
        winnerName: viewer.name,
        delta: viewer.lastRoundDelta ?? 0,
        handLabel: viewerEval.label,
        durationMs: CHARACTER_CELEBRATION_DURATIONS.god_of_gamblers,
        holdsSettlement: true,
      };
    }
    if (viewerEval.multiplier === 2) {
      return {
        roundKey,
        kind: 'god_of_wealth',
        multiplier: 2,
        winnerId: viewer.id,
        winnerName: viewer.name,
        delta: viewer.lastRoundDelta ?? 0,
        handLabel: viewerEval.label,
        durationMs: CHARACTER_CELEBRATION_DURATIONS.god_of_wealth,
        holdsSettlement: true,
      };
    }
  }

  // 2. Human viewer lost to Banker's 2x or 3x hand -> dark vignette + low drum, NO character
  if (
    viewer &&
    viewer.role !== 'banker' &&
    viewer.lastOutcome === 'loss' &&
    banker &&
    banker.hand.length >= 2
  ) {
    const bankerEval = evaluateHand(banker.hand);
    if (bankerEval.multiplier >= 2) {
      const mult: 2 | 3 = bankerEval.multiplier >= 3 ? 3 : 2;
      return {
        roundKey,
        kind: 'banker_loss_vignette',
        multiplier: mult,
        winnerId: banker.id,
        winnerName: banker.name,
        delta: viewer.lastRoundDelta ?? 0,
        handLabel: bankerEval.label,
        durationMs: CHARACTER_CELEBRATION_DURATIONS.banker_loss_vignette,
        holdsSettlement: false,
      };
    }
  }

  // 3. AI / opponent / banker multiplier win (when human did NOT lose to banker 2x/3x) -> compact mini side badge
  const oppMultWinners = players
    .filter((p) => p.id !== viewerId && (p.lastRoundDelta ?? 0) > 0 && p.hand.length >= 2)
    .map((p) => ({ player: p, ev: evaluateHand(p.hand) }))
    .filter(({ ev }) => ev.multiplier >= 2)
    .sort((a, b) => b.ev.multiplier - a.ev.multiplier || (b.player.lastRoundDelta ?? 0) - (a.player.lastRoundDelta ?? 0));

  if (oppMultWinners.length > 0) {
    const top = oppMultWinners[0];
    const mult: 2 | 3 = top.ev.multiplier >= 3 ? 3 : 2;
    return {
      roundKey,
      kind: mult === 3 ? 'mini_ai_3x' : 'mini_ai_2x',
      multiplier: mult,
      winnerId: top.player.id,
      winnerName: top.player.name,
      delta: top.player.lastRoundDelta ?? 0,
      handLabel: top.ev.label,
      durationMs:
        mult === 3
          ? CHARACTER_CELEBRATION_DURATIONS.mini_ai_3x
          : CHARACTER_CELEBRATION_DURATIONS.mini_ai_2x,
      holdsSettlement: false,
    };
  }

  return null;
}
