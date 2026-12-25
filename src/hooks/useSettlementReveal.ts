import { useEffect, useMemo, useRef, useState } from 'react';
import type { CardData, GamePhase, Player } from '../types/game';
import { compareBankerVsPlayer, evaluateHand } from '../game/rules89';
import { soundEngine } from '../audio/soundEngine';

export type SettlementStage = 'idle' | 'flipping' | 'points' | 'payouts' | 'ready';

export interface SettlementRevealState {
  stage: SettlementStage;
  /** Opponent seat IDs whose initial cards have slammed face-up */
  flippedSeatIds: ReadonlySet<string>;
  /** True while Banker's initial cards hover face-down for 600ms with heartbeat */
  bankerInitialHeartbeat: boolean;
  /** True while Banker's 3rd card hovers face-down for 600ms with heartbeat */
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
 * Orchestrates the settlement reveal sequence:
 * 1. AI players reveal one by one with card slam, staggered 300ms apart
 * 2. Banker reveals last: hovers face-down 600ms with heartbeat pulse, then slams down
 *    (if Banker has a 3rd card, it also hovers 600ms with heartbeat then slams dramatically)
 * 3. Only AFTER all slams finish, show points badges
 * 4. Then show win/lose amounts and update cash balances
 * 5. Finally show Next Round / Continue controls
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
  const [bankerInitialHeartbeat, setBankerInitialHeartbeat] = useState(false);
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

  // Order: non-banker AI players first (300ms apart), then Banker last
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
        setBankerInitialHeartbeat(false);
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
    const aiStepMs = 300;
    const initialDelayMs = 80;
    const slamFinishMs = 400;

    timers.push(
      window.setTimeout(() => {
        setStage('flipping');
        setFlippedIds([]);
        setBankerInitialHeartbeat(false);
        setBankerThirdHeartbeat(false);
        setBankerThirdSlammed(false);
      }, 0),
    );

    let lastEventEndMs = 120;

    flipOrderIds.forEach((seatId, idx) => {
      const isBankerSeat = bankerOpponent?.id === seatId;
      const isSpecial = specialSet.has(seatId);
      const baseAt = initialDelayMs + idx * aiStepMs;

      if (!isBankerSeat) {
        // AI players reveal one by one, staggered 300ms apart
        timers.push(
          window.setTimeout(() => {
            setFlippedIds((prev) => (prev.includes(seatId) ? prev : [...prev, seatId]));
          }, baseAt),
        );
        timers.push(
          window.setTimeout(() => {
            soundEngine.playCardSlam(isSpecial);
            onSlamImpactRef.current?.(isSpecial ? 'dramatic' : 'normal');
          }, baseAt + 180),
        );
        lastEventEndMs = Math.max(lastEventEndMs, baseAt + slamFinishMs);
      } else {
        // Banker reveals last: hover face-down 600ms with heartbeat, then slam down
        const bankerHoverStart = baseAt;
        const bankerSlamStart = bankerHoverStart + 600;

        timers.push(
          window.setTimeout(() => {
            setBankerInitialHeartbeat(true);
          }, bankerHoverStart),
        );

        timers.push(
          window.setTimeout(() => {
            setBankerInitialHeartbeat(false);
            setFlippedIds((prev) => (prev.includes(seatId) ? prev : [...prev, seatId]));
            if (hasBankerThirdCard) {
              setBankerThirdHeartbeat(true);
            }
          }, bankerSlamStart),
        );

        timers.push(
          window.setTimeout(() => {
            soundEngine.playCardSlam(true);
            onSlamImpactRef.current?.(isSpecial ? 'dramatic' : 'normal');
          }, bankerSlamStart + 180),
        );

        lastEventEndMs = Math.max(lastEventEndMs, bankerSlamStart + slamFinishMs);

        // Banker's 3rd card: slow dramatic auto-slam (600ms heartbeat -> slam)
        if (hasBankerThirdCard) {
          const thirdSlamStart = bankerSlamStart + 600;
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
      }
    });

    // Step 3: Show points badges ONLY after all slams finish
    timers.push(
      window.setTimeout(() => {
        setStage('points');
      }, lastEventEndMs),
    );

    // Step 4: Show win/lose amounts and update cash balances
    const payoutsMs = lastEventEndMs + 400;
    timers.push(
      window.setTimeout(() => {
        setStage('payouts');
      }, payoutsMs),
    );

    // Step 5: Finally show Next Round / Continue button
    const readyMs = payoutsMs + 480;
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
      bankerInitialHeartbeat: false,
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
    bankerInitialHeartbeat,
    bankerThirdHeartbeat,
    bankerThirdSlammed,
    bankerThirdFlippedResult,
    showPoints: stage === 'points' || stage === 'payouts' || stage === 'ready',
    showPayouts: stage === 'payouts' || stage === 'ready',
    showNextRound: stage === 'ready',
  };
}
