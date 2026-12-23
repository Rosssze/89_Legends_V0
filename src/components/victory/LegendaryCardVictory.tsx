import React from 'react';
import { formatMoney, formatSignedMoney } from '../../game/rules89';
import { PlayingCard } from '../PlayingCard';
import type { VictoryPayload } from './victoryConfig';

interface LegendaryCardVictoryProps {
  payload: VictoryPayload;
  animatedScore: number;
  compact: boolean;
  skipped: boolean;
}

const ENERGY_ORBS = [
  { x: '-110px', y: '-55px', delay: '1.2s', kind: 'blue' },
  { x: '115px', y: '-48px', delay: '1.26s', kind: 'gold' },
  { x: '-84px', y: '62px', delay: '1.32s', kind: 'gold' },
  { x: '92px', y: '58px', delay: '1.38s', kind: 'blue' },
  { x: '0px', y: '-96px', delay: '1.24s', kind: 'blue' },
  { x: '-136px', y: '8px', delay: '1.35s', kind: 'gold' },
  { x: '136px', y: '-4px', delay: '1.28s', kind: 'blue' },
  { x: '0px', y: '92px', delay: '1.42s', kind: 'gold' },
];

const L2_BURST = [
  { x: '-170px', y: '-110px', rot: '-42deg', delay: '0ms', size: 12, tone: 'gold' },
  { x: '-110px', y: '-160px', rot: '25deg', delay: '30ms', size: 10, tone: 'blue' },
  { x: '-35px', y: '-172px', rot: '50deg', delay: '50ms', size: 12, tone: 'gold' },
  { x: '45px', y: '-166px', rot: '-30deg', delay: '20ms', size: 11, tone: 'white' },
  { x: '122px', y: '-142px', rot: '38deg', delay: '45ms', size: 10, tone: 'blue' },
  { x: '175px', y: '-88px', rot: '-52deg', delay: '65ms', size: 12, tone: 'gold' },
  { x: '188px', y: '14px', rot: '60deg', delay: '35ms', size: 10, tone: 'blue' },
  { x: '150px', y: '112px', rot: '-26deg', delay: '55ms', size: 11, tone: 'gold' },
  { x: '78px', y: '158px', rot: '30deg', delay: '15ms', size: 9, tone: 'white' },
  { x: '-10px', y: '168px', rot: '-20deg', delay: '48ms', size: 12, tone: 'gold' },
  { x: '-96px', y: '148px', rot: '44deg', delay: '32ms', size: 10, tone: 'blue' },
  { x: '-164px', y: '96px', rot: '-46deg', delay: '60ms', size: 11, tone: 'gold' },
  { x: '-184px', y: '6px', rot: '28deg', delay: '25ms', size: 10, tone: 'white' },
  { x: '-72px', y: '-82px', rot: '18deg', delay: '72ms', size: 9, tone: 'blue' },
];

/**
 * LEVEL 2: SPECIAL VICTORY — Legendary Card Victory + Golden Explosion (~4.0s)
 * 0.0–0.5s: Visual clones of winning cards rise from table with glowing gold outlines
 * 0.5–1.2s: Cards glide to center, 3D rotate, arrange in dramatic fan formation
 * 1.2–1.8s: Glowing circular gold & electric-blue energy field builds + floating orbs
 * 1.8–2.3s: Dramatic golden explosion + energy shockwave + subtle screen shake
 * 2.3–3.2s: Display "89 LEGENDS" / "VICTORY!" + winner name + animated score
 * 3.2–4.0s: Fade temporary particles, keep victory banner visible
 */
export const LegendaryCardVictory: React.FC<LegendaryCardVictoryProps> = ({
  payload,
  animatedScore,
  compact,
  skipped,
}) => {
  const orbs = compact ? ENERGY_ORBS.slice(0, 5) : ENERGY_ORBS;
  const burst = compact ? L2_BURST.slice(0, 9) : L2_BURST;
  const cards = payload.winningCards;
  const mid = (cards.length - 1) / 2;

  return (
    <div
      className={`vc-level vc-level--2 ${skipped ? 'vc-level--settled' : ''}`}
      data-testid="victory-level-2"
    >
      {/* 1.2–1.8s: Circular Electric-Blue & Gold Energy Field */}
      <div className="vc-energy-field" aria-hidden="true" />
      <div className="vc-rays vc-rays--l2" aria-hidden="true" />

      {!skipped && (
        <>
          <div className="vc-orb-layer" aria-hidden="true">
            {orbs.map((orb, i) => (
              <span
                key={i}
                className={`vc-energy-orb vc-energy-orb--${orb.kind}`}
                style={
                  {
                    '--ox': orb.x,
                    '--oy': orb.y,
                    animationDelay: orb.delay,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          {/* 1.8–2.3s: Golden Explosion + Shockwave */}
          <div className="vc-flash vc-flash--l2" aria-hidden="true" />
          <div className="vc-shockwave vc-shockwave--l2" aria-hidden="true" />
          <div className="vc-shockwave vc-shockwave--l2-blue" aria-hidden="true" />

          <div className="vc-burst-layer" aria-hidden="true">
            {burst.map((p, i) => (
              <span
                key={i}
                className={`vc-particle vc-particle--${p.tone} ${
                  i % 2 === 0 ? 'vc-particle--star' : ''
                }`}
                style={
                  {
                    '--px': p.x,
                    '--py': p.y,
                    '--prot': p.rot,
                    '--pdelay': `calc(1820ms + ${p.delay})`,
                    width: `${p.size}px`,
                    height: `${p.size}px`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        </>
      )}

      {/* 0.0–1.2s: Visual Card Clones rising & fanning in 3D */}
      <div className="vc-card-fan" aria-label="Winning cards showcase">
        {cards.map((card, idx) => {
          const offset = idx - mid;
          const fanRot = `${(offset * 13).toFixed(1)}deg`;
          const fanX = `${(offset * (compact ? 26 : 38)).toFixed(1)}px`;
          const fanY = `${(Math.abs(offset) * 10).toFixed(1)}px`;
          return (
            <div
              key={card.id}
              className="vc-card-clone"
              style={
                {
                  '--fan-rot': fanRot,
                  '--fan-x': fanX,
                  '--fan-y': fanY,
                  '--card-delay': `${idx * 90}ms`,
                  zIndex: idx + 1,
                } as React.CSSProperties
              }
            >
              <PlayingCard
                card={card}
                animation="none"
                goldenShine={payload.isNatural89}
              />
            </div>
          );
        })}
      </div>

      {/* 2.3–3.2s: "89 LEGENDS" + "VICTORY!" Banner */}
      <div className="vc-banner vc-banner--l2">
        <span className="vc-brand-eyebrow">89 LEGENDS</span>
        <h2 className="vc-headline vc-headline--l2">VICTORY!</h2>
        <p className="vc-winner-name">
          {payload.winnerName} · <span className="vc-hand-inline">{payload.handLabel}</span>
        </p>

        <div className="vc-score-card vc-score-card--l2">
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
