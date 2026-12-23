import React, { useEffect, useState } from 'react';
import type { ReactionEvent, ReactionKind } from '../types/game';
import { soundEngine } from '../audio/soundEngine';
import cakePhoto from '../assets/reactions/cake.webp?inline';
import poopPhoto from '../assets/reactions/poop.webp?inline';
import bananaPhoto from '../assets/reactions/banana.webp?inline';
import './ReactionOverlay.css';

export interface ThrowTargetOption {
  id: string;
  name: string;
  role: 'banker' | 'player';
}

const THROW_ORDER: ReactionKind[] = ['banana', 'cake', 'poop'];

const REACTION_META: Record<
  ReactionKind,
  {
    imageUrl: string;
    label: string;
    attackTitle: string;
    splatText: string;
    durationLabel: string;
    tagline: string;
  }
> = {
  banana: {
    imageUrl: bananaPhoto,
    label: 'Banana',
    attackTitle: 'Banana Tornado',
    splatText: 'SPLAT!',
    durationLabel: '2.5s',
    tagline: 'Tornado spin & peel explosion',
  },
  cake: {
    imageUrl: cakePhoto,
    label: 'Cake',
    attackTitle: 'Cake Bomb',
    splatText: 'CAKE ATTACK!',
    durationLabel: '3.0s',
    tagline: 'Slow-mo cream bomb & sprinkles',
  },
  poop: {
    imageUrl: poopPhoto,
    label: 'Poo',
    attackTitle: 'Poo Apocalypse',
    splatText: 'POO ATTACK!',
    durationLabel: '3.5s',
    tagline: 'Wobble lob & giant splash',
  },
};

// 12 radial explosion + gravity-fall vectors for Ultimate Throw Attack bursts
const BURST_VECTORS: Array<{
  dx: string;
  dy: string;
  fallY: string;
  rot: string;
  delay: string;
}> = [
  { dx: '-78px', dy: '-54px', fallY: '62px', rot: '-45deg', delay: '0ms' },
  { dx: '-34px', dy: '-76px', fallY: '72px', rot: '-18deg', delay: '16ms' },
  { dx: '34px', dy: '-76px', fallY: '70px', rot: '22deg', delay: '8ms' },
  { dx: '78px', dy: '-54px', fallY: '66px', rot: '48deg', delay: '22ms' },
  { dx: '92px', dy: '-4px', fallY: '76px', rot: '82deg', delay: '14ms' },
  { dx: '74px', dy: '48px', fallY: '84px', rot: '126deg', delay: '28ms' },
  { dx: '28px', dy: '68px', fallY: '88px', rot: '165deg', delay: '18ms' },
  { dx: '-28px', dy: '68px', fallY: '86px', rot: '-160deg', delay: '32ms' },
  { dx: '-74px', dy: '48px', fallY: '82px', rot: '-125deg', delay: '12ms' },
  { dx: '-92px', dy: '-4px', fallY: '74px', rot: '-80deg', delay: '24ms' },
  { dx: '0px', dy: '-88px', fallY: '78px', rot: '12deg', delay: '6ms' },
  { dx: '0px', dy: '78px', fallY: '92px', rot: '180deg', delay: '26ms' },
];

function evalQuadBezier(
  t: number,
  p0: number,
  p1: number,
  p2: number
): number {
  const u = 1 - t;
  return Math.round(u * u * p0 + 2 * u * t * p1 + t * t * p2);
}

/* ==========================================================================
   1. Interactive Throw & React Popup Menu (opened from any player's avatar)
   ========================================================================== */

interface ThrowMenuProps {
  targets: ThrowTargetOption[];
  initialTargetId: string | null;
  cooldownSec: number;
  throwEffectsEnabled: boolean;
  onEnableThrowEffects?: () => void;
  onThrow: (kind: ReactionKind, targetId: string) => void;
  onClose: () => void;
}

export const ThrowMenu: React.FC<ThrowMenuProps> = ({
  targets,
  initialTargetId,
  cooldownSec,
  throwEffectsEnabled,
  onEnableThrowEffects,
  onThrow,
  onClose,
}) => {
  const [selectedKind, setSelectedKind] = useState<ReactionKind>('banana');
  const [selectedTargetId, setSelectedTargetId] = useState<string>(() => {
    if (initialTargetId && targets.some((t) => t.id === initialTargetId)) {
      return initialTargetId;
    }
    return targets[0]?.id ?? '';
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeTarget =
    targets.find((t) => t.id === selectedTargetId) ?? targets[0] ?? null;
  const activeMeta = REACTION_META[selectedKind];
  const isCoolingDown = cooldownSec > 0;
  const canLaunch =
    throwEffectsEnabled && !isCoolingDown && activeTarget !== null;

  const handleConfirmThrow = () => {
    if (!canLaunch || !activeTarget) return;
    onThrow(selectedKind, activeTarget.id);
    onClose();
  };

  return (
    <div
      className="throw-menu-backdrop"
      role="presentation"
      onClick={onClose}
      data-testid="throw-menu-backdrop"
    >
      <div
        className="throw-menu"
        role="dialog"
        aria-modal="true"
        aria-label="Throw and React Menu"
        data-testid="throw-menu"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="throw-menu__head">
          <div>
            <h3 className="throw-menu__title">Throw &amp; React 3D</h3>
            <p className="throw-menu__subtitle">
              Pick an item &amp; target — never interrupts the match!
            </p>
          </div>
          <button
            type="button"
            className="throw-menu__close"
            onClick={onClose}
            aria-label="Close throw menu"
          >
            ✕
          </button>
        </div>

        {!throwEffectsEnabled && (
          <div className="throw-menu__disabled-banner">
            <span>Throw effects are currently OFF.</span>
            {onEnableThrowEffects && (
              <button
                type="button"
                className="throw-menu__enable-btn"
                onClick={onEnableThrowEffects}
              >
                Enable
              </button>
            )}
          </div>
        )}

        <div className="throw-menu__section">
          <span className="throw-menu__label">1. Select Item</span>
          <div className="throw-menu__items" role="radiogroup" aria-label="Throwable items">
            {THROW_ORDER.map((kind) => {
              const item = REACTION_META[kind];
              const isSelected = selectedKind === kind;
              return (
                <button
                  key={kind}
                  id={`throw-item-${kind}`}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-testid={`throw-item-${kind}`}
                  className={`throw-item-card throw-item-card--${kind} ${
                    isSelected ? 'throw-item-card--selected' : ''
                  }`}
                  onClick={() => {
                    soundEngine.playButtonClick();
                    setSelectedKind(kind);
                  }}
                >
                  <img
                    src={item.imageUrl}
                    alt={item.label}
                    className={`throw-item-card__img reaction-btn__photo--${kind}`}
                  />
                  <span className="throw-item-card__name">{item.label}</span>
                  <span className="throw-item-card__tag">{item.tagline}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="throw-menu__section">
          <span className="throw-menu__label">2. Choose Opponent</span>
          {targets.length === 0 ? (
            <p className="throw-menu__empty">No opponents at the table yet.</p>
          ) : (
            <div className="throw-menu__targets" role="radiogroup" aria-label="Target opponent">
              {targets.map((target) => {
                const isSelected = activeTarget?.id === target.id;
                return (
                  <button
                    key={target.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    data-testid={`throw-target-${target.id}`}
                    className={`throw-target-pill ${
                      isSelected ? 'throw-target-pill--selected' : ''
                    }`}
                    onClick={() => {
                      soundEngine.playButtonClick();
                      setSelectedTargetId(target.id);
                    }}
                  >
                    <span className="throw-target-pill__dot">
                      {target.name.trim().charAt(0).toUpperCase() || 'P'}
                    </span>
                    <span>{target.name}</span>
                    {target.role === 'banker' && (
                      <span className="throw-target-pill__banker">莊</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="throw-menu__footer">
          <button
            id="confirm-throw-btn"
            type="button"
            data-testid="confirm-throw-btn"
            className="reaction-throw-btn throw-menu__submit"
            disabled={!canLaunch}
            onClick={handleConfirmThrow}
          >
            {isCoolingDown
              ? `Cooldown: Wait ${cooldownSec}s…`
              : !throwEffectsEnabled
                ? 'Throw Effects Disabled'
                : activeTarget
                  ? `Throw ${activeMeta.label} at ${activeTarget.name}!`
                  : 'Select Target'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   2. Quick Banker Instant-Open Reaction Bar (preserves existing feature)
   ========================================================================== */

interface ReactionBarProps {
  bankerName: string;
  cooldownSec?: number;
  disabled?: boolean;
  onThrow: (kind: ReactionKind) => void;
}

export const ReactionBar: React.FC<ReactionBarProps> = ({
  bankerName,
  cooldownSec = 0,
  disabled = false,
  onThrow,
}) => {
  const [selectedKind, setSelectedKind] = useState<ReactionKind | null>(null);

  const handleSelect = (kind: ReactionKind) => {
    soundEngine.playButtonClick();
    setSelectedKind(kind);
  };

  const handleThrowSelected = () => {
    if (!selectedKind || cooldownSec > 0 || disabled) return;
    onThrow(selectedKind);
  };

  const selectedMeta = selectedKind ? REACTION_META[selectedKind] : null;
  const isBlocked = !selectedKind || cooldownSec > 0 || disabled;

  return (
    <div
      className="reaction-bar"
      role="group"
      aria-label={`Select an object to throw at Banker ${bankerName}`}
      data-testid="reaction-bar"
    >
      <span className="reaction-bar__label">Throw 3D:</span>

      <div className="reaction-bar__buttons">
        {THROW_ORDER.map((kind) => {
          const item = REACTION_META[kind];
          const isSelected = selectedKind === kind;
          return (
            <button
              key={kind}
              id={`select-${kind}-btn`}
              type="button"
              className={`reaction-btn reaction-btn--${kind} ${
                isSelected ? 'reaction-btn--selected' : ''
              }`}
              aria-pressed={isSelected}
              onClick={() => handleSelect(kind)}
              title={`Select ${item.label}`}
            >
              <img
                src={item.imageUrl}
                alt={item.label}
                className={`reaction-btn__photo reaction-btn__photo--${kind}`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <button
        id="throw-selected-reaction-btn"
        type="button"
        className="reaction-throw-btn"
        disabled={isBlocked}
        onClick={handleThrowSelected}
        title={
          cooldownSec > 0
            ? `Wait ${cooldownSec}s before throwing again`
            : selectedMeta
              ? `Throw ${selectedMeta.label} at ${bankerName}`
              : 'Select Banana, Cake, or Poo first'
        }
      >
        {cooldownSec > 0
          ? `Wait ${cooldownSec}s`
          : selectedMeta
            ? `Throw ${selectedMeta.label}!`
            : 'Select 1 item'}
      </button>
    </div>
  );
};

/* ==========================================================================
   3. 3D Curved Trajectory & Target-Avatar Impact Overlay
   ========================================================================== */

interface ReactionOverlayProps {
  reactions: ReactionEvent[];
}

/**
 * Renders 3D curved-arc Banana (1.8s), Cake (2.2s slow-mo + cream cover), and
 * Poo (2.0s bouncy wobble + brown splash) projectiles flying directly from the
 * sender's avatar to the target opponent's avatar, with GPU-accelerated CSS 3D
 * transforms and automatic cleanup. Never blocks card interaction.
 */
export const ReactionOverlay: React.FC<ReactionOverlayProps> = ({
  reactions,
}) => {
  if (reactions.length === 0) return null;

  return (
    <div
      className="reaction-stage"
      aria-live="polite"
      data-testid="reaction-stage"
    >
      {reactions.map((ev) => {
        const meta = REACTION_META[ev.kind];
        const c = ev.coords ?? {
          fromX: 320,
          fromY: ev.targetIsBottom ? 110 : 420,
          toX: 320,
          toY: ev.targetIsBottom ? 420 : 110,
          midX: 365,
          midY: 200,
        };

        // Pre-sampled quadratic Bezier waypoints for smooth 60 FPS GPU flight
        const p25x = evalQuadBezier(0.25, c.fromX, c.midX, c.toX);
        const p25y = evalQuadBezier(0.25, c.fromY, c.midY, c.toY);
        const p50x = evalQuadBezier(0.5, c.fromX, c.midX, c.toX);
        const p50y = evalQuadBezier(0.5, c.fromY, c.midY, c.toY);
        const p75x = evalQuadBezier(0.75, c.fromX, c.midX, c.toX);
        const p75y = evalQuadBezier(0.75, c.fromY, c.midY, c.toY);
        const p90x = evalQuadBezier(0.9, c.fromX, c.midX, c.toX);
        const p90y = evalQuadBezier(0.9, c.fromY, c.midY, c.toY);

        const flightVars = {
          '--p0-x': `${c.fromX}px`,
          '--p0-y': `${c.fromY}px`,
          '--p25-x': `${p25x}px`,
          '--p25-y': `${p25y}px`,
          '--p50-x': `${p50x}px`,
          '--p50-y': `${p50y}px`,
          '--p75-x': `${p75x}px`,
          '--p75-y': `${p75y}px`,
          '--p90-x': `${p90x}px`,
          '--p90-y': `${p90y}px`,
          '--to-x': `${c.toX}px`,
          '--to-y': `${c.toY}px`,
        } as React.CSSProperties;

        return (
          <div
            key={ev.id}
            className={`reaction-flight reaction-flight--${ev.kind}`}
            style={flightVars}
            data-testid={`reaction-flight-${ev.kind}`}
          >
            {/* Glowing Motion Trails & Streaks (Phase 1-2) */}
            <div
              className={`reaction-trail reaction-trail--${ev.kind} reaction-trail--1`}
              aria-hidden="true"
            >
              <img
                src={meta.imageUrl}
                alt=""
                className="reaction-projectile__img"
              />
            </div>
            <div
              className={`reaction-trail reaction-trail--${ev.kind} reaction-trail--2`}
              aria-hidden="true"
            >
              <img
                src={meta.imageUrl}
                alt=""
                className="reaction-projectile__img"
              />
            </div>

            {/* Pre-impact Slow-Motion Halo (Banana Tornado & Cake Bomb) */}
            {(ev.kind === 'banana' || ev.kind === 'cake') && (
              <div
                className={`slowmo-halo slowmo-halo--${ev.kind}`}
                aria-hidden="true"
              />
            )}

            {/* Poo Apocalypse: Growing Target Shadow during Phase 2 Approach */}
            {ev.kind === 'poop' && (
              <div className="poop-target-shadow" aria-hidden="true" />
            )}

            {/* 1. 3D Flying Animated Character Projectile */}
            <div
              className={`reaction-projectile reaction-projectile--${ev.kind}`}
            >
              <img
                src={meta.imageUrl}
                alt={meta.label}
                className="reaction-projectile__img"
              />
            </div>

            {/* 2. Target-Avatar Impact Zone (pinned directly at target avatar center!) */}
            <div className={`reaction-impact reaction-impact--${ev.kind}`}>
              {/* Cartoon Impact Flash */}
              <div className={`impact-flash impact-flash--${ev.kind}`} />

              {/* Expanding Impact Shockwave Ring */}
              <div className={`reaction-ring reaction-ring--${ev.kind}`} />

              {/* Item-specific Avatar Splat / Cream Cover / Brown Splash + Smoke */}
              {ev.kind === 'banana' && (
                <div className="banana-yellow-splat" aria-hidden="true" />
              )}
              {ev.kind === 'cake' && (
                <div className="cake-cream-cover" aria-hidden="true">
                  <span className="cake-cream-drip cake-cream-drip--1" />
                  <span className="cake-cream-drip cake-cream-drip--2" />
                  <span className="cake-cream-drip cake-cream-drip--3" />
                </div>
              )}
              {ev.kind === 'poop' && (
                <>
                  <div className="poop-brown-splash" aria-hidden="true" />
                  <div className="poop-smoke-cloud poop-smoke-cloud--1" aria-hidden="true" />
                  <div className="poop-smoke-cloud poop-smoke-cloud--2" aria-hidden="true" />
                </>
              )}

              {/* 12 Radial Explosion / Gravity-Fall Particles (Peels, Cherries, Sprinkles, Poo Blobs) */}
              <div className="reaction-particles" aria-hidden="true">
                {BURST_VECTORS.map((v, pIdx) => (
                  <span
                    key={pIdx}
                    className={`reaction-particle reaction-particle--${ev.kind} reaction-particle--v${pIdx % 4}`}
                    style={
                      {
                        '--dx': v.dx,
                        '--dy': v.dy,
                        '--fall-y': v.fallY,
                        '--rot': v.rot,
                        '--p-delay': v.delay,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>

              {/* Post-Impact Animated Item + Comic Attack Text */}
              <div className={`reaction-splat reaction-splat--${ev.kind}`}>
                <img
                  src={meta.imageUrl}
                  alt={meta.label}
                  className={`reaction-splat__img reaction-splat__img--${ev.kind}`}
                />
                <span className="reaction-splat__word">{meta.splatText}</span>
                <span className="reaction-splat__from">
                  {ev.fromName} → {ev.targetName}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
