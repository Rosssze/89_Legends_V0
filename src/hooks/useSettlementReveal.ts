import { useEffect, useMemo, useRef, useState } from 'react';
import type { CardData, GamePhase, Player } from '../types/game';
import { compareBankerVsPlayer, evaluateHand } from '../game/rules89';
import { soundEngine } from '../audio/soundEngine';

export type SettlementStage = 'idle' | 'flipping' | 'points' | 'payouts' | 'ready';

export interface SettlementRevealState {
  stage: SettlementStage;
  /** Opponent seat IDs whose initial (or all) cards have flipped face-up */
  flippedSeatIds: ReadonlySet<string>;
  /** True while Banker's 3rd card is hovering face-down with a 600ms heartbeat pulse */
  bankerThirdHeartbeat: boolean;
  /** True once Banker's 3rd card has slammed down face-up */
  bankerThirdSlammed: boolean;
  /** True if Banker's 3rd card flipped the human outcome (win<->loss) */
  bankerThirdFlippedResult: boolean;
  showPoints: boolean;
  showPayouts: boolean;
  showNextRound: boolean;
}

/**
 * Orchestrates the 4-step settlement reveal sequence with staggered card slams:
 * 1. Flip Banker/AI cards face-up one by one with slam + sound (non-bankers first, Banker last;
 *    Banker's 3rd card hovers face-down for 600ms with heartbeat before slamming)
 * 2. After all flips/slams finish, reveal points/hand badges
 * 3. Reveal win/lose amounts and update cash balances
 * 4. Reveal Next Round / Continue controls
 */
export function useSettlementReveal(
  phase: GamePhase | 'lobby',
  roundNumber: number,
  opponents: Player[],
  humanHand: CardData[] = [],
  holdReveal = false,
  onSlamImpact?: (kind: 'normal' | 'dramatic') => void,
): SettlementRevealState {
  const [stage, setStage] = useState<SettlementStage>('idle');
  const [flippedIds, setFlippedIds] = useState<string[]>([]);
  const [bankerThirdHeartbeat, setBankerThirdHeartbeat] = useState(false);
  const [bankerThirdSlammed, setBankerThirdSlammed] = useState(false);
  const lastStartedRoundRef = useRef<number>(0);
  const onSlamImpactRef = useRef(onSlamImpact);

  useEffect(() => {
    onSlamImpactRef.current = onSlamImpact;
  }, [onSlamImpact]);

  const bankerOpponent = useMemo(
    () => opponents.find((p) => p.role === 'banker' && p.hand.length > 0) ?? null,
    [opponents],
  );

  const hasBankerThirdCard = Boolean(bankerOpponent && bankerOpponent.hand.length === 3);

  const bankerThirdFlippedResult = useMemo(() => {
    if (!bankerOpponent || bankerOpponent.hand.length < 3 || humanHand.length < 2) {
      return false;
    }
    const before = compareBankerVsPlayer(bankerOpponent.hand.slice(0, 2), humanHand).winner;
    const after = compareBankerVsPlayer(bankerOpponent.hand, humanHand).winner;
    return (
      (before === 'player' && after === 'banker') ||
      (before === 'banker' && after === 'player')
    );
  }, [bankerOpponent, humanHand]);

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

  const specialSeatKey = useMemo(() => {
    return opponents
      .filter((p) => {
        if (p.hand.length < 2) return false;
        const ev = evaluateHand(p.hand);
        return ev.isNatural89 || ev.isTwoFaceCards || ev.multiplier > 1;
      })
      .map((p) => p.id)
      .join('|');
  }, [opponents]);

  useEffect(() => {
    if (phase !== 'showdown' || holdReveal) {
      lastStartedRoundRef.current = 0;
      const resetT = window.setTimeout(() => {
        setStage('idle');
        setFlippedIds([]);
        setBankerThirdHeartbeat(false);
        setBankerThirdSlammed(false);
      }, 0);
      return () => window.clearTimeout(resetT);
    }

    if (lastStartedRoundRef.current === roundNumber) return;
    lastStartedRoundRef.current = roundNumber;

    const flipOrderIds = flipOrderKey ? flipOrderKey.split('|') : [];
    const specialSet = new Set(specialSeatKey ? specialSeatKey.split('|') : []);
    const timers: number[] = [];
    const stepMs = flipOrderIds.length <= 4 ? 320 : 230;
    const initialDelayMs = 80;
    const slamFinishMs = 390;

    // Step 1: Start in 'flipping' with all opponent cards face-down, then flip/slam one by one
    timers.push(
      window.setTimeout(() => {
        setStage('flipping');
        setFlippedIds([]);
        setBankerThirdHeartbeat(false);
        setBankerThirdSlammed(false);
      }, 0),
    );

    let lastEventEndMs = 120;

    flipOrderIds.forEach((seatId, idx) => {
      const startAt = initialDelayMs + idx * stepMs;
      const isBankerSeat = bankerOpponent?.id === seatId;
      const isSpecial = specialSet.has(seatId);

      const t = window.setTimeout(() => {
        setFlippedIds((prev) => (prev.includes(seatId) ? prev : [...prev, seatId]));
        if (isBankerSeat && hasBankerThirdCard) {
          setBankerThirdHeartbeat(true);
        }
      }, startAt);
      timers.push(t);

      // Landing slam sound + subtle table shake (~180ms after start)
      const landT = window.setTimeout(() => {
        soundEngine.playCardSlam(isSpecial);
        onSlamImpactRef.current?.(isSpecial ? 'dramatic' : 'normal');
      }, startAt + 180);
      timers.push(landT);

      lastEventEndMs = Math.max(lastEventEndMs, startAt + slamFinishMs);

      // If Banker has a 3rd card, hover face-down for 600ms with heartbeat, then slam down!
      if (isBankerSeat && hasBankerThirdCard) {
        const thirdSlamStart = startAt + 600;
        const isDramaticThird = isSpecial || bankerThirdFlippedResult;

        timers.push(
          window.setTimeout(() => {
            setBankerThirdHeartbeat(false);
            setBankerThirdSlammed(true);
          }, thirdSlamStart),
        );

        timers.push(
          window.setTimeout(() => {
            soundEngine.playCardSlam(isDramaticThird);
            onSlamImpactRef.current?.(isDramaticThird ? 'dramatic' : 'normal');
          }, thirdSlamStart + 180),
        );

        lastEventEndMs = Math.max(lastEventEndMs, thirdSlamStart + slamFinishMs);
      }
    });

    // Step 2: Show points badges ONLY after all flips & slams finish
    timers.push(
      window.setTimeout(() => {
        setStage('points');
      }, lastEventEndMs),
    );

    // Step 3: Show win/lose amounts and update cash balances
    const payoutsMs = lastEventEndMs + 420;
    timers.push(
      window.setTimeout(() => {
        setStage('payouts');
      }, payoutsMs),
    );

    // Step 4: Finally show Next Round / Continue button
    const readyMs = payoutsMs + 500;
    timers.push(
      window.setTimeout(() => {
        setStage('ready');
      }, readyMs),
    );

    return () => {
      lastStartedRoundRef.current = 0;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [
    phase,
    roundNumber,
    flipOrderKey,
    specialSeatKey,
    holdReveal,
    bankerOpponent?.id,
    hasBankerThirdCard,
    bankerThirdFlippedResult,
  ]);

  const flippedSeatIds = useMemo(() => new Set(flippedIds), [flippedIds]);

  if (phase !== 'showdown' || holdReveal) {
    return {
      stage: 'idle',
      flippedSeatIds,
      bankerThirdHeartbeat: false,
      bankerThirdSlammed: false,
      bankerThirdFlippedResult,
      showPoints: phase !== 'showdown',
      showPayouts: phase !== 'showdown',
      showNextRound: false,
    };
  }

  return {
    stage,
    flippedSeatIds,
    bankerThirdHeartbeat,
    bankerThirdSlammed,
    bankerThirdFlippedResult,
    showPoints: stage === 'points' || stage === 'payouts' || stage === 'ready',
    showPayouts: stage === 'payouts' || stage === 'ready',
    showNextRound: stage === 'ready',
  };
}
