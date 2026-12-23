import React from 'react';
import type { Player, ReactionKind } from '../types/game';
import {
  evaluateHand,
  formatMoney,
  formatSignedMoney,
} from '../game/rules89';
import { useAnimatedScore } from '../hooks/useAnimatedNumber';
import { PlayingCard } from './PlayingCard';
import './OpponentSeat.css';

interface OpponentSeatProps {
  player: Player;
  isActive: boolean;
  compact: boolean;
  onOpenThrowMenu?: (targetId: string) => void;
  impactReaction?: ReactionKind | null;
}

export const OpponentSeat: React.FC<OpponentSeatProps> = ({
  player,
  isActive,
  compact,
  onOpenThrowMenu,
  impactReaction = null,
}) => {
  const showEval = player.revealed && player.hand.length >= 2;
  const handEval = showEval ? evaluateHand(player.hand) : null;
  const { displayValue: animatedScore, flash } = useAnimatedScore(player.score);
  const initial = player.name.trim().charAt(0).toUpperCase() || 'P';

  const deltaText =
    player.lastRoundDelta === null
      ? null
      : formatSignedMoney(player.lastRoundDelta);

  return (
    <div
      className={[
        'opp-seat',
        compact ? 'opp-seat--compact' : '',
        isActive ? 'opp-seat--active' : '',
        player.role === 'banker' ? 'opp-seat--banker' : '',
        player.lastOutcome ? `opp-seat--${player.lastOutcome}` : '',
        impactReaction ? `opp-seat--hit-${impactReaction}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={`opponent-seat-${player.id}`}
    >
      {/* Header Row: Avatar + Throw Button, Name, Role Tag, Money Balance */}
      <div className="opp-seat__header">
        <div className="opp-seat__identity">
          <div className="opp-seat__avatar-wrap">
            <span
              className={`opp-seat__avatar ${
                player.role === 'banker' ? 'opp-seat__avatar--banker' : ''
              }`}
              data-avatar-id={player.id}
              aria-hidden="true"
            >
              {initial}
            </span>
            {onOpenThrowMenu && (
              <button
                type="button"
                className="avatar-throw-btn"
                data-testid={`throw-trigger-${player.id}`}
                aria-label={`Throw item at ${player.name}`}
                title={`Throw Banana, Cake, or Poo at ${player.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenThrowMenu(player.id);
                }}
              >
                <span aria-hidden="true">🎁</span>
              </button>
            )}
          </div>
          <span className="opp-seat__name">{player.name}</span>
          {player.role === 'banker' && (
            <span className="role-chip role-chip--banker" title="Banker / 莊家">
              莊 Banker
            </span>
          )}
        </div>
        <span
          className={`opp-seat__score ${
            flash ? `opp-seat__score--${flash}` : ''
          }`}
          title="Bankroll"
        >
          {formatMoney(animatedScore)}
        </span>
      </div>

      {/* Opponent Cards */}
      <div className="opp-seat__cards">
        {player.hand.length > 0 ? (
          player.hand.map((card, index) => (
            <div
              key={index}
              className="opp-seat__card-slot"
              style={{ zIndex: index + 1 }}
            >
              <PlayingCard
                card={card}
                animation="deal-to-opponent"
                goldenShine={Boolean(handEval?.isNatural89)}
              />
            </div>
          ))
        ) : (
          <span className="opp-seat__bet-waiting">
            {player.role === 'banker' ? 'Banker' : `Bet ${formatMoney(player.bet)}`}
          </span>
        )}
      </div>

      {/* Live Hand Label, Bet Chip, or Showdown Outcome */}
      <div className="opp-seat__footer">
        {player.role === 'player' && player.bet > 0 && (
          <span className="bet-pill" title="Current wager">
            {formatMoney(player.bet)}
          </span>
        )}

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
          <span className="opp-seat__status">
            {isActive
              ? 'Deciding…'
              : player.hand.length === 0
                ? 'Ready'
                : player.hand.length === 3
                  ? '3 cards'
                  : player.turnDone
                    ? 'Ready'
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
  );
};
