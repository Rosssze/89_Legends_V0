import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly rolls a numeric value (e.g., player bankroll) over `durationMs`
 * using requestAnimationFrame and reports whether it just increased or decreased.
 */
export function useAnimatedScore(
  target: number,
  durationMs = 460
): { displayValue: number; flash: 'up' | 'down' | null } {
  const [displayValue, setDisplayValue] = useState(target);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  const prevTargetRef = useRef(target);
  const currentDisplayRef = useRef(target);

  useEffect(() => {
    const prev = prevTargetRef.current;
    if (prev === target) return;

    const direction: 'up' | 'down' = target > prev ? 'up' : 'down';
    prevTargetRef.current = target;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      currentDisplayRef.current = target;
      const snapTimer = window.setTimeout(() => {
        setDisplayValue(target);
      }, 0);
      return () => window.clearTimeout(snapTimer);
    }

    const startVal = currentDisplayRef.current;
    const diff = target - startVal;
    const startTime = performance.now();
    let rafId = 0;

    const flashStart = window.setTimeout(() => setFlash(direction), 0);
    const flashEnd = window.setTimeout(() => setFlash(null), 680);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(startVal + diff * eased);
      currentDisplayRef.current = nextVal;
      setDisplayValue(nextVal);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentDisplayRef.current = target;
        setDisplayValue(target);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(flashStart);
      window.clearTimeout(flashEnd);
    };
  }, [target, durationMs]);

  return { displayValue, flash };
}
