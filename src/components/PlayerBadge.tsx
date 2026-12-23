import React from 'react';
import type { HandEvaluation, Player, ReactionKind } from '../types/game';
import { formatMoney, formatSignedMoney } from '../game/rules89';
import { useAnimatedScore } from '../hooks/useAnimatedNumber';
import './PlayerBadge.css';

interface PlayerBadgeProps {
  player: Player;
  isActive: boolean;
  handEval: HandEvaluation | null;
  onOpenThrowMenu?: () => void;
  throwCooldownSec?: number;
  impactReaction?: ReactionKind | null;
}

export const PlayerBadge: React.FC<PlayerBadgeProps> = ({
  player,
  isActive,
  handEval,
  onOpenThrowMenu,
  throwCooldownSec = 0,
  impactReaction = null,
}) => {
  const initial = player.name.trim().charAt(0).toUpperCase() || 'P';
  const { displayValue: animatedScore, flash } = useAnimatedScore(player.score);

  const deltaText =
    player.lastRoundDelta === null
      ? null
      : formatSignedMoney(player.lastRoundDelta);

  return (
    <div
      className={[
        'player-badge',
        isActive ? 'player-badge--active' : '',
        player.lastOutcome ? `player-badge--${player.lastOutcome}` : '',
        impactReaction ? `player-badge--hit-${impactReaction}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={`player-badge-${player.id}`}
    >
      <div className="player-badge__avatar-wrap">
        <div
          className="player-badge__avatar"
          data-avatar-id={player.id}
          aria-hidden="true"
        >
          {initial}
        </div>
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
          {handEval ? (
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
        aria-label={`${player.name} cash ${formatMoney(player.score)}`}
      >
        <span className="player-badge__score-label">Cash</span>
        <span className="player-badge__score-value">
          {formatMoney(animatedScore)}
        </span>
      </div>
    </div>
  );
};
