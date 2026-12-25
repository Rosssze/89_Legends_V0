import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardData, GamePhase } from '../types/game';
import { evaluateHand } from '../game/rules89';
import { soundEngine } from '../audio/soundEngine';

export type ThirdCardPhase = 'idle' | 'pending' | 'hovering' | 'slamming' | 'landed';

export interface PlayerCardSlamState {
  /** Per-card reveal state for the player's initial 2 cards */
  revealedInitial: [boolean, boolean];
  /** Per-card slam style for the player's initial 2 cards */
  initialSlamStyles: ['none' | 'normal' | 'dramatic', 'none' | 'normal' | 'dramatic'];
  /** True only after both initial cards (0 and 1) are revealed */
  bothInitialRevealed: boolean;
  /** Current phase of the 3rd card draw throw */
  thirdCardPhase: ThirdCardPhase;
  /** Slam style for the 3rd card once slamming/landed */
  thirdSlamStyle: 'none' | 'normal' | 'dramatic';
  /** Live upward drag offset in px for the currently dragged card index */
  activeDragIndex: number | null;
  dragOffsetY: number;
  /** True while player is still revealing initial 2 cards or throwing 3rd card */
  isHoldingSettlement: boolean;
  /** Returns pointer handlers bound to a specific throwable card index (0, 1, or 2) */
  getCardPointerHandlers: (cardIndex: number) => {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: () => void;
  };
}

/**
 * Manages the interactive "甩牌" (Card Slam) reveal flow:
 * - Initial 2 cards: dealt face-down; player taps or swipes up on each card one at a time,
 *   or auto-reveals one after another after 4 seconds.
 * - 3rd card draw: dealt face-down; player swipes/flicks/taps to throw (or 4s auto-throw),
 *   rising & hovering face-down for ~420ms before slamming down (~900ms total).
 */
export function usePlayerCardSlam(
  phase: GamePhase | 'lobby',
  roundNumber: number,
  hand: CardData[],
  onSlamImpact?: (kind: 'normal' | 'dramatic') => void,
): PlayerCardSlamState {
  const [revealedInitial, setRevealedInitial] = useState<[boolean, boolean]>([false, false]);
  const [initialSlamStyles, setInitialSlamStyles] = useState<
    ['none' | 'normal' | 'dramatic', 'none' | 'normal' | 'dramatic']
  >(['none', 'none']);
  const [thirdCardPhase, setThirdCardPhase] = useState<ThirdCardPhase>('idle');
  const [thirdSlamStyle, setThirdSlamStyle] = useState<'none' | 'normal' | 'dramatic'>('none');
  const [activeDragIndex, setActiveDragIndex] = useState<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const onSlamImpactRef = useRef(onSlamImpact);
  useEffect(() => {
    onSlamImpactRef.current = onSlamImpact;
  }, [onSlamImpact]);

  const startedInitialRoundRef = useRef<number>(0);
  const startedThirdRoundRef = useRef<number>(0);
  const dragRef = useRef<{
    active: boolean;
    cardIndex: number;
    startY: number;
    startTime: number;
  }>({
    active: false,
    cardIndex: -1,
    startY: 0,
    startTime: 0,
  });
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const isSpecialHand =
    hand.length >= 2 &&
    (() => {
      const ev = evaluateHand(hand);
      return ev.isNatural89 || ev.isTwoFaceCards || ev.multiplier > 1;
    })();

  const revealSingleInitialCard = useCallback(
    (cardIndex: 0 | 1, fastFlick = false) => {
      const style: 'normal' | 'dramatic' =
        fastFlick || isSpecialHand ? 'dramatic' : 'normal';

      setRevealedInitial((prev) => {
        if (prev[cardIndex]) return prev;
        const next: [boolean, boolean] = [...prev] as [boolean, boolean];
        next[cardIndex] = true;
        return next;
      });

      setInitialSlamStyles((prev) => {
        if (prev[cardIndex] !== 'none') return prev;
        const next: ['none' | 'normal' | 'dramatic', 'none' | 'normal' | 'dramatic'] = [
          ...prev,
        ] as ['none' | 'normal' | 'dramatic', 'none' | 'normal' | 'dramatic'];
        next[cardIndex] = style;
        return next;
      });

      const landT = window.setTimeout(() => {
        soundEngine.playCardSlam(style === 'dramatic');
        onSlamImpactRef.current?.(style);
      }, 175);
      timersRef.current.push(landT);
    },
    [isSpecialHand],
  );

  const triggerThirdCardThrow = useCallback(
    (fastFlick = false) => {
      setThirdCardPhase((curr) => {
        if (curr !== 'pending') return curr;
        const style: 'normal' | 'dramatic' =
          fastFlick || isSpecialHand ? 'dramatic' : 'normal';
        setThirdSlamStyle(style);
        setActiveDragIndex(null);
        setDragOffsetY(0);

        // Phase A (0..420ms): Card rises & hovers face-down (no peeking!)
        // Phase B (420..880ms): Card flips face-up and slams down into slot
        const slamStartT = window.setTimeout(() => {
          setThirdCardPhase('slamming');
        }, 420);

        const landT = window.setTimeout(() => {
          soundEngine.playCardSlam(style === 'dramatic');
          onSlamImpactRef.current?.(style);
        }, 420 + 180);

        const doneT = window.setTimeout(() => {
          setThirdCardPhase('landed');
        }, 880);

        timersRef.current.push(slamStartT, landT, doneT);
        return 'hovering';
      });
    },
    [isSpecialHand],
  );

  // Reset per round when returning to betting/lobby
  useEffect(() => {
    if (phase === 'betting' || phase === 'lobby' || hand.length === 0) {
      startedInitialRoundRef.current = 0;
      startedThirdRoundRef.current = 0;
      clearTimers();
      const t = window.setTimeout(() => {
        setRevealedInitial([false, false]);
        setInitialSlamStyles(['none', 'none']);
        setThirdCardPhase('idle');
        setThirdSlamStyle('none');
        setActiveDragIndex(null);
        setDragOffsetY(0);
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [phase, hand.length, clearTimers]);

  // Initial 2 cards: wait up to 4 seconds, then auto-reveal one after another
  useEffect(() => {
    if (
      hand.length === 2 &&
      phase !== 'betting' &&
      phase !== 'dealing' &&
      phase !== 'lobby' &&
      startedInitialRoundRef.current !== roundNumber
    ) {
      startedInitialRoundRef.current = roundNumber;
      const autoTimer = window.setTimeout(() => {
        revealSingleInitialCard(0, false);
        const secondT = window.setTimeout(() => {
          revealSingleInitialCard(1, false);
        }, 240);
        timersRef.current.push(secondT);
      }, 4000);
      timersRef.current.push(autoTimer);
      return () => window.clearTimeout(autoTimer);
    }
  }, [hand.length, phase, roundNumber, revealSingleInitialCard]);

  // 3rd card draw: hold face-down for swipe/tap or auto-throw after 4 seconds
  useEffect(() => {
    if (
      hand.length === 3 &&
      phase !== 'betting' &&
      phase !== 'lobby' &&
      startedThirdRoundRef.current !== roundNumber
    ) {
      startedThirdRoundRef.current = roundNumber;
      const showT = window.setTimeout(() => {
        setRevealedInitial([true, true]);
        setThirdCardPhase('pending');
      }, 0);
      const autoThrowT = window.setTimeout(() => {
        triggerThirdCardThrow(false);
      }, 4000);
      timersRef.current.push(showT, autoThrowT);
      return () => {
        window.clearTimeout(showT);
        window.clearTimeout(autoThrowT);
      };
    }
  }, [hand.length, phase, roundNumber, triggerThirdCardThrow]);

  const getCardPointerHandlers = useCallback(
    (cardIndex: number) => ({
      onPointerDown: (e: React.PointerEvent) => {
        const isInitialReady =
          cardIndex < 2 &&
          !revealedInitial[cardIndex] &&
          phase !== 'betting' &&
          phase !== 'dealing' &&
          phase !== 'lobby';
        const isThirdReady = cardIndex === 2 && thirdCardPhase === 'pending';
        if (!isInitialReady && !isThirdReady) return;

        dragRef.current = {
          active: true,
          cardIndex,
          startY: e.clientY,
          startTime: performance.now(),
        };
        setActiveDragIndex(cardIndex);
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (!dragRef.current.active || dragRef.current.cardIndex !== cardIndex) return;
        const dy = e.clientY - dragRef.current.startY;
        if (dy < 0) {
          setDragOffsetY(Math.max(-90, dy));
        }
      },
      onPointerUp: (e: React.PointerEvent) => {
        if (!dragRef.current.active || dragRef.current.cardIndex !== cardIndex) return;
        dragRef.current.active = false;
        const dy = e.clientY - dragRef.current.startY;
        const dt = Math.max(16, performance.now() - dragRef.current.startTime);
        const upwardVelocity = dy < 0 ? Math.abs(dy) / dt : 0;
        const isTap = Math.abs(dy) < 14;
        const isUpwardThrow = dy <= -24 || upwardVelocity >= 0.45;
        const isFastFlick = upwardVelocity >= 0.75;

        setActiveDragIndex(null);
        setDragOffsetY(0);

        if (isTap || isUpwardThrow) {
          if (cardIndex === 0 || cardIndex === 1) {
            revealSingleInitialCard(cardIndex, isFastFlick);
          } else if (cardIndex === 2) {
            triggerThirdCardThrow(isFastFlick);
          }
        }
      },
      onPointerCancel: () => {
        dragRef.current.active = false;
        setActiveDragIndex(null);
        setDragOffsetY(0);
      },
    }),
    [phase, revealedInitial, thirdCardPhase, revealSingleInitialCard, triggerThirdCardThrow],
  );

  const bothInitialRevealed =
    hand.length >= 2 && revealedInitial[0] && revealedInitial[1];

  const isHoldingSettlement =
    (hand.length >= 2 && !bothInitialRevealed) ||
    thirdCardPhase === 'pending' ||
    thirdCardPhase === 'hovering' ||
    thirdCardPhase === 'slamming';

  return {
    revealedInitial,
    initialSlamStyles,
    bothInitialRevealed,
    thirdCardPhase,
    thirdSlamStyle,
    activeDragIndex,
    dragOffsetY,
    isHoldingSettlement,
    getCardPointerHandlers,
  };
}
