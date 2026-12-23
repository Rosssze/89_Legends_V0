import React from 'react';
import { formatMoney, formatSignedMoney } from '../../game/rules89';
import { PlayingCard } from '../PlayingCard';
import { LegendaryCrown } from './LegendaryCrown';
import type { VictoryPayload } from './victoryConfig';

interface EpicJackpotProps {
  payload: VictoryPayload;
  animatedScore: number;
  compact: boolean;
  skipped: boolean;
}

const JACKPOT_COINS_AND_STARS = [
  { x: '-175px', y: '-115px', rot: '-60deg', delay: '0ms', kind: 'coin' },
  { x: '-120px', y: '-165px', rot: '40deg', delay: '35ms', kind: 'star' },
  { x: '-45px', y: '-185px', rot: '-25deg', delay: '65ms', kind: 'coin' },
  { x: '42px', y: '-182px', rot: '50deg', delay: '20ms', kind: 'star' },
  { x: '124px', y: '-158px', rot: '-45deg', delay: '50ms', kind: 'coin' },
  { x: '180px', y: '-104px', rot: '70deg', delay: '80ms', kind: 'star' },
  { x: '196px', y: '8px', rot: '-55deg', delay: '40ms', kind: 'coin' },
  { x: '158px', y: '118px', rot: '35deg', delay: '70ms', kind: 'star' },
  { x: '82px', y: '168px', rot: '-40deg', delay: '25ms', kind: 'coin' },
  { x: '-6px', y: '176px', rot: '30deg', delay: '55ms', kind: 'star' },
  { x: '-96px', y: '160px', rot: '-50deg', delay: '30ms', kind: 'coin' },
  { x: '-168px', y: '108px', rot: '45deg', delay: '75ms', kind: 'star' },
  { x: '-192px', y: '12px', rot: '-35deg', delay: '45ms', kind: 'coin' },
  { x: '-82px', y: '-72px', rot: '22deg', delay: '95ms', kind: 'spark' },
  { x: '84px', y: '-68px', rot: '-28deg', delay: '105ms', kind: 'spark' },
  { x: '0px', y: '-118px', rot: '18deg', delay: '90ms', kind: 'spark' },
];

const FIREWORKS = [
  { left: '18%', top: '24%', delay: '2.8s', tone: 'gold' },
  { left: '82%', top: '22%', delay: '3.15s', tone: 'blue' },
  { left: '24%', top: '72%', delay: '3.48s', tone: 'purple' },
  { left: '78%', top: '68%', delay: '3.78s', tone: 'white' },
];

const FW_SPOKES = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * LEVEL 3: EXCEPTIONAL VICTORY — Epic Jackpot + Legendary Crown (~4.8s)
 * 0.0–0.5s: Brief cinematic screen shake + dim navy/purple backdrop + spotlight on winner
 * 0.5–1.3s: Metallic-gold 3D-rotating Crown descends & settles above winner avatar
 * 1.3–2.0s: Golden energy rays + dramatic shockwave + gold coins, stars, sparkles
 * 2.0–2.8s: Large glowing "LEGENDARY WINNER!" golden text + winner's name
 * 2.8–4.0s: Colorful fireworks + counting final score + championship banner
 * 4.0–5.0s: Fade temporary effects; keep crown & championship banner visible
 */
export const EpicJackpot: React.FC<EpicJackpotProps> = ({
  payload,
  animatedScore,
  compact,
  skipped,
}) => {
  const initial = payload.winnerName.trim().charAt(0).toUpperCase() || 'W';
  const items = compact
    ? JACKPOT_COINS_AND_STARS.slice(0, 10)
    : JACKPOT_COINS_AND_STARS;
  const fireworks = compact ? FIREWORKS.slice(0, 3) : FIREWORKS;

  return (
    <div
      className={`vc-level vc-level--3 ${skipped ? 'vc-level--settled' : ''}`}
      data-testid="victory-level-3"
    >
      {/* 0.0–0.5s: Spotlight focusing on the winner */}
      <div className="vc-spotlight" aria-hidden="true" />

      {/* 1.3–2.0s: Golden energy rays + shockwaves */}
      <div className="vc-rays vc-rays--l3" aria-hidden="true" />

      {!skipped && (
        <>
          <div className="vc-flash vc-flash--l3" aria-hidden="true" />
          <div className="vc-shockwave vc-shockwave--l3" aria-hidden="true" />
          <div className="vc-shockwave vc-shockwave--l3-purple" aria-hidden="true" />

          {/* Coins, stars, sparkles burst */}
          <div className="vc-burst-layer" aria-hidden="true">
            {items.map((item, i) => (
              <span
                key={i}
                className={`vc-jackpot-item vc-jackpot-item--${item.kind}`}
                style={
                  {
                    '--px': item.x,
                    '--py': item.y,
                    '--prot': item.rot,
                    '--pdelay': `calc(1320ms + ${item.delay})`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          {/* 2.8–4.0s: Colorful Fireworks (Gold, Electric Blue, Royal Purple, Bright White) */}
          <div className="vc-fireworks-layer" aria-hidden="true">
            {fireworks.map((fw, fIdx) => (
              <div
                key={fIdx}
                className={`vc-firework vc-firework--${fw.tone}`}
                style={{
                  left: fw.left,
                  top: fw.top,
                  '--fw-delay': fw.delay,
                } as React.CSSProperties}
              >
                {FW_SPOKES.map((angle) => (
                  <span
                    key={angle}
                    className="vc-firework__ray"
                    style={{ '--fw-angle': `${angle}deg` } as React.CSSProperties}
                  />
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Persistent Crown + Winner Avatar + Championship Banner */}
      <div className="vc-champ-stack">
        <div className="vc-avatar-throne">
          <LegendaryCrown settled={skipped} />
          <div className="vc-winner-avatar" aria-hidden="true">
            {initial}
          </div>
        </div>

        <div className="vc-banner vc-banner--l3">
          <span className="vc-brand-eyebrow vc-brand-eyebrow--l3">
            89 LEGENDS · {payload.handLabel}
          </span>
          <h2 className="vc-headline vc-headline--l3">LEGENDARY WINNER!</h2>
          <p className="vc-winner-name vc-winner-name--l3">
            {payload.winnerName}
          </p>

          {/* Compact winning cards strip */}
          {payload.winningCards.length > 0 && (
            <div className="vc-mini-cards" aria-hidden="true">
              {payload.winningCards.map((c) => (
                <div key={c.id} className="vc-mini-cards__item">
                  <PlayingCard card={c} animation="none" />
                </div>
              ))}
            </div>
          )}

          <div className="vc-score-card vc-score-card--l3">
            <span className="vc-score-delta">
              {formatSignedMoney(payload.delta)}
            </span>
            <span className="vc-score-total">
              Cash {formatMoney(animatedScore)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
