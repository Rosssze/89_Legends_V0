import React from 'react';
import type { HandEvaluation, Player, ReactionKind } from '../types/game';
import { formatMoney, formatSignedMoney } from '../game/rules89';
import { useAnimatedScore } from '../hooks/useAnimatedNumber';
import './PlayerBadge.css';
import './AvatarAtmosphere.css';

interface PlayerBadgeProps {
  player: Player;
  isActive: boolean;
  handEval: HandEvaluation | null;
  onOpenThrowMenu?: () => void;
  throwCooldownSec?: number;
  impactReaction?: ReactionKind | null;
  winStreak?: number;
  roundNumber?: number;
  showPoints?: boolean;
  showPayouts?: boolean;
  debt?: number;
  borrowPopup?: { id: number; amount: number } | null;
}

export const PlayerBadge: React.FC<PlayerBadgeProps> = ({
  player,
  isActive,
  handEval,
  onOpenThrowMenu,
  throwCooldownSec = 0,
  impactReaction = null,
  winStreak = 0,
  roundNumber = 1,
  showPoints = true,
  showPayouts = true,
  debt = 0,
  borrowPopup = null,
}) => {
  const initial = player.name.trim().charAt(0).toUpperCase() || 'P';
  const displayedScore = showPayouts
    ? player.score
    : player.score - (player.lastRoundDelta ?? 0);
  const { displayValue: animatedScore, flash } = useAnimatedScore(displayedScore);

  const onFire = showPayouts && winStreak >= 2;
  const isWin = showPayouts && player.lastOutcome === 'win';
  const floatEmoji =
    showPayouts && (winStreak >= 2 || (isWin && (player.lastRoundDelta ?? 0) >= 50))
      ? '🔥'
      : showPayouts &&
          (player.lastOutcome === 'loss' || (isWin && (player.lastRoundDelta ?? 0) >= 100))
        ? '💸'
        : null;

  const deltaText =
    !showPayouts || player.lastRoundDelta === null
      ? null
      : formatSignedMoney(player.lastRoundDelta);

  return (
    <div
      className={[
        'player-badge',
        isActive ? 'player-badge--active' : '',
        showPayouts && player.lastOutcome ? `player-badge--${player.lastOutcome}` : '',
        impactReaction ? `player-badge--hit-${impactReaction}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={`player-badge-${player.id}`}
    >
      <div
        className={`player-badge__avatar-wrap ${
          onFire ? 'avatar-wrap--on-fire' : ''
        }`}
      >
        {onFire && <span className="avatar-flame-ring" aria-hidden="true" />}
        <div
          className={`player-badge__avatar ${
            isWin ? 'avatar-react--smug' : ''
          }`}
          data-avatar-id={player.id}
          aria-hidden="true"
        >
          {initial}
        </div>
        {floatEmoji && (
          <span
            key={`${roundNumber}-${floatEmoji}-${player.lastOutcome ?? 'live'}`}
            className="avatar-float-emoji"
            aria-hidden="true"
          >
            {floatEmoji}
          </span>
        )}
        {onOpenThrowMenu && (
          <button
            type="button"
            className={`player-badge__throw-btn ${
              throwCooldownSec > 0 ? 'player-badge__throw-btn--cooling' : ''
            }`}
            data-testid="throw-trigger-self"
            aria-label="Throw a funny item at an opponent"
            title={
              throwCooldownSec > 0
                ? `Throw cooldown: ${throwCooldownSec}s`
                : 'Throw Banana, Cake, or Poo at an opponent'
            }
            onClick={onOpenThrowMenu}
          >
            {throwCooldownSec > 0 ? (
              <span className="player-badge__throw-cd">{throwCooldownSec}s</span>
            ) : (
              <span aria-hidden="true">🎁</span>
            )}
          </button>
        )}
      </div>

      <div className="player-badge__info">
        <div className="player-badge__name-row">
          <span className="player-badge__name">{player.name}</span>
          {onFire && (
            <span className="streak-pill" title={`${winStreak} win streak`}>
              <span className="streak-pill__flame" aria-hidden="true">
                🔥
              </span>
              {winStreak}
            </span>
          )}
          <span
            className={`role-chip ${
              player.role === 'banker' ? 'role-chip--banker' : 'role-chip--player'
            }`}
          >
            {player.role === 'banker' ? '莊 Banker' : 'Player'}
          </span>
          {isActive && (
            <span className="turn-pill" data-testid="your-turn-pill">
              YOUR TURN
            </span>
          )}
          {player.role === 'player' && player.bet > 0 && (
            <span className="bet-pill" data-testid="human-bet-pill">
              Bet {formatMoney(player.bet)}
            </span>
          )}
        </div>

        <div className="player-badge__meta-row">
          {handEval && showPoints ? (
            <span
              className={`hand-pill ${
                handEval.isTwoFaceCards
                  ? 'hand-pill--special'
                  : handEval.isNatural89
                    ? 'hand-pill--natural'
                    : ''
              }`}
            >
              {handEval.label}
            </span>
          ) : (
            <span className="player-badge__cards">
              {player.hand.length === 0
                ? 'Ready to deal'
                : `${player.hand.length} ${player.hand.length === 1 ? 'card' : 'cards'}`}
            </span>
          )}

          {deltaText && (
            <span
              className={`delta-pill delta-pill--${player.lastOutcome ?? 'tie'}`}
            >
              {deltaText}
            </span>
          )}
        </div>
      </div>

      <div
        className={`player-badge__score-box ${
          flash ? `player-badge__score-box--${flash}` : ''
        }`}
        aria-label={`${player.name} cash ${formatMoney(displayedScore)}${
          debt > 0 ? `, debt ${formatMoney(debt)}` : ''
        }`}
      >
        {borrowPopup && (
          <span
            key={borrowPopup.id}
            className="player-badge__borrow-pop"
            data-testid="borrow-cash-popup"
          >
            +{formatMoney(borrowPopup.amount)}
          </span>
        )}
        <div className="player-badge__cash-debt-row">
          <div className="player-badge__metric">
            <span className="player-badge__score-label">Cash</span>
            <span className="player-badge__score-value">
              {formatMoney(animatedScore)}
            </span>
          </div>
          {debt > 0 && (
            <>
              <span className="player-badge__debt-sep" aria-hidden="true">
                ·
              </span>
              <div
                className="player-badge__metric player-badge__metric--debt"
                data-testid="player-debt-display"
              >
                <span className="player-badge__debt-label">Debt</span>
                <span className="player-badge__debt-value">
                  {formatMoney(debt)}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
