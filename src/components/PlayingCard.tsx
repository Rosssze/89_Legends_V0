import React from 'react';
import type { CardData, Rank, Suit } from '../types/game';
import { getCardLabel, isRedSuit } from '../game/deck';
import './PlayingCard.css';

interface PlayingCardProps {
  card: CardData;
  /** Whether the user can click/select this card */
  interactive?: boolean;
  /** Whether the card is currently selected/highlighted */
  selected?: boolean;
  /** Optional click handler */
  onClick?: (card: CardData) => void;
  /** Visual entry animation style */
  animation?: 'none' | 'deal-to-player' | 'deal-to-opponent' | 'play-center';
  /** Extra CSS transform/zIndex for hand fanning */
  style?: React.CSSProperties;
  /** Optional extra class name */
  className?: string;
  /** Triggers a golden shine sweep across the card (used for Natural 8/9) */
  goldenShine?: boolean;
  /** Card slam ("甩牌") reveal animation */
  slam?: 'none' | 'normal' | 'dramatic';
  /** Optional stagger delay in ms for slam animation */
  slamDelayMs?: number;
  /** Raised & pulsing face-down state indicating the card can be swiped/tapped to throw */
  throwable?: boolean;
  /** Heartbeat pulse while hovering face-down (Banker reveal) */
  heartbeat?: boolean;
  /** Rising & hovering face-down for ~400ms before slamming down (3rd card throw) */
  throwHover?: boolean;
  /** Live upward drag offset in px during swipe-to-throw */
  dragOffsetY?: number;
  /** Slow card peel ("捽牌") reveal progress from 0 to 1 */
  peelProgress?: number;
  /** Locked peel direction ('up' = bottom-to-top, 'left' = right-to-left) */
  peelDirection?: 'up' | 'left';
  /** True briefly while card springs back face-down after <60% release */
  peelSpringBack?: boolean;
  /** True for special hands (Natural 8/9, pair, same-suit) to leak golden glow under the peel */
  peelGoldGlow?: boolean;
  /** Show on-card "Drag to peel / 慢慢捽開" hint overlay with animated arrow */
  showPeelHint?: boolean;
}

interface PipPosition {
  x: number;
  y: number;
  inverted?: boolean;
}

/**
 * Traditional playing card pip layouts for ranks 2–10.
 * Bottom-half pips are inverted 180°, matching real casino decks.
 */
const PIP_LAYOUTS: Record<Exclude<Rank, 'A' | 'J' | 'Q' | 'K'>, PipPosition[]> = {
  '2': [
    { x: 50, y: 18 },
    { x: 50, y: 82, inverted: true },
  ],
  '3': [
    { x: 50, y: 16 },
    { x: 50, y: 50 },
    { x: 50, y: 84, inverted: true },
  ],
  '4': [
    { x: 27, y: 18 },
    { x: 73, y: 18 },
    { x: 27, y: 82, inverted: true },
    { x: 73, y: 82, inverted: true },
  ],
  '5': [
    { x: 27, y: 18 },
    { x: 73, y: 18 },
    { x: 50, y: 50 },
    { x: 27, y: 82, inverted: true },
    { x: 73, y: 82, inverted: true },
  ],
  '6': [
    { x: 27, y: 18 },
    { x: 73, y: 18 },
    { x: 27, y: 50 },
    { x: 73, y: 50 },
    { x: 27, y: 82, inverted: true },
    { x: 73, y: 82, inverted: true },
  ],
  '7': [
    { x: 27, y: 17 },
    { x: 73, y: 17 },
    { x: 50, y: 34 },
    { x: 27, y: 50 },
    { x: 73, y: 50 },
    { x: 27, y: 83, inverted: true },
    { x: 73, y: 83, inverted: true },
  ],
  '8': [
    { x: 27, y: 17 },
    { x: 73, y: 17 },
    { x: 50, y: 34 },
    { x: 27, y: 50 },
    { x: 73, y: 50 },
    { x: 50, y: 66, inverted: true },
    { x: 27, y: 83, inverted: true },
    { x: 73, y: 83, inverted: true },
  ],
  '9': [
    { x: 27, y: 15 },
    { x: 73, y: 15 },
    { x: 27, y: 38 },
    { x: 73, y: 38 },
    { x: 50, y: 50 },
    { x: 27, y: 62, inverted: true },
    { x: 73, y: 62, inverted: true },
    { x: 27, y: 85, inverted: true },
    { x: 73, y: 85, inverted: true },
  ],
  '10': [
    { x: 27, y: 15 },
    { x: 73, y: 15 },
    { x: 50, y: 27 },
    { x: 27, y: 38 },
    { x: 73, y: 38 },
    { x: 27, y: 62, inverted: true },
    { x: 73, y: 62, inverted: true },
    { x: 50, y: 73, inverted: true },
    { x: 27, y: 85, inverted: true },
    { x: 73, y: 85, inverted: true },
  ],
};

const SUIT_PATHS: Record<Suit, string> = {
  spades:
    'M12 2C9 6.6 3.5 10.1 3.5 14.3c0 2.7 2.1 4.6 4.6 4.6 1.5 0 2.7-.7 3.4-1.7-.1 1.7-.7 3.2-2.2 4.3h5.4c-1.5-1.1-2.1-2.6-2.2-4.3.7 1 1.9 1.7 3.4 1.7 2.5 0 4.6-1.9 4.6-4.6C20.5 10.1 15 6.6 12 2z',
  hearts:
    'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.96 0 3.68 1.02 4.5 2.52C12.82 4.02 14.54 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  diamonds: 'M12 2L20.5 12 12 22 3.5 12z',
  clubs:
    'M12 2.5a4.2 4.2 0 0 0-3.2 6.9 4.3 4.3 0 1 0-1.4 8.3 4.2 4.2 0 0 0 3.7-2.2c-.1 2.2-.8 3.9-2.2 5h6.2c-1.4-1.1-2.1-2.8-2.2-5a4.2 4.2 0 0 0 3.7 2.2 4.3 4.3 0 1 0-1.4-8.3A4.2 4.2 0 0 0 12 2.5z',
};

/**
 * Crisp SVG suit shapes so cards look uniform and sharp on every desktop & mobile browser.
 */
export const SuitIcon: React.FC<{ suit: Suit; className?: string }> = ({
  suit,
  className = '',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path fill="currentColor" d={SUIT_PATHS[suit]} />
  </svg>
);

/**
 * Single upright half (y: 0..72) of a traditional double-ended French-deck court card
 * (inspired by classic Bicycle / casino playing cards), rendered upright and mirrored 180°.
 */
const CourtPortraitHalf: React.FC<{ rank: 'J' | 'Q' | 'K'; suit: Suit }> = ({
  rank,
  suit,
}) => {
  const red = isRedSuit(suit);
  const robePrimary = red ? '#b91e26' : '#1b4182';
  const robeSecondary = red ? '#1b4182' : '#b91e26';
  const gold = '#d6a536';
  const goldLight = '#f2d37b';
  const skin = '#f6dbc0';
  const ink = '#191b22';
  const suitColor = red ? '#b91e26' : '#181a1f';

  return (
    <g>
      {/* Inner Top-Right Suit Emblem (mirrors to bottom-left) */}
      <g transform="translate(74, 8) scale(0.78)" fill={suitColor}>
        <path d={SUIT_PATHS[suit]} />
      </g>

      {rank === 'K' && (
        <>
          {/* Royal Robe & Tunic */}
          <path
            d="M22 72 L24 49 Q34 42 50 42 Q66 42 76 49 L78 72 Z"
            fill={robePrimary}
            stroke={ink}
            strokeWidth="1.6"
          />
          {/* Inner Royal Panel & Gold Trim */}
          <path
            d="M37 44 L63 44 L66 72 L34 72 Z"
            fill={robeSecondary}
            stroke={gold}
            strokeWidth="1.5"
          />
          <path d="M50 44 L50 72" stroke={goldLight} strokeWidth="2.4" />
          <path
            d="M30 53 L36 59 L30 65 L24 59 Z M70 53 L76 59 L70 65 L64 59 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="0.9"
          />
          {/* Ermine Royal Collar */}
          <path
            d="M34 44 Q50 51 66 44 L63 39 Q50 45 37 39 Z"
            fill="#faf6ee"
            stroke={ink}
            strokeWidth="1.2"
          />
          <circle cx="43" cy="44" r="1.1" fill={ink} />
          <circle cx="50" cy="45.5" r="1.1" fill={ink} />
          <circle cx="57" cy="44" r="1.1" fill={ink} />

          {/* King's Hair Curls & Head */}
          <path
            d="M34 25 Q30 33 34 40 L66 40 Q70 33 66 25 Z"
            fill="#cfa043"
            stroke={ink}
            strokeWidth="1.3"
          />
          <ellipse
            cx="50"
            cy="31"
            rx="13.5"
            ry="12.5"
            fill={skin}
            stroke={ink}
            strokeWidth="1.4"
          />
          {/* Royal Beard & Mustache */}
          <path
            d="M38 35 Q43 44 50 44 Q57 44 62 35 Q56 39 50 38 Q44 39 38 35 Z"
            fill="#b8842e"
            stroke={ink}
            strokeWidth="1.1"
          />
          <path
            d="M42 35 Q46 33 50 35 Q54 33 58 35"
            fill="none"
            stroke={ink}
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          {/* Eyes & Brows */}
          <path d="M41.5 27.5 Q44.5 26 47 27.5" fill="none" stroke={ink} strokeWidth="1.1" />
          <path d="M53 27.5 Q55.5 26 58.5 27.5" fill="none" stroke={ink} strokeWidth="1.1" />
          <circle cx="44.5" cy="29.5" r="1.35" fill={ink} />
          <circle cx="55.5" cy="29.5" r="1.35" fill={ink} />
          <path d="M50 29 L49 32.5 L51 32.5" fill="none" stroke={ink} strokeWidth="1" />

          {/* Jeweled Royal Crown */}
          <path
            d="M37 21 Q50 14 63 21 Z"
            fill="#b91e26"
            stroke={ink}
            strokeWidth="1"
          />
          <path
            d="M35 23 L33 12 L42 17 L50 8 L58 17 L67 12 L65 23 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <rect x="35" y="21" width="30" height="3.8" rx="1" fill={goldLight} stroke={ink} strokeWidth="1.1" />
          <circle cx="50" cy="7" r="2" fill={goldLight} stroke={ink} strokeWidth="0.9" />
          <circle cx="43" cy="22.8" r="1.1" fill="#b91e26" />
          <circle cx="50" cy="22.8" r="1.2" fill="#1b4182" />
          <circle cx="57" cy="22.8" r="1.1" fill="#b91e26" />

          {/* Upright Royal Broadsword held on Left */}
          <path
            d="M15 11 L18.5 6 L22 11 L21 48 L16 48 Z"
            fill="#d9e0ea"
            stroke={ink}
            strokeWidth="1.2"
          />
          <line x1="18.5" y1="8" x2="18.5" y2="47" stroke="#8b96a6" strokeWidth="1" />
          <rect x="11" y="47" width="15" height="3.6" rx="1.5" fill={gold} stroke={ink} strokeWidth="1.1" />
          <rect x="16.5" y="50.5" width="4" height="8" fill={robeSecondary} stroke={ink} strokeWidth="1" />
          <circle cx="18.5" cy="60.5" r="2.8" fill={goldLight} stroke={ink} strokeWidth="1" />
        </>
      )}

      {rank === 'Q' && (
        <>
          {/* Royal Gown */}
          <path
            d="M23 72 L27 49 Q37 42 50 42 Q63 42 73 49 L77 72 Z"
            fill={robePrimary}
            stroke={ink}
            strokeWidth="1.6"
          />
          {/* Ornate Gold Bodice & Brocade */}
          <path
            d="M39 45 L61 45 L56 72 L44 72 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="1.2"
          />
          <path
            d="M42 51 L58 51 M43 58 L57 58 M44 65 L56 65"
            stroke={robeSecondary}
            strokeWidth="1.8"
          />
          <path
            d="M27 56 Q34 52 38 60 Q32 66 25 63 Z M73 56 Q66 52 62 60 Q68 66 75 63 Z"
            fill={robeSecondary}
            stroke={goldLight}
            strokeWidth="1.1"
          />
          {/* Scalloped Lace Ruff Collar */}
          <path
            d="M35 43 Q42 50 50 47 Q58 50 65 43 L62 39 Q50 45 38 39 Z"
            fill="#fffdf8"
            stroke={ink}
            strokeWidth="1.1"
          />

          {/* Flowing Hair & Veil */}
          <path
            d="M33 22 Q28 36 33 47 L67 47 Q72 36 67 22 Z"
            fill="#d49c3d"
            stroke={ink}
            strokeWidth="1.3"
          />
          <path
            d="M35 21 Q29 31 32 45 L38 44 Q35 33 38 23 Z M65 21 Q71 31 68 45 L62 44 Q65 33 62 23 Z"
            fill="#faf6ee"
            stroke={ink}
            strokeWidth="1"
          />
          {/* Queen's Face */}
          <ellipse
            cx="50"
            cy="31.5"
            rx="12.5"
            ry="11.5"
            fill={skin}
            stroke={ink}
            strokeWidth="1.3"
          />
          <circle cx="44.5" cy="30" r="1.3" fill={ink} />
          <circle cx="55.5" cy="30" r="1.3" fill={ink} />
          <path d="M41.5 27.5 Q44.5 26 47 27.5" fill="none" stroke={ink} strokeWidth="1" />
          <path d="M53 27.5 Q55.5 26 58.5 27.5" fill="none" stroke={ink} strokeWidth="1" />
          <path d="M47.2 36.2 Q50 38.2 52.8 36.2" fill="none" stroke="#b91e26" strokeWidth="1.5" strokeLinecap="round" />

          {/* Arched Coronet / Tiara */}
          <path
            d="M36 22 L37 13 L44 17 L50 9 L56 17 L63 13 L64 22 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <rect x="36" y="20.5" width="28" height="3.2" rx="1" fill={goldLight} stroke={ink} strokeWidth="1" />
          <circle cx="50" cy="8" r="1.8" fill="#fffdf8" stroke={ink} strokeWidth="0.9" />
          <circle cx="37" cy="12" r="1.4" fill="#fffdf8" stroke={ink} strokeWidth="0.8" />
          <circle cx="63" cy="12" r="1.4" fill="#fffdf8" stroke={ink} strokeWidth="0.8" />

          {/* Classic Tudor Rose held on Left */}
          <path d="M20 38 Q22 50 24 62" fill="none" stroke="#1f6f43" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M21 50 Q15 47 14 52 Q18 54 22 52 Z" fill="#2c8c56" stroke={ink} strokeWidth="0.8" />
          <g transform="translate(19, 32)">
            <circle cx="0" cy="-5" r="4" fill="#c9222b" stroke={ink} strokeWidth="0.9" />
            <circle cx="4.8" cy="-1.5" r="4" fill="#c9222b" stroke={ink} strokeWidth="0.9" />
            <circle cx="3" cy="4" r="4" fill="#c9222b" stroke={ink} strokeWidth="0.9" />
            <circle cx="-3" cy="4" r="4" fill="#c9222b" stroke={ink} strokeWidth="0.9" />
            <circle cx="-4.8" cy="-1.5" r="4" fill="#c9222b" stroke={ink} strokeWidth="0.9" />
            <circle cx="0" cy="0" r="3.4" fill={goldLight} stroke={ink} strokeWidth="0.9" />
          </g>
        </>
      )}

      {rank === 'J' && (
        <>
          {/* Renaissance Doublet & Puffed Sleeves */}
          <path
            d="M22 72 L25 49 Q36 42 50 42 Q64 42 75 49 L78 72 Z"
            fill={robeSecondary}
            stroke={ink}
            strokeWidth="1.6"
          />
          <path
            d="M36 44 L64 44 L68 72 L32 72 Z"
            fill={robePrimary}
            stroke={gold}
            strokeWidth="1.4"
          />
          {/* Diagonal Gold Sash */}
          <path
            d="M35 45 L44 45 L64 72 L55 72 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="1.1"
          />
          {/* Folded Court Collar */}
          <path
            d="M38 43 L50 51 L62 43 L58 39 L50 44 L42 39 Z"
            fill="#faf6ee"
            stroke={ink}
            strokeWidth="1.1"
          />

          {/* Pageboy Curls & Youthful Knave Face */}
          <path
            d="M34 25 Q30 35 35 42 L65 42 Q70 35 66 25 Z"
            fill="#8c5828"
            stroke={ink}
            strokeWidth="1.3"
          />
          <ellipse
            cx="50"
            cy="32"
            rx="12.5"
            ry="11.5"
            fill={skin}
            stroke={ink}
            strokeWidth="1.35"
          />
          <circle cx="44.8" cy="30.5" r="1.3" fill={ink} />
          <circle cx="55.2" cy="30.5" r="1.3" fill={ink} />
          <path d="M42 28 Q45 26.8 47.5 28" fill="none" stroke={ink} strokeWidth="1" />
          <path d="M52.5 28 Q55 26.8 58 28" fill="none" stroke={ink} strokeWidth="1" />
          <path d="M46.5 36.8 Q50 38.6 53.5 36.8" fill="none" stroke={ink} strokeWidth="1.2" strokeLinecap="round" />

          {/* Feathered Court Beret */}
          <path
            d="M58 14 Q70 7 74 16 Q67 16 61 19 Z"
            fill="#fffdf8"
            stroke={ink}
            strokeWidth="1.1"
          />
          <path
            d="M32 23 Q34 11 52 12 Q68 13 67 23 Z"
            fill={robePrimary}
            stroke={ink}
            strokeWidth="1.4"
          />
          <path
            d="M33 21.5 Q50 18 67 21.5 L66 25 Q50 21.5 34 25 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="1.1"
          />

          {/* Ornate Halberd held on Left */}
          <line x1="18" y1="8" x2="18" y2="70" stroke="#7d5126" strokeWidth="2.6" strokeLinecap="round" />
          <path
            d="M18 8 L21.5 18 L18 22 L14.5 18 Z"
            fill="#dce3ec"
            stroke={ink}
            strokeWidth="1.1"
          />
          <path
            d="M18 21 Q9 22 9 32 Q13 35 18 33 Z"
            fill="#dce3ec"
            stroke={ink}
            strokeWidth="1.1"
          />
          <path
            d="M18 24 L25 27 L18 30 Z"
            fill={gold}
            stroke={ink}
            strokeWidth="1"
          />
        </>
      )}
    </g>
  );
};

/**
 * Full traditional double-ended illustrated court card (J, Q, K).
 */
const CourtIllustration: React.FC<{ rank: 'J' | 'Q' | 'K'; suit: Suit }> = ({
  rank,
  suit,
}) => {
  const red = isRedSuit(suit);
  const accentStroke = red ? '#9b1d24' : '#1b3e7a';

  return (
    <svg
      viewBox="0 0 100 144"
      className="card-court-svg"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {/* Classic Cream-Gold Court Frame */}
      <rect
        x="1.5"
        y="1.5"
        width="97"
        height="141"
        rx="3"
        fill="#faf4e6"
        stroke="#c49539"
        strokeWidth="2.2"
      />
      <rect
        x="4.5"
        y="4.5"
        width="91"
        height="135"
        rx="1.5"
        fill="none"
        stroke={accentStroke}
        strokeWidth="0.9"
        strokeOpacity="0.65"
      />

      {/* Top Portrait Half */}
      <CourtPortraitHalf rank={rank} suit={suit} />

      {/* Mirrored Bottom Portrait Half (180° rotation around center) */}
      <g transform="rotate(180 50 72)">
        <CourtPortraitHalf rank={rank} suit={suit} />
      </g>

      {/* Classic Diagonal Royal Divider Belt */}
      <path
        d="M4.5 76.5 L95.5 67.5"
        stroke="#d6a536"
        strokeWidth="3.2"
      />
      <path
        d="M4.5 76.5 L95.5 67.5"
        stroke="#191b22"
        strokeWidth="0.9"
      />
      <circle cx="50" cy="72" r="3.4" fill="#f2d37b" stroke="#191b22" strokeWidth="1" />
    </svg>
  );
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  interactive = false,
  selected = false,
  onClick,
  animation = 'none',
  style,
  className = '',
  goldenShine = false,
  slam = 'none',
  slamDelayMs = 0,
  throwable = false,
  heartbeat = false,
  throwHover = false,
  dragOffsetY = 0,
  peelProgress = 0,
  peelDirection = 'up',
  peelSpringBack = false,
  peelGoldGlow = false,
  showPeelHint = false,
}) => {
  const red = isRedSuit(card.suit);
  const isCourt = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';
  const isAce = card.rank === 'A';
  const isTen = card.rank === '10';

  const clampedPeel = Math.max(0, Math.min(1, peelProgress));
  const isActivelyPeeling = !card.faceUp && (clampedPeel > 0.005 || peelSpringBack);

  const handleClick = () => {
    if (interactive && onClick) {
      onClick(card);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (interactive && onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick(card);
    }
  };

  const rootClasses = [
    'playing-card',
    red ? 'playing-card--red' : 'playing-card--black',
    card.faceUp ? 'playing-card--face-up' : 'playing-card--face-down',
    interactive ? 'playing-card--interactive' : '',
    selected ? 'playing-card--selected' : '',
    goldenShine && card.faceUp ? 'playing-card--natural-shine' : '',
    slam !== 'none' ? `playing-card--slam-${slam}` : '',
    throwHover && !card.faceUp ? 'playing-card--throw-hover' : '',
    isActivelyPeeling ? `playing-card--peeling playing-card--peel-${peelDirection}` : '',
    peelSpringBack && !card.faceUp ? 'playing-card--peel-spring' : '',
    throwable && !card.faceUp && !isActivelyPeeling ? 'playing-card--throwable' : '',
    heartbeat && !card.faceUp ? 'playing-card--heartbeat' : '',
    slam === 'none' && !throwHover && !isActivelyPeeling && animation !== 'none'
      ? `playing-card--anim-${animation}`
      : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const mergedStyle: React.CSSProperties = {
    ...style,
    ...(slam !== 'none' && slamDelayMs > 0
      ? ({ '--slam-delay': `${slamDelayMs}ms` } as React.CSSProperties)
      : {}),
    ...(dragOffsetY !== 0 && !card.faceUp && !isActivelyPeeling
      ? { transform: `translate3d(0, ${dragOffsetY}px, 0) scale(1.06)` }
      : {}),
  };

  const renderFrontArtwork = (includeShine: boolean) => (
    <>
      {includeShine && goldenShine && (
        <span className="playing-card__shine" aria-hidden="true" />
      )}
      {/* Top-Left Jumbo Corner Index */}
      <div className="card-corner card-corner--top">
        <span
          className={`card-corner__rank ${
            isTen ? 'card-corner__rank--wide' : ''
          }`}
        >
          {card.rank}
        </span>
        <SuitIcon suit={card.suit} className="card-corner__suit" />
      </div>

      {/* Center Artwork (Ace, Illustrated Court Card, or Numeric Pips) */}
      <div
        className={`card-center ${isCourt ? 'card-center--court' : ''}`}
      >
        {isAce && (
          <div
            className={`card-ace-center ${
              card.suit === 'spades' ? 'card-ace-center--ornate' : ''
            }`}
          >
            <SuitIcon suit={card.suit} className="card-ace-suit" />
          </div>
        )}

        {isCourt && (
          <CourtIllustration
            rank={card.rank as 'J' | 'Q' | 'K'}
            suit={card.suit}
          />
        )}

        {!isAce && !isCourt && (
          <div className="card-pips-grid">
            {PIP_LAYOUTS[
              card.rank as Exclude<Rank, 'A' | 'J' | 'Q' | 'K'>
            ].map((pip, idx) => (
              <span
                key={idx}
                className={`card-pip ${pip.inverted ? 'card-pip--inverted' : ''}`}
                style={{ left: `${pip.x}%`, top: `${pip.y}%` }}
              >
                <SuitIcon suit={card.suit} className="card-pip__icon" />
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Bottom-Right Inverted Jumbo Corner Index */}
      <div className="card-corner card-corner--bottom" aria-hidden="true">
        <span
          className={`card-corner__rank ${
            isTen ? 'card-corner__rank--wide' : ''
          }`}
        >
          {card.rank}
        </span>
        <SuitIcon suit={card.suit} className="card-corner__suit" />
      </div>
    </>
  );

  const renderCardBackInner = () => (
    <div className="card-back__border">
      <div className="card-back__pattern">
        <div className="card-back__medallion">
          <span>89</span>
        </div>
      </div>
    </div>
  );

  const pct = clampedPeel * 100;
  const invPct = (1 - clampedPeel) * 100;
  const curlThicknessPct =
    clampedPeel <= 0.005
      ? 0
      : Math.min(34, Math.max(8, clampedPeel * 44)) *
        Math.min(1, (1 - clampedPeel) * 2.2 + 0.35);

  return (
    <div
      className={rootClasses}
      style={mergedStyle}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      role={interactive ? 'button' : 'img'}
      tabIndex={interactive ? 0 : -1}
      aria-pressed={interactive ? selected : undefined}
      aria-label={card.faceUp ? getCardLabel(card) : 'Face-down card'}
      data-peel-progress={isActivelyPeeling ? Math.round(pct) : undefined}
      data-peel-direction={isActivelyPeeling ? peelDirection : undefined}
    >
      {slam !== 'none' && card.faceUp && (
        <span
          className={`playing-card__impact-ring ${
            slam === 'dramatic' ? 'playing-card__impact-ring--gold' : ''
          }`}
          aria-hidden="true"
        />
      )}

      {isActivelyPeeling ? (
        <div className="playing-card__peel-stage" data-testid="card-peel-stage">
          {/* Revealed card face underneath, clipped strictly to peeled region */}
          <div
            className="playing-card__peel-under"
            style={{
              clipPath:
                peelDirection === 'up'
                  ? `inset(${invPct.toFixed(2)}% 0 0 0)`
                  : `inset(0 0 0 ${invPct.toFixed(2)}%)`,
            }}
          >
            {clampedPeel > 0.005 && renderFrontArtwork(false)}
          </div>

          {/* Unpeeled stationary card back */}
          <div
            className="playing-card__peel-back"
            aria-hidden="true"
            style={{
              clipPath:
                peelDirection === 'up'
                  ? `inset(0 0 ${pct.toFixed(2)}% 0)`
                  : `inset(0 ${pct.toFixed(2)}% 0 0)`,
            }}
          >
            {renderCardBackInner()}
          </div>

          {/* Special hand (Natural 8/9, Pair, Same-Suit) golden light leak */}
          {peelGoldGlow && clampedPeel > 0.05 && (
            <div
              className={`playing-card__peel-gold-leak playing-card__peel-gold-leak--${peelDirection}`}
              data-testid="card-peel-gold-leak"
              aria-hidden="true"
              style={
                peelDirection === 'up'
                  ? {
                      bottom: `${pct.toFixed(2)}%`,
                      opacity: Math.min(0.95, clampedPeel * 1.45),
                    }
                  : {
                      right: `${pct.toFixed(2)}%`,
                      opacity: Math.min(0.95, clampedPeel * 1.45),
                    }
              }
            />
          )}

          {/* Soft cast shadow beneath the lifted card back */}
          <div
            className={`playing-card__peel-shadow playing-card__peel-shadow--${peelDirection}`}
            aria-hidden="true"
            style={
              peelDirection === 'up'
                ? {
                    bottom: `${pct.toFixed(2)}%`,
                    opacity: Math.min(1, clampedPeel * 2.2),
                  }
                : {
                    right: `${pct.toFixed(2)}%`,
                    opacity: Math.min(1, clampedPeel * 2.2),
                  }
            }
          />

          {/* Curled card-stock bend flap with specular highlight */}
          <div
            className={`playing-card__peel-curl playing-card__peel-curl--${peelDirection}`}
            aria-hidden="true"
            style={
              peelDirection === 'up'
                ? {
                    bottom: `${pct.toFixed(2)}%`,
                    height: `${curlThicknessPct.toFixed(2)}%`,
                    opacity: clampedPeel > 0.005 ? 1 : 0,
                  }
                : {
                    right: `${pct.toFixed(2)}%`,
                    width: `${curlThicknessPct.toFixed(2)}%`,
                    opacity: clampedPeel > 0.005 ? 1 : 0,
                  }
            }
          />
        </div>
      ) : (
        <div className="playing-card__inner">
          {/* Card Front — only populated when faceUp so hidden cards never leak into DOM */}
          <div className="playing-card__face playing-card__front">
            {card.faceUp && renderFrontArtwork(true)}
          </div>

          {/* Card Back (Luxury Casino Filigree & 89 Crest) */}
          <div className="playing-card__face playing-card__back" aria-hidden="true">
            {renderCardBackInner()}
            {showPeelHint && !card.faceUp && (
              <div className="playing-card__peel-hint" data-testid="card-peel-hint">
                <span className="peel-hint__arrow">↑</span>
                <span className="peel-hint__en">Drag to peel</span>
                <span className="peel-hint__zh">慢慢捽開</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
