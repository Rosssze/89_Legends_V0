import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardData, GamePhase } from '../types/game';
import { evaluateHand } from '../game/rules89';
import { soundEngine } from '../audio/soundEngine';

export interface PlayerCardSlamState {
  /** Whether the player's initial 2 cards have been slammed face-up */
  initialCardsSlammed: boolean;
  /** Slam style for initial 2 cards once slammed */
  initialSlamStyle: 'none' | 'normal' | 'dramatic';
  /** Whether the 3rd card is currently waiting to be swiped/tapped face-down */
  thirdCardPending: boolean;
  /** Slam style for the 3rd card once thrown */
  thirdSlamStyle: 'none' | 'normal' | 'dramatic';
  /** Live upward drag offset in px for the throwable card */
  dragOffsetY: number;
  /** True while 3rd card is pending or mid-slam (holds settlement reveal) */
  isHoldingSettlement: boolean;
  /** Pointer handlers to attach to the throwable card wrapper */
  pointerHandlers: {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: () => void;
  };
  /** Imperatively reveal initial cards (e.g. if user clicks Draw/Stand early) */
  forceRevealInitial: () => void;
}

/**
 * Manages the interactive "甩牌" (Card Slam) gestures & auto-timers
 * for the human player's initial 2 cards (2s auto-slam) and 3rd card draw (3s auto-slam).
 * Purely visual/presentational — never modifies game logic or card values.
 */
export function usePlayerCardSlam(
  phase: GamePhase | 'lobby',
  roundNumber: number,
  hand: CardData[],
  onSlamImpact?: (kind: 'normal' | 'dramatic') => void,
): PlayerCardSlamState {
  const [initialSlammed, setInitialSlammed] = useState(false);
  const [initialSlamStyle, setInitialSlamStyle] = useState<'none' | 'normal' | 'dramatic'>('none');
  const [thirdPending, setThirdPending] = useState(false);
  const [thirdSlamStyle, setThirdSlamStyle] = useState<'none' | 'normal' | 'dramatic'>('none');
  const [thirdSlammingActive, setThirdSlammingActive] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const onSlamImpactRef = useRef(onSlamImpact);
  useEffect(() => {
    onSlamImpactRef.current = onSlamImpact;
  }, [onSlamImpact]);

  const startedInitialRoundRef = useRef<number>(0);
  const startedThirdRoundRef = useRef<number>(0);
  const dragRef = useRef<{ active: boolean; startY: number; startTime: number }>({
    active: false,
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

  const triggerInitialSlam = useCallback(
    (fastFlick = false) => {
      setInitialSlammed((already) => {
        if (already) return already;
        const style: 'normal' | 'dramatic' =
          fastFlick || isSpecialHand ? 'dramatic' : 'normal';
        setInitialSlamStyle(style);
        setDragOffsetY(0);

        const t1 = window.setTimeout(() => {
          soundEngine.playCardSlam(style === 'dramatic');
          onSlamImpactRef.current?.(style);
        }, 170);
        const t2 = window.setTimeout(() => {
          soundEngine.playCardSlam(style === 'dramatic');
        }, 290);
        timersRef.current.push(t1, t2);
        return true;
      });
    },
    [isSpecialHand],
  );

  const triggerThirdSlam = useCallback(
    (fastFlick = false) => {
      setThirdPending((pending) => {
        if (!pending) return false;
        const style: 'normal' | 'dramatic' =
          fastFlick || isSpecialHand ? 'dramatic' : 'normal';
        setThirdSlamStyle(style);
        setThirdSlammingActive(true);
        setDragOffsetY(0);

        const landT = window.setTimeout(() => {
          soundEngine.playCardSlam(style === 'dramatic');
          onSlamImpactRef.current?.(style);
        }, 175);
        const doneT = window.setTimeout(() => {
          setThirdSlammingActive(false);
        }, 420);
        timersRef.current.push(landT, doneT);
        return false;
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
        setInitialSlammed(false);
        setInitialSlamStyle('none');
        setThirdPending(false);
        setThirdSlamStyle('none');
        setThirdSlammingActive(false);
        setDragOffsetY(0);
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [phase, hand.length, clearTimers]);

  // Initial 2 cards: wait for swipe/tap or auto-slam after 2s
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
        triggerInitialSlam(false);
      }, 2000);
      timersRef.current.push(autoTimer);
      return () => window.clearTimeout(autoTimer);
    }
  }, [hand.length, phase, roundNumber, triggerInitialSlam]);

  // 3rd card draw: hold face-down for swipe/tap or auto-throw after 3s
  useEffect(() => {
    if (
      hand.length === 3 &&
      phase !== 'betting' &&
      phase !== 'lobby' &&
      startedThirdRoundRef.current !== roundNumber
    ) {
      startedThirdRoundRef.current = roundNumber;
      const showT = window.setTimeout(() => {
        setInitialSlammed(true);
        setThirdPending(true);
      }, 0);
      const autoThrowT = window.setTimeout(() => {
        triggerThirdSlam(false);
      }, 3000);
      timersRef.current.push(showT, autoThrowT);
      return () => {
        window.clearTimeout(showT);
        window.clearTimeout(autoThrowT);
      };
    }
  }, [hand.length, phase, roundNumber, triggerThirdSlam]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (initialSlammed && !thirdPending) return;
      dragRef.current = {
        active: true,
        startY: e.clientY,
        startTime: performance.now(),
      };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    [initialSlammed, thirdPending],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragRef.current.active) return;
      const dy = e.clientY - dragRef.current.startY;
      if (dy < 0) {
        setDragOffsetY(Math.max(-90, dy));
      }
    },
    [],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      const dy = e.clientY - dragRef.current.startY;
      const dt = Math.max(16, performance.now() - dragRef.current.startTime);
      const upwardVelocity = dy < 0 ? Math.abs(dy) / dt : 0;
      const isTap = Math.abs(dy) < 14;
      const isUpwardThrow = dy <= -24 || upwardVelocity >= 0.45;
      const isFastFlick = upwardVelocity >= 0.75;

      setDragOffsetY(0);

      if (isTap || isUpwardThrow) {
        if (!initialSlammed) {
          triggerInitialSlam(isFastFlick);
        } else if (thirdPending) {
          triggerThirdSlam(isFastFlick);
        }
      }
    },
    [initialSlammed, thirdPending, triggerInitialSlam, triggerThirdSlam],
  );

  const onPointerCancel = useCallback(() => {
    dragRef.current.active = false;
    setDragOffsetY(0);
  }, []);

  return {
    initialCardsSlammed: initialSlammed,
    initialSlamStyle,
    thirdCardPending: thirdPending,
    thirdSlamStyle,
    dragOffsetY,
    isHoldingSettlement: thirdPending || thirdSlammingActive,
    pointerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
    forceRevealInitial: () => triggerInitialSlam(false),
  };
}
