import { useEffect, useRef, useState } from 'react';
import type { GamePhase, Player } from '../types/game';

/**
 * Tracks consecutive round wins per player ID for visual streak flames/badges.
 * Purely presentational — does not touch game rules or payout calculation.
 */
export function useWinStreaks(
  roundNumber: number,
  phase: GamePhase | 'lobby',
  players: Player[],
): Record<string, number> {
  const [streaks, setStreaks] = useState<Record<string, number>>({});
  const lastRecordedRoundRef = useRef<number>(0);

  useEffect(() => {
    if (roundNumber === 1 && phase === 'betting') {
      if (lastRecordedRoundRef.current !== 0) {
        lastRecordedRoundRef.current = 0;
        const resetTimer = window.setTimeout(() => {
          setStreaks({});
        }, 0);
        return () => window.clearTimeout(resetTimer);
      }
      return;
    }

    if (phase !== 'showdown') return;
    if (lastRecordedRoundRef.current === roundNumber) return;

    lastRecordedRoundRef.current = roundNumber;
    const snapshot = players.map((p) => ({
      id: p.id,
      outcome: p.lastOutcome,
    }));

    const timer = window.setTimeout(() => {
      setStreaks((prev) => {
        const next: Record<string, number> = { ...prev };
        for (const p of snapshot) {
          if (p.outcome === 'win') {
            next[p.id] = (prev[p.id] ?? 0) + 1;
          } else if (p.outcome === 'loss') {
            next[p.id] = 0;
          }
        }
        return next;
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [roundNumber, phase, players]);

  return streaks;
}
