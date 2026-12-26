import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardData, GamePhase } from '../types/game';
import { evaluateHand } from '../game/rules89';
import { soundEngine } from '../audio/soundEngine';

export type ThirdCardPhase = 'idle' | 'pending' | 'hovering' | 'slamming' | 'landed';
export type PeelDirection = 'up' | 'left';

const AUTO_REVEAL_MS = 5000;
const PEEL_THRESHOLD = 0.6;
const INITIAL_CARD_DRAG_PX = 145;
const THIRD_CARD_DRAG_PX = 225;
const INITIAL_RESISTANCE_LERP = 0.28;
const THIRD_RESISTANCE_LERP = 0.15;

function safeVibrate(pattern: number | number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore vibration restrictions on unsupported platforms
    }
  }
}

export interface PlayerCardSlamState {
  /** Per-card reveal state for the player's initial 2 cards */
  revealedInitial: [boolean, boolean];
  /** Per-card slam style for the player's initial 2 cards */
  initialSlamStyles: ['none' | 'normal' | 'dramatic', 'none' | 'normal' | 'dramatic'];
  /** True only after both initial cards (0 and 1) are revealed */
  bothInitialRevealed: boolean;
  /** Current phase of the 3rd card draw reveal */
  thirdCardPhase: ThirdCardPhase;
  /** Slam style for the 3rd card once slamming/landed */
  thirdSlamStyle: 'none' | 'normal' | 'dramatic';
  /** True when the player's hand is Natural 8/9, Pair, or Same-Suit (leaks golden glow during peel) */
  isSpecialHand: boolean;
  /** Index (0, 1, or 2) currently being peeled or springing back */
  activePeelIndex: number | null;
  /** Smoothed peel progress from 0 to 1 */
  peelProgress: number;
  /** Locked drag axis for the active peel ('up' = bottom-to-top, 'left' = right-to-left) */
  peelDirection: PeelDirection;
  /** True briefly when released before 60% and springing back face-down */
  peelSpringBack: boolean;
  /** Live upward drag offset in px (legacy/compatibility; 0 during peel) */
  activeDragIndex: number | null;
  dragOffsetY: number;
  /** True while player is still revealing initial 2 cards or 3rd card */
  isHoldingSettlement: boolean;
  /** Returns pointer handlers bound to a specific peelable card index (0, 1, or 2) */
  getCardPointerHandlers: (cardIndex: number) => {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: () => void;
  };
}

/**
 * Manages the interactive Slow Card Peel ("捽牌") + Card Slam ("甩牌") reveal flow:
 * - Drag bottom-to-top OR right-to-left on any face-down player card (initial 2 cards & 3rd card)
 *   to peel it open slowly with friction lag, bending sound, and haptic milestones (25/50/75%).
 * - Release < 60%: card springs back face-down so the player can peel again.
 * - Release >= 60% (or fast flick / simple tap): card snaps fully open with the slam animation.
 * - 3rd card has heavier resistance & longer drag distance for maximum tension.
 * - 5-second safety auto-reveal timers guarantee the game never gets stuck (paused while actively dragging).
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

  const [activePeelIndex, setActivePeelIndex] = useState<number | null>(null);
  const [peelProgress, setPeelProgress] = useState<number>(0);
  const [peelDirection, setPeelDirection] = useState<PeelDirection>('up');
  const [peelSpringBack, setPeelSpringBack] = useState<boolean>(false);

  const onSlamImpactRef = useRef(onSlamImpact);
  const revealedInitialRef = useRef<[boolean, boolean]>([false, false]);
  const thirdCardPhaseRef = useRef<ThirdCardPhase>('idle');
  const isSpecialHandRef = useRef<boolean>(false);

  const startedInitialRoundRef = useRef<number>(0);
  const startedThirdRoundRef = useRef<number>(0);
  const autoInitialTimerRef = useRef<number | null>(null);
  const autoThirdTimerRef = useRef<number | null>(null);
  const springTimerRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);

  const dragRef = useRef<{
    active: boolean;
    cardIndex: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startTime: number;
    lastTime: number;
    lockedDir: PeelDirection | null;
    targetProgress: number;
    currentProgress: number;
    milestones: { m25: boolean; m50: boolean; m75: boolean };
  }>({
    active: false,
    cardIndex: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    lastTime: 0,
    lockedDir: null,
    targetProgress: 0,
    currentProgress: 0,
    milestones: { m25: false, m50: false, m75: false },
  });

  const isSpecialHand =
    hand.length >= 2 &&
    (() => {
      const ev = evaluateHand(hand);
      return ev.isNatural89 || ev.isTwoFaceCards || ev.multiplier > 1;
    })();

  useEffect(() => {
    onSlamImpactRef.current = onSlamImpact;
  }, [onSlamImpact]);

  useEffect(() => {
    isSpecialHandRef.current = isSpecialHand;
  }, [isSpecialHand]);

  useEffect(() => {
    revealedInitialRef.current = revealedInitial;
  }, [revealedInitial]);

  useEffect(() => {
    thirdCardPhaseRef.current = thirdCardPhase;
  }, [thirdCardPhase]);

  const stopPeelRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const clearSpringTimer = useCallback(() => {
    if (springTimerRef.current !== null) {
      window.clearTimeout(springTimerRef.current);
      springTimerRef.current = null;
    }
  }, []);

  const clearAutoInitialTimer = useCallback(() => {
    if (autoInitialTimerRef.current !== null) {
      window.clearTimeout(autoInitialTimerRef.current);
      autoInitialTimerRef.current = null;
    }
  }, []);

  const clearAutoThirdTimer = useCallback(() => {
    if (autoThirdTimerRef.current !== null) {
      window.clearTimeout(autoThirdTimerRef.current);
      autoThirdTimerRef.current = null;
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    stopPeelRaf();
    clearSpringTimer();
    clearAutoInitialTimer();
    clearAutoThirdTimer();
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, [stopPeelRaf, clearSpringTimer, clearAutoInitialTimer, clearAutoThirdTimer]);

  useEffect(() => () => clearAllTimers(), [clearAllTimers]);

  const resetPeelVisuals = useCallback(() => {
    stopPeelRaf();
    clearSpringTimer();
    dragRef.current.active = false;
    dragRef.current.cardIndex = -1;
    dragRef.current.targetProgress = 0;
    dragRef.current.currentProgress = 0;
    setActivePeelIndex(null);
    setPeelProgress(0);
    setPeelSpringBack(false);
  }, [stopPeelRaf, clearSpringTimer]);

  const revealSingleInitialCard = useCallback(
    (cardIndex: 0 | 1, fastFlick = false, fromPeel = false) => {
      if (revealedInitialRef.current[cardIndex]) return;

      if (dragRef.current.cardIndex === cardIndex) {
        resetPeelVisuals();
      }

      if (fromPeel) {
        soundEngine.playCardSnap();
        safeVibrate([18, 25, 34]);
      }

      const style: 'normal' | 'dramatic' =
        fastFlick || isSpecialHandRef.current ? 'dramatic' : 'normal';

      const nextRevealed: [boolean, boolean] = [
        revealedInitialRef.current[0],
        revealedInitialRef.current[1],
      ];
      nextRevealed[cardIndex] = true;
      revealedInitialRef.current = nextRevealed;
      setRevealedInitial(nextRevealed);

      if (nextRevealed[0] && nextRevealed[1]) {
        clearAutoInitialTimer();
      }

      setInitialSlamStyles((prev) => {
        if (prev[cardIndex] !== 'none') return prev;
        const next: ['none' | 'normal' | 'dramatic', 'none' | 'normal' | 'dramatic'] = [
          prev[0],
          prev[1],
        ];
        next[cardIndex] = style;
        return next;
      });

      const landT = window.setTimeout(() => {
        soundEngine.playCardSlam(style === 'dramatic');
        onSlamImpactRef.current?.(style);
      }, 175);
      timersRef.current.push(landT);
    },
    [clearAutoInitialTimer, resetPeelVisuals],
  );

  const triggerThirdCardThrow = useCallback(
    (fastFlick = false, fromPeel = false) => {
      const curr = thirdCardPhaseRef.current;
      if (curr !== 'pending' && curr !== 'idle') return;

      clearAutoThirdTimer();
      resetPeelVisuals();

      const style: 'normal' | 'dramatic' =
        fastFlick || isSpecialHandRef.current ? 'dramatic' : 'normal';
      setThirdSlamStyle(style);

      if (fromPeel) {
        // Player already built slow tension via heavy peel -> snap right into slam!
        soundEngine.playCardSnap();
        safeVibrate([20, 25, 40]);
        thirdCardPhaseRef.current = 'slamming';
        setThirdCardPhase('slamming');

        const landT = window.setTimeout(() => {
          soundEngine.playCardSlam(style === 'dramatic');
          onSlamImpactRef.current?.(style);
        }, 175);

        const doneT = window.setTimeout(() => {
          thirdCardPhaseRef.current = 'landed';
          setThirdCardPhase('landed');
        }, 420);

        timersRef.current.push(landT, doneT);
        return;
      }

      // Tap or 5s auto-reveal: dramatic hover face-down -> slam down
      thirdCardPhaseRef.current = 'hovering';
      setThirdCardPhase('hovering');

      const slamStartT = window.setTimeout(() => {
        thirdCardPhaseRef.current = 'slamming';
        setThirdCardPhase('slamming');
      }, 420);

      const landT = window.setTimeout(() => {
        soundEngine.playCardSlam(style === 'dramatic');
        onSlamImpactRef.current?.(style);
      }, 420 + 180);

      const doneT = window.setTimeout(() => {
        thirdCardPhaseRef.current = 'landed';
        setThirdCardPhase('landed');
      }, 880);

      timersRef.current.push(slamStartT, landT, doneT);
    },
    [clearAutoThirdTimer, resetPeelVisuals],
  );

  const scheduleAutoInitialReveal = useCallback(() => {
    clearAutoInitialTimer();
    if (revealedInitialRef.current[0] && revealedInitialRef.current[1]) return;

    autoInitialTimerRef.current = window.setTimeout(() => {
      autoInitialTimerRef.current = null;
      if (dragRef.current.active && dragRef.current.cardIndex < 2) {
        // User is actively peeling right now — don't yank the card away
        return;
      }
      const [firstRevealed, secondRevealed] = revealedInitialRef.current;

      if (!firstRevealed && !secondRevealed) {
        revealSingleInitialCard(0, false, false);
        const secondT = window.setTimeout(() => {
          revealSingleInitialCard(1, false, false);
        }, 260);
        timersRef.current.push(secondT);
      } else if (!firstRevealed) {
        revealSingleInitialCard(0, false, false);
      } else if (!secondRevealed) {
        revealSingleInitialCard(1, false, false);
      }
    }, AUTO_REVEAL_MS);
  }, [clearAutoInitialTimer, revealSingleInitialCard]);

  const scheduleAutoThirdReveal = useCallback(() => {
    clearAutoThirdTimer();
    const curr = thirdCardPhaseRef.current;
    if (curr !== 'pending' && curr !== 'idle') return;

    autoThirdTimerRef.current = window.setTimeout(() => {
      autoThirdTimerRef.current = null;
      if (dragRef.current.active && dragRef.current.cardIndex === 2) {
        return;
      }
      triggerThirdCardThrow(false, false);
    }, AUTO_REVEAL_MS);
  }, [clearAutoThirdTimer, triggerThirdCardThrow]);

  // Reset per round when returning to betting/lobby or when hand is emptied
  const isResetPhase = phase === 'betting' || phase === 'lobby' || hand.length === 0;
  useEffect(() => {
    if (!isResetPhase) return;

    startedInitialRoundRef.current = 0;
    startedThirdRoundRef.current = 0;
    revealedInitialRef.current = [false, false];
    thirdCardPhaseRef.current = 'idle';
    dragRef.current.active = false;
    dragRef.current.cardIndex = -1;
    clearAllTimers();

    const t = window.setTimeout(() => {
      setRevealedInitial([false, false]);
      setInitialSlamStyles(['none', 'none']);
      setThirdCardPhase('idle');
      setThirdSlamStyle('none');
      setActivePeelIndex(null);
      setPeelProgress(0);
      setPeelSpringBack(false);
    }, 0);
    return () => window.clearTimeout(t);
  }, [isResetPhase, clearAllTimers]);

  // Initial 2 cards: start 5-second safety auto-reveal timer once dealing completes
  const initialCardsReady =
    hand.length >= 2 &&
    phase !== 'betting' &&
    phase !== 'dealing' &&
    phase !== 'lobby';

  useEffect(() => {
    if (!initialCardsReady) return;
    if (startedInitialRoundRef.current === roundNumber) return;

    startedInitialRoundRef.current = roundNumber;
    scheduleAutoInitialReveal();
  }, [initialCardsReady, roundNumber, scheduleAutoInitialReveal]);

  // 3rd card draw: hold face-down for peel/tap or auto-reveal after 5 seconds
  const thirdCardReady =
    hand.length === 3 &&
    phase !== 'betting' &&
    phase !== 'dealing' &&
    phase !== 'lobby';

  useEffect(() => {
    if (!thirdCardReady) return;
    if (startedThirdRoundRef.current === roundNumber) return;

    startedThirdRoundRef.current = roundNumber;
    clearAutoInitialTimer();

    revealedInitialRef.current = [true, true];
    thirdCardPhaseRef.current = 'pending';

    const showT = window.setTimeout(() => {
      setRevealedInitial([true, true]);
      setThirdCardPhase((curr) => (curr === 'idle' ? 'pending' : curr));
    }, 0);
    timersRef.current.push(showT);

    scheduleAutoThirdReveal();
  }, [thirdCardReady, roundNumber, clearAutoInitialTimer, scheduleAutoThirdReveal]);

  // Smooth friction-lag rAF loop while actively peeling
  const startPeelPhysicsLoop = useCallback(
    (cardIndex: number) => {
      stopPeelRaf();
      const lerpFactor =
        cardIndex === 2 ? THIRD_RESISTANCE_LERP : INITIAL_RESISTANCE_LERP;

      const step = () => {
        if (!dragRef.current.active || dragRef.current.cardIndex !== cardIndex) {
          rafIdRef.current = null;
          return;
        }
        const d = dragRef.current;
        const diff = d.targetProgress - d.currentProgress;
        d.currentProgress =
          Math.abs(diff) < 0.0025
            ? d.targetProgress
            : d.currentProgress + diff * lerpFactor;

        setPeelProgress(d.currentProgress);

        // Haptic feedback at 25% / 50% / 75% reveal milestones
        if (!d.milestones.m25 && d.currentProgress >= 0.25) {
          d.milestones.m25 = true;
          safeVibrate(10);
        }
        if (!d.milestones.m50 && d.currentProgress >= 0.5) {
          d.milestones.m50 = true;
          safeVibrate(10);
        }
        if (!d.milestones.m75 && d.currentProgress >= 0.75) {
          d.milestones.m75 = true;
          safeVibrate(10);
        }

        // Auto-snap fully open if dragged all the way to 98%+
        if (d.currentProgress >= 0.98) {
          d.active = false;
          rafIdRef.current = null;
          if (cardIndex === 0 || cardIndex === 1) {
            revealSingleInitialCard(cardIndex, false, true);
          } else if (cardIndex === 2) {
            triggerThirdCardThrow(false, true);
          }
          return;
        }

        rafIdRef.current = window.requestAnimationFrame(step);
      };

      rafIdRef.current = window.requestAnimationFrame(step);
    },
    [stopPeelRaf, revealSingleInitialCard, triggerThirdCardThrow],
  );

  const finishPeelGesture = useCallback(
    (cardIndex: number, clientX: number, clientY: number, cancelled: boolean) => {
      const d = dragRef.current;
      if (!d.active || d.cardIndex !== cardIndex) return;
      d.active = false;
      stopPeelRaf();

      const dx = clientX - d.startX;
      const dy = clientY - d.startY;
      const totalDist = Math.hypot(dx, dy);
      const dt = Math.max(16, performance.now() - d.startTime);

      const dir = d.lockedDir ?? 'up';
      const axisDist = dir === 'left' ? Math.max(0, -dx) : Math.max(0, -dy);
      const velocity = axisDist / dt;
      const effectiveProgress = Math.max(d.currentProgress, d.targetProgress);

      // 1. Simple tap fallback -> instant normal slam
      const isSimpleTap = !cancelled && totalDist < 12 && effectiveProgress < 0.12;
      if (isSimpleTap) {
        resetPeelVisuals();
        if (cardIndex === 0 || cardIndex === 1) {
          revealSingleInitialCard(cardIndex, false, false);
        } else if (cardIndex === 2) {
          triggerThirdCardThrow(false, false);
        }
        return;
      }

      // 2. Released at/after 60% OR fast flick -> snap fully open with slam
      const isFastFlick = !cancelled && velocity >= 0.85 && axisDist >= 32;
      if (!cancelled && (effectiveProgress >= PEEL_THRESHOLD || isFastFlick)) {
        if (cardIndex === 0 || cardIndex === 1) {
          revealSingleInitialCard(cardIndex, isFastFlick, true);
        } else if (cardIndex === 2) {
          triggerThirdCardThrow(isFastFlick, true);
        }
        return;
      }

      // 3. Released before 60% -> spring back face-down with soft bounce
      if (effectiveProgress > 0.04) {
        soundEngine.playPeelSpringBack();
      }
      setPeelSpringBack(true);
      setPeelProgress(0);
      d.targetProgress = 0;
      d.currentProgress = 0;

      clearSpringTimer();
      springTimerRef.current = window.setTimeout(() => {
        springTimerRef.current = null;
        setActivePeelIndex(null);
        setPeelSpringBack(false);
        d.cardIndex = -1;
      }, 330);

      // Reschedule 5-second safety timer so the game never gets stuck
      if (cardIndex < 2) {
        scheduleAutoInitialReveal();
      } else {
        scheduleAutoThirdReveal();
      }
    },
    [
      stopPeelRaf,
      resetPeelVisuals,
      clearSpringTimer,
      revealSingleInitialCard,
      triggerThirdCardThrow,
      scheduleAutoInitialReveal,
      scheduleAutoThirdReveal,
    ],
  );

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

        // Pause auto-reveal timer while player is actively touching/peeling
        if (cardIndex < 2) {
          clearAutoInitialTimer();
        } else {
          clearAutoThirdTimer();
        }
        clearSpringTimer();

        const now = performance.now();
        dragRef.current = {
          active: true,
          cardIndex,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          startTime: now,
          lastTime: now,
          lockedDir: null,
          targetProgress: 0,
          currentProgress: 0,
          milestones: { m25: false, m50: false, m75: false },
        };
        setActivePeelIndex(cardIndex);
        setPeelSpringBack(false);
        setPeelProgress(0);
        setPeelDirection('up');

        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        startPeelPhysicsLoop(cardIndex);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d.active || d.cardIndex !== cardIndex) return;

        const dx = e.clientX - d.startX;
        const dy = e.clientY - d.startY;

        // Lock peel direction once player moves past 6px deadzone
        if (d.lockedDir === null && Math.hypot(dx, dy) >= 6) {
          const dir: PeelDirection = -dx > -dy && -dx > 4 ? 'left' : 'up';
          d.lockedDir = dir;
          setPeelDirection(dir);
        }

        const dir = d.lockedDir ?? 'up';
        const axisDist = dir === 'left' ? Math.max(0, -dx) : Math.max(0, -dy);
        const fullDragPx = cardIndex === 2 ? THIRD_CARD_DRAG_PX : INITIAL_CARD_DRAG_PX;
        d.targetProgress = Math.max(0, Math.min(1, axisDist / fullDragPx));

        // Paper-bending friction sound following instantaneous drag speed
        const now = performance.now();
        const stepDt = Math.max(8, now - d.lastTime);
        const stepDist = Math.hypot(e.clientX - d.lastX, e.clientY - d.lastY);
        if (stepDist >= 2.5 && d.targetProgress > 0.02) {
          const speedPxPerMs = stepDist / stepDt;
          const speedNormalized = Math.min(1, speedPxPerMs / 1.4);
          soundEngine.playCardPeelGrain(speedNormalized, d.currentProgress);
        }
        d.lastX = e.clientX;
        d.lastY = e.clientY;
        d.lastTime = now;
      },
      onPointerUp: (e: React.PointerEvent) => {
        finishPeelGesture(cardIndex, e.clientX, e.clientY, false);
      },
      onPointerCancel: () => {
        finishPeelGesture(cardIndex, dragRef.current.lastX, dragRef.current.lastY, true);
      },
    }),
    [
      phase,
      revealedInitial,
      thirdCardPhase,
      clearAutoInitialTimer,
      clearAutoThirdTimer,
      clearSpringTimer,
      startPeelPhysicsLoop,
      finishPeelGesture,
    ],
  );

  const bothInitialRevealed =
    hand.length >= 2 && revealedInitial[0] && revealedInitial[1];

  const isHoldingSettlement =
    (hand.length >= 2 && !bothInitialRevealed) ||
    (hand.length === 3 && thirdCardPhase !== 'landed');

  return {
    revealedInitial,
    initialSlamStyles,
    bothInitialRevealed,
    thirdCardPhase,
    thirdSlamStyle,
    isSpecialHand,
    activePeelIndex,
    peelProgress,
    peelDirection,
    peelSpringBack,
    activeDragIndex: null,
    dragOffsetY: 0,
    isHoldingSettlement,
    getCardPointerHandlers,
  };
}
