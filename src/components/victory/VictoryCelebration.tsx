import React, { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { victorySoundManager } from '../../audio/victorySoundManager';
import {
  VICTORY_TIMINGS,
  isCompactPerformanceMode,
  type VictoryPayload,
} from './victoryConfig';
import { GoldenExplosion } from './GoldenExplosion';
import { LegendaryCardVictory } from './LegendaryCardVictory';
import { EpicJackpot } from './EpicJackpot';
import { WinConfettiCoinsCanvas } from './WinConfettiCoinsCanvas';
import './VictoryCelebration.css';

interface VictoryCelebrationProps {
  payload: VictoryPayload | null;
  onContinue: () => void;
}

/**
 * Reusable Multi-Level Victory Celebration Orchestrator (< 2.5s fast flow).
 * - Renders Level 1, Level 2, or Level 3 strictly from server/round snapshot.
 * - Includes physics-based gold coin burst + 2s canvas confetti + 2x/3x badges.
 * - Supports local Skip, persistent Continue button, prefers-reduced-motion,
 *   and full timer/audio cleanup on unmount.
 */
export const VictoryCelebration: React.FC<VictoryCelebrationProps> = ({
  payload,
  onContinue,
}) => {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const [skipped, setSkipped] = useState<boolean>(prefersReducedMotion);
  const [showContinue, setShowContinue] = useState<boolean>(prefersReducedMotion);
  const [animatedScore, setAnimatedScore] = useState<number>(
    payload ? (prefersReducedMotion ? payload.finalScore : payload.startingScore) : 0
  );
  const [compact] = useState<boolean>(() => isCompactPerformanceMode());

  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!payload) return;

    const timing = VICTORY_TIMINGS[payload.level];
    const clearAll = () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      victorySoundManager.stopCelebrationAudio();
    };

    victorySoundManager.resetSessionCues();

    if (prefersReducedMotion) {
      return () => clearAll();
    }

    // 1. Schedule synchronized victory sounds (all 6 cues across levels)
    const { sounds } = timing;
    if (sounds.cardRisingMs !== undefined) {
      victorySoundManager.scheduleCue(
        `${payload.roundKey}:cardRising`,
        sounds.cardRisingMs,
        () => victorySoundManager.playCardRising()
      );
    }
    if (sounds.energyBuildupMs !== undefined) {
      victorySoundManager.scheduleCue(
        `${payload.roundKey}:energyBuildup`,
        sounds.energyBuildupMs,
        () => victorySoundManager.playEnergyBuildup()
      );
    }
    if (sounds.crownAppearingMs !== undefined) {
      victorySoundManager.scheduleCue(
        `${payload.roundKey}:crownAppearing`,
        sounds.crownAppearingMs,
        () => victorySoundManager.playCrownAppearing()
      );
    }
    if (sounds.goldenExplosionMs !== undefined) {
      victorySoundManager.scheduleCue(
        `${payload.roundKey}:goldenExplosion`,
        sounds.goldenExplosionMs,
        () => victorySoundManager.playGoldenExplosion()
      );
    }
    victorySoundManager.scheduleCue(
      `${payload.roundKey}:victoryText`,
      sounds.victoryTextMs,
      () => victorySoundManager.playVictoryText(payload.level === 3)
    );
    if (sounds.fireworksMs) {
      sounds.fireworksMs.forEach((ms, idx) => {
        victorySoundManager.scheduleCue(
          `${payload.roundKey}:fireworks:${idx}`,
          ms,
          () => victorySoundManager.playFireworks()
        );
      });
    }

    // 2. Schedule animated score count-up (< 2.5s fast flow)
    const scoreStartDelay =
      payload.level === 1 ? 480 : payload.level === 2 ? 960 : 1080;
    const scoreDuration = 620;

    const scoreTimer = window.setTimeout(() => {
      const startTime = performance.now();
      const startVal = payload.startingScore;
      const diff = payload.finalScore - startVal;

      const tick = (now: number) => {
        const p = Math.min(1, (now - startTime) / scoreDuration);
        const eased = 1 - Math.pow(1 - p, 3);
        setAnimatedScore(Math.round(startVal + diff * eased));
        if (p < 1) {
          rafRef.current = window.requestAnimationFrame(tick);
        } else {
          setAnimatedScore(payload.finalScore);
        }
      };

      rafRef.current = window.requestAnimationFrame(tick);
    }, scoreStartDelay);
    timersRef.current.push(scoreTimer);

    // 3. Reveal Continue button on schedule (banner stays visible until clicked)
    const continueTimer = window.setTimeout(() => {
      setShowContinue(true);
    }, timing.continueRevealMs);
    timersRef.current.push(continueTimer);

    return () => clearAll();
  }, [payload, prefersReducedMotion]);

  if (!payload) return null;

  const handleSkip = () => {
    soundEngine.playButtonClick();
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    victorySoundManager.stopCelebrationAudio();
    setAnimatedScore(payload.finalScore);
    setSkipped(true);
    setShowContinue(true);
  };

  const handleContinue = () => {
    soundEngine.playButtonClick();
    victorySoundManager.stopCelebrationAudio();
    onContinue();
  };

  const is2x = payload.multiplier === 2;
  const is3x = payload.multiplier >= 3;

  return (
    <div
      className={[
        'vc-overlay',
        `vc-overlay--l${payload.level}`,
        is2x ? 'vc-overlay--2x' : '',
        is3x ? 'vc-overlay--3x' : '',
        skipped ? 'vc-overlay--skipped' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      role="dialog"
      aria-modal="false"
      aria-label={`Victory celebration for ${payload.winnerName}`}
      data-testid="victory-celebration"
      data-victory-level={payload.level}
    >
      {/* Dimmed Atmospheric Backdrop */}
      <div className="vc-backdrop" aria-hidden="true" />

      {/* 2x Win: Golden Screen-Edge Glow */}
      {is2x && !skipped && (
        <div
          className="vc-edge-glow vc-edge-glow--gold"
          data-testid="victory-edge-glow-2x"
          aria-hidden="true"
        />
      )}

      {/* Physics Gold Coins Burst + 2s Confetti Rain + 3x Fireworks */}
      <WinConfettiCoinsCanvas
        level={payload.level}
        multiplier={payload.multiplier}
        compact={compact}
        skipped={skipped}
      />

      {/* Local Skip Button (never affects multiplayer server progression) */}
      {!showContinue && (
        <button
          id="victory-skip-btn"
          type="button"
          className="vc-skip-btn"
          onClick={handleSkip}
        >
          Skip ›
        </button>
      )}

      {/* Active Celebration Tier */}
      <div className="vc-stage">
        {/* 2x Stamp Badge / 3x Slam Badge with Shockwave Ring */}
        {is2x && (
          <div className="vc-mult-badge vc-mult-badge--2x" data-testid="victory-mult-2x">
            <span>2×</span>
          </div>
        )}
        {is3x && (
          <div className="vc-mult-badge vc-mult-badge--3x" data-testid="victory-mult-3x">
            <span className="vc-mult-ring" aria-hidden="true" />
            <span>3×</span>
          </div>
        )}

        {payload.level === 1 && (
          <GoldenExplosion
            payload={payload}
            animatedScore={animatedScore}
            compact={compact}
            skipped={skipped}
          />
        )}
        {payload.level === 2 && (
          <LegendaryCardVictory
            payload={payload}
            animatedScore={animatedScore}
            compact={compact}
            skipped={skipped}
          />
        )}
        {payload.level === 3 && (
          <EpicJackpot
            payload={payload}
            animatedScore={animatedScore}
            compact={compact}
            skipped={skipped}
          />
        )}

        {/* Continue Button (remains visible with victory banner until player taps) */}
        <div
          className={`vc-continue-row ${
            showContinue ? 'vc-continue-row--visible' : ''
          }`}
        >
          <button
            id="victory-continue-btn"
            type="button"
            className="vc-continue-btn"
            onClick={handleContinue}
            disabled={!showContinue}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
};
