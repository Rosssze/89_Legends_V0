import React from 'react';
import { formatMoney, formatSignedMoney } from '../../game/rules89';
import type { VictoryPayload } from './victoryConfig';

interface GoldenExplosionProps {
  payload: VictoryPayload;
  animatedScore: number;
  compact: boolean;
  skipped: boolean;
}

const BURST_PARTICLES = [
  { x: '-148px', y: '-102px', rot: '-35deg', delay: '0ms', size: 11 },
  { x: '-96px', y: '-148px', rot: '22deg', delay: '35ms', size: 9 },
  { x: '-36px', y: '-162px', rot: '52deg', delay: '65ms', size: 12 },
  { x: '38px', y: '-158px', rot: '-28deg', delay: '25ms', size: 10 },
  { x: '104px', y: '-136px', rot: '40deg', delay: '55ms', size: 11 },
  { x: '154px', y: '-88px', rot: '-48deg', delay: '80ms', size: 9 },
  { x: '172px', y: '8px', rot: '64deg', delay: '45ms', size: 10 },
  { x: '142px', y: '98px', rot: '-30deg', delay: '70ms', size: 11 },
  { x: '76px', y: '144px', rot: '26deg', delay: '20ms', size: 9 },
  { x: '-4px', y: '156px', rot: '-18deg', delay: '60ms', size: 12 },
  { x: '-84px', y: '138px', rot: '42deg', delay: '40ms', size: 10 },
  { x: '-146px', y: '92px', rot: '-52deg', delay: '75ms', size: 9 },
  { x: '-168px', y: '4px', rot: '34deg', delay: '30ms', size: 11 },
  { x: '-62px', y: '-84px', rot: '15deg', delay: '90ms', size: 8 },
  { x: '64px', y: '-80px', rot: '-20deg', delay: '95ms', size: 8 },
  { x: '86px', y: '66px', rot: '28deg', delay: '105ms', size: 8 },
];

const FALLING_SPARKLES = [
  { left: '14%', delay: '1.18s', dur: '1.45s', size: 7 },
  { left: '26%', delay: '1.28s', dur: '1.35s', size: 9 },
  { left: '39%', delay: '1.22s', dur: '1.52s', size: 6 },
  { left: '51%', delay: '1.34s', dur: '1.4s', size: 8 },
  { left: '64%', delay: '1.2s', dur: '1.48s', size: 9 },
  { left: '76%', delay: '1.3s', dur: '1.38s', size: 7 },
  { left: '86%', delay: '1.25s', dur: '1.5s', size: 8 },
  { left: '32%', delay: '1.42s', dur: '1.32s', size: 6 },
  { left: '68%', delay: '1.46s', dur: '1.36s', size: 7 },
  { left: '50%', delay: '1.5s', dur: '1.3s', size: 8 },
];

/**
 * LEVEL 1: NORMAL VICTORY — Golden Explosion (~3.0s)
 * 0.0–0.4s: 35% dim, golden flash, circular golden shockwave
 * 0.4–1.2s: Outward golden particle burst + glowing "VICTORY!" (50% -> 115% -> 100%)
 * 1.2–2.2s: Rotating golden light rays + falling sparkles + winning score reveal
 * 2.2–3.0s: Fade temporary effects, keep victory banner visible
 */
export const GoldenExplosion: React.FC<GoldenExplosionProps> = ({
  payload,
  animatedScore,
  compact,
  skipped,
}) => {
  const particles = compact ? BURST_PARTICLES.slice(0, 10) : BURST_PARTICLES;
  const sparkles = compact ? FALLING_SPARKLES.slice(0, 6) : FALLING_SPARKLES;

  return (
    <div
      className={`vc-level vc-level--1 ${skipped ? 'vc-level--settled' : ''}`}
      data-testid="victory-level-1"
    >
      {/* 0.0–0.4s: Bright golden flash & expanding shockwave */}
      {!skipped && (
        <>
          <div className="vc-flash vc-flash--gold" aria-hidden="true" />
          <div className="vc-shockwave vc-shockwave--gold" aria-hidden="true" />
        </>
      )}

      {/* 1.2–2.2s: Rotating metallic-gold light rays */}
      <div className="vc-rays vc-rays--l1" aria-hidden="true" />

      {/* 0.4–1.2s: Golden outward particle explosion */}
      {!skipped && (
        <div className="vc-burst-layer" aria-hidden="true">
          {particles.map((p, i) => (
            <span
              key={i}
              className={`vc-particle vc-particle--gold ${
                i % 3 === 0 ? 'vc-particle--star' : ''
              }`}
              style={
                {
                  '--px': p.x,
                  '--py': p.y,
                  '--prot': p.rot,
                  '--pdelay': `calc(380ms + ${p.delay})`,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* 1.2–2.2s: Gently falling golden sparkles */}
      {!skipped && (
        <div className="vc-fall-layer" aria-hidden="true">
          {sparkles.map((s, i) => (
            <span
              key={i}
              className="vc-falling-sparkle"
              style={
                {
                  left: s.left,
                  width: `${s.size}px`,
                  height: `${s.size}px`,
                  animationDelay: s.delay,
                  animationDuration: s.dur,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Persistent Victory Banner */}
      <div className="vc-banner vc-banner--l1">
        <span className="vc-banner__tag">
          {payload.isViewerWinner
            ? payload.handLabel
            : `Round Winner · ${payload.handLabel}`}
        </span>
        <h2 className="vc-headline vc-headline--l1">VICTORY!</h2>
        <p className="vc-winner-name">{payload.winnerName}</p>

        <div className="vc-score-card vc-score-card--l1">
          <span className="vc-score-delta">
            {formatSignedMoney(payload.delta)}
          </span>
          <span className="vc-score-total">
            Cash {formatMoney(animatedScore)}
          </span>
        </div>
      </div>
    </div>
  );
};
