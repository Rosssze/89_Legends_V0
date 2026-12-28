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
import './AvatarAtmosphere.css';

interface OpponentSeatProps {
  player: Player;
  isActive: boolean;
  compact: boolean;
  onOpenThrowMenu?: (targetId: string) => void;
  onOpenChat?: (targetId: string) => void;
  canChat?: boolean;
  unreadChatCount?: number;
  isChatMuted?: boolean;
  impactReaction?: ReactionKind | null;
  winStreak?: number;
  roundNumber?: number;
  otherPlayerHasNatural9?: boolean;
  cardsFaceUpOverride?: boolean;
  showPoints?: boolean;
  showPayouts?: boolean;
  slamRevealed?: boolean;
  bankerInitialHeartbeat?: boolean;
  bankerThirdHeartbeat?: boolean;
  bankerThirdSlammed?: boolean;
  bankerThirdDramatic?: boolean;
}

export const OpponentSeat: React.FC<OpponentSeatProps> = ({
  player,
  isActive,
  compact,
  onOpenThrowMenu,
  onOpenChat,
  canChat = false,
  unreadChatCount = 0,
  isChatMuted = false,
  impactReaction = null,
  winStreak = 0,
  roundNumber = 1,
  otherPlayerHasNatural9 = false,
  cardsFaceUpOverride,
  showPoints = true,
  showPayouts = true,
  slamRevealed = false,
  bankerInitialHeartbeat = false,
  bankerThirdHeartbeat = false,
  bankerThirdSlammed = false,
  bankerThirdDramatic = false,
}) => {
  const effectiveFaceUp = (cardFaceUp: boolean, index: number) => {
    if (index === 2 && player.role === 'banker' && bankerThirdHeartbeat) {
      return false;
    }
    if (
      index === 2 &&
      player.role === 'banker' &&
      cardsFaceUpOverride !== undefined &&
      !bankerThirdSlammed
    ) {
      return false;
    }
    return cardsFaceUpOverride !== undefined ? cardFaceUp && cardsFaceUpOverride : cardFaceUp;
  };
  const showEval =
    showPoints &&
    player.revealed &&
    player.hand.length >= 2 &&
    (cardsFaceUpOverride === undefined || cardsFaceUpOverride);
  const handEval = showEval ? evaluateHand(player.hand) : null;
  const fullEval = player.hand.length >= 2 ? evaluateHand(player.hand) : null;
  const isSpecialHand = Boolean(
    fullEval && (fullEval.isNatural89 || fullEval.isTwoFaceCards || fullEval.multiplier > 1)
  );
  const displayedScore = showPayouts
    ? player.score
    : player.score - (player.lastRoundDelta ?? 0);
  const { displayValue: animatedScore, flash } = useAnimatedScore(displayedScore);
  const initial = player.name.trim().charAt(0).toUpperCase() || 'P';

  const isWin = showPayouts && player.lastOutcome === 'win';
  const isBigLoss =
    showPayouts &&
    player.lastOutcome === 'loss' &&
    (player.lastRoundDelta ?? 0) <= -Math.max(50, player.bet * 2);
  const showSweatDrop = otherPlayerHasNatural9 && !isWin;
  const onFire = showPayouts && winStreak >= 2;

  const avatarReactClass = isBigLoss
    ? 'avatar-react--angry'
    : isWin
      ? 'avatar-react--smug'
      : '';

  const floatEmoji = showSweatDrop
    ? '😱'
    : showPayouts && (winStreak >= 2 || (isWin && (player.lastRoundDelta ?? 0) >= 50))
      ? '🔥'
      : showPayouts &&
          (player.lastOutcome === 'loss' || (isWin && (player.lastRoundDelta ?? 0) >= 100))
        ? '💸'
        : null;

  const deltaText =
    !showPayouts || player.lastRoundDelta === null
      ? null
      : formatSignedMoney(player.lastRoundDelta);

  const showUnread = unreadChatCount > 0 && !isChatMuted;
  const chatTooltip = canChat
    ? `Private chat (私聊) with ${player.name}`
    : player.role === 'banker'
      ? 'Banker cannot use private chat'
      : 'Private chat unavailable while you are banker';

  return (
    <div
      className={[
        'opp-seat',
        compact ? 'opp-seat--compact' : '',
        isActive ? 'opp-seat--active' : '',
        player.role === 'banker' ? 'opp-seat--banker' : '',
        showPayouts && player.lastOutcome ? `opp-seat--${player.lastOutcome}` : '',
        impactReaction ? `opp-seat--hit-${impactReaction}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={`opponent-seat-${player.id}`}
    >
      {/* Header Row: Avatar + Throw Button, Name, Role Tag, Money Balance */}
      <div className="opp-seat__header">
        <div className="opp-seat__identity">
          <div
            className={`opp-seat__avatar-wrap ${
              onFire ? 'avatar-wrap--on-fire' : ''
            }`}
          >
            {onFire && <span className="avatar-flame-ring" aria-hidden="true" />}
            {onOpenChat ? (
              <button
                type="button"
                className={`opp-seat__avatar opp-seat__avatar--chat-trigger ${
                  canChat ? 'opp-seat__avatar--chat-enabled' : ''
                } ${
                  player.role === 'banker' ? 'opp-seat__avatar--banker' : ''
                } ${avatarReactClass}`}
                data-avatar-id={player.id}
                data-testid={`chat-trigger-avatar-${player.id}`}
                aria-label={chatTooltip}
                title={chatTooltip}
                onClick={() => onOpenChat(player.id)}
              >
                {initial}
              </button>
            ) : (
              <span
                className={`opp-seat__avatar ${
                  player.role === 'banker' ? 'opp-seat__avatar--banker' : ''
                } ${avatarReactClass}`}
                data-avatar-id={player.id}
                aria-hidden="true"
              >
                {initial}
              </span>
            )}
            {showUnread && (
              <span
                className="opp-seat__unread-badge"
                data-testid={`chat-unread-${player.id}`}
                aria-label={`${unreadChatCount} unread private messages`}
              >
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
            {showSweatDrop && (
              <span className="avatar-sweat-drop" aria-hidden="true" />
            )}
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
            {onOpenChat && canChat && (
              <button
                type="button"
                className="avatar-chat-btn"
                data-testid={`chat-btn-${player.id}`}
                aria-label={`Private chat (私聊) with ${player.name}`}
                title={`Private chat (私聊) with ${player.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenChat(player.id);
                }}
              >
                <span aria-hidden="true">💬</span>
              </button>
            )}
          </div>
          {onOpenChat ? (
            <button
              type="button"
              className={`opp-seat__name opp-seat__name-btn ${
                canChat ? 'opp-seat__name-btn--chat-enabled' : ''
              }`}
              data-testid={`chat-trigger-name-${player.id}`}
              title={chatTooltip}
              onClick={() => onOpenChat(player.id)}
            >
              {player.name}
            </button>
          ) : (
            <span className="opp-seat__name">{player.name}</span>
          )}
        </div>
        <div className="opp-seat__meta-row">
          {player.role === 'banker' && (
            <span className="role-chip role-chip--banker" title="Banker / 莊家">
              莊 Banker
            </span>
          )}
          {onFire && (
            <span className="streak-pill" title={`${winStreak} win streak`}>
              <span className="streak-pill__flame" aria-hidden="true">
                🔥
              </span>
              {winStreak}
            </span>
          )}
          <span
            className={`opp-seat__score ${
              flash ? `opp-seat__score--${flash}` : ''
            }`}
            title="Bankroll"
            data-testid={`opponent-score-${player.id}`}
          >
            {formatMoney(animatedScore)}
          </span>
        </div>
      </div>

      {/* Opponent Cards */}
      <div
        className={`opp-seat__cards ${
          player.hand.length >= 3 ? 'opp-seat__cards--three' : ''
        }`}
      >
        {player.hand.length > 0 ? (
          player.hand.map((card, index) => {
            const isFaceUp = effectiveFaceUp(card.faceUp, index);
            const isBankerThird = index === 2 && player.role === 'banker';
            const cardSlam: 'none' | 'normal' | 'dramatic' =
              slamRevealed && isFaceUp
                ? isBankerThird && bankerThirdDramatic
                  ? 'dramatic'
                  : isSpecialHand
                    ? 'dramatic'
                    : 'normal'
                : 'none';
            return (
              <div
                key={index}
                className="opp-seat__card-slot"
                style={{ zIndex: index + 1 }}
              >
                <PlayingCard
                  card={{ ...card, faceUp: isFaceUp }}
                  animation="deal-to-opponent"
                  goldenShine={Boolean(handEval?.isNatural89)}
                  slam={cardSlam}
                  slamDelayMs={isBankerThird ? 0 : index * 120}
                  heartbeat={
                    player.role === 'banker' &&
                    (bankerInitialHeartbeat || (isBankerThird && bankerThirdHeartbeat))
                  }
                />
              </div>
            );
          })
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
