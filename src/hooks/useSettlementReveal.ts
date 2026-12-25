import { useEffect, useMemo, useRef, useState } from 'react';
import type { GamePhase, Player } from '../types/game';
import { soundEngine } from '../audio/soundEngine';

export type SettlementStage = 'idle' | 'flipping' | 'points' | 'payouts' | 'ready';

export interface SettlementRevealState {
  stage: SettlementStage;
  /** Opponent seat IDs whose cards have flipped face-up so far during showdown */
  flippedSeatIds: ReadonlySet<string>;
  showPoints: boolean;
  showPayouts: boolean;
  showNextRound: boolean;
}

/**
 * Orchestrates the 4-step settlement reveal sequence without altering game logic or payouts:
 * 1. Flip Banker/AI cards face-up one by one (non-bankers first, Banker last)
 * 2. After all flips finish, reveal points/hand badges
 * 3. Reveal win/lose amounts and update cash balances
 * 4. Reveal Next Round / Continue controls
 */
export function useSettlementReveal(
  phase: GamePhase | 'lobby',
  roundNumber: number,
  opponents: Player[],
): SettlementRevealState {
  const [stage, setStage] = useState<SettlementStage>('idle');
  const [flippedIds, setFlippedIds] = useState<string[]>([]);
  const lastStartedRoundRef = useRef<number>(0);

  // Order: non-banker opponents first, then Banker last for suspense
  const flipOrderKey = useMemo(() => {
    const nonBankers = opponents
      .filter((p) => p.role !== 'banker' && p.hand.length > 0)
      .map((p) => p.id);
    const bankers = opponents
      .filter((p) => p.role === 'banker' && p.hand.length > 0)
      .map((p) => p.id);
    return [...nonBankers, ...bankers].join('|');
  }, [opponents]);

  useEffect(() => {
    if (phase !== 'showdown') {
      lastStartedRoundRef.current = 0;
      const resetT = window.setTimeout(() => {
        setStage('idle');
        setFlippedIds([]);
      }, 0);
      return () => window.clearTimeout(resetT);
    }

    if (lastStartedRoundRef.current === roundNumber) return;
    lastStartedRoundRef.current = roundNumber;

    const flipOrderIds = flipOrderKey ? flipOrderKey.split('|') : [];
    const timers: number[] = [];
    const stepMs = flipOrderIds.length <= 4 ? 320 : 220;
    const initialDelayMs = 100;
    const flipAnimDurationMs = 420;

    // Step 1: Start in 'flipping' with all opponent cards face-down, then flip one by one
    timers.push(
      window.setTimeout(() => {
        setStage('flipping');
        setFlippedIds([]);
      }, 0),
    );

    flipOrderIds.forEach((seatId, idx) => {
      const t = window.setTimeout(() => {
        soundEngine.playCardDeal();
        setFlippedIds((prev) => (prev.includes(seatId) ? prev : [...prev, seatId]));
      }, initialDelayMs + idx * stepMs);
      timers.push(t);
    });

    const allFlipsDoneMs =
      flipOrderIds.length > 0
        ? initialDelayMs + (flipOrderIds.length - 1) * stepMs + flipAnimDurationMs
        : 120;

    // Step 2: Show points badges ONLY after all flips finish
    timers.push(
      window.setTimeout(() => {
        setStage('points');
      }, allFlipsDoneMs),
    );

    // Step 3: Show win/lose amounts and update cash balances
    const payoutsMs = allFlipsDoneMs + 450;
    timers.push(
      window.setTimeout(() => {
        setStage('payouts');
      }, payoutsMs),
    );

    // Step 4: Finally show Next Round / Continue button
    const readyMs = payoutsMs + 550;
    timers.push(
      window.setTimeout(() => {
        setStage('ready');
      }, readyMs),
    );

    return () => {
      lastStartedRoundRef.current = 0;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [phase, roundNumber, flipOrderKey]);

  const flippedSeatIds = useMemo(() => new Set(flippedIds), [flippedIds]);

  if (phase !== 'showdown') {
    return {
      stage: 'idle',
      flippedSeatIds,
      showPoints: true,
      showPayouts: true,
      showNextRound: false,
    };
  }

  return {
    stage,
    flippedSeatIds,
    showPoints: stage === 'points' || stage === 'payouts' || stage === 'ready',
    showPayouts: stage === 'payouts' || stage === 'ready',
    showNextRound: stage === 'ready',
  };
}
