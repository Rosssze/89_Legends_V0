import React, { useMemo } from 'react';
import type { Player } from '../types/game';
import {
  DEFAULT_STARTING_BANKROLL,
  clampStartingBankroll,
  formatMoney,
  formatSignedMoney,
} from '../game/rules89';
import './GameSummaryModal.css';

interface GameSummaryModalProps {
  players: Player[];
  myId: string;
  roundNumber: number;
  startingBankroll?: number;
  roomCode?: string;
  onStay: () => void;
  onConfirmLeave: () => void;
}

export const GameSummaryModal: React.FC<GameSummaryModalProps> = ({
  players,
  myId,
  roundNumber,
  startingBankroll = DEFAULT_STARTING_BANKROLL,
  roomCode,
  onStay,
  onConfirmLeave,
}) => {
  const baseBankroll = clampStartingBankroll(startingBankroll);

  const rankedPlayers = useMemo(() => {
    return [...players].sort((a, b) => b.score - a.score);
  }, [players]);

  const myPlayer = players.find((p) => p.id === myId) ?? players[0];
  const myNet = (myPlayer?.score ?? baseBankroll) - baseBankroll;

  const getRankBadge = (index: number) => {
    if (index === 0) return '🥇';
    if (index === 1) return '🥈';
    if (index === 2) return '🥉';
    return `#${index + 1}`;
  };

  const formatDeltaTag = (delta: number) =>
    delta === 0 ? '$0' : formatSignedMoney(delta);

  return (
    <div
      className="summary-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-modal-title"
      data-testid="game-summary-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onStay();
      }}
    >
      <div className="summary-modal">
        <div className="summary-modal-header">
          <div>
            <h2 id="summary-modal-title">🏆 Final Money Summary</h2>
            <p className="summary-modal-subtitle">
              {roomCode ? `Room ${roomCode} · ` : ''}
              Round {roundNumber} · {players.length} Players · Started{' '}
              {formatMoney(baseBankroll)}
            </p>
          </div>
          <button
            type="button"
            className="summary-close-btn"
            onClick={onStay}
            aria-label="Back to table"
          >
            ✕
          </button>
        </div>

        {myPlayer && (
          <div className="summary-hero-card">
            <div className="summary-hero-card__top">
              <div className="summary-hero-card__left">
                <span className="summary-hero-card__label">Your Final Money</span>
                <strong
                  className={`summary-hero-card__value ${
                    myPlayer.score < 0 ? 'neg' : ''
                  }`}
                  data-testid="summary-my-final-money"
                >
                  {formatMoney(myPlayer.score)}
                </strong>
              </div>
              <div className="summary-hero-card__right">
                <span className="summary-hero-card__label">Net Profit / Loss</span>
                <span
                  className={`summary-net-pill ${
                    myNet > 0 ? 'pos' : myNet < 0 ? 'neg' : 'even'
                  }`}
                >
                  {myNet === 0 ? 'Even ($0)' : formatSignedMoney(myNet)}
                </span>
              </div>
            </div>
            <div
              className="summary-hero-card__progression"
              data-testid="summary-my-progression"
            >
              Started {formatMoney(baseBankroll)} → Finished{' '}
              {formatMoney(myPlayer.score)} ({formatDeltaTag(myNet)})
            </div>
          </div>
        )}

        <div className="summary-standings">
          <h3>Table Standings</h3>
          <ul className="summary-list">
            {rankedPlayers.map((p, idx) => {
              const net = p.score - baseBankroll;
              const isMe = p.id === myId;
              return (
                <li
                  key={p.id}
                  className={`summary-row ${isMe ? 'summary-row--me' : ''}`}
                  data-testid={`summary-player-${p.id}`}
                >
                  <div className="summary-row__left">
                    <span className="summary-rank">{getRankBadge(idx)}</span>
                    <div className="summary-player-meta">
                      <div className="summary-player-name-row">
                        <span className="summary-player-name">{p.name}</span>
                        {isMe && <span className="summary-you-tag">YOU</span>}
                        {p.role === 'banker' && (
                          <span className="summary-banker-tag">莊 Banker</span>
                        )}
                      </div>
                      <span
                        className={`summary-player-net ${
                          net > 0 ? 'pos' : net < 0 ? 'neg' : 'even'
                        }`}
                      >
                        Started {formatMoney(baseBankroll)} → Finished{' '}
                        {formatMoney(p.score)} ({formatDeltaTag(net)})
                      </span>
                    </div>
                  </div>
                  <div className="summary-row__right">
                    <span
                      className={`summary-final-cash ${
                        p.score < 0 ? 'neg' : ''
                      }`}
                    >
                      {formatMoney(p.score)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="summary-modal-actions">
          <button
            id="summary-stay-btn"
            type="button"
            className="btn-secondary summary-action-btn"
            onClick={onStay}
          >
            Back to Table
          </button>
          <button
            id="summary-confirm-leave-btn"
            type="button"
            className="btn-gold summary-action-btn"
            onClick={onConfirmLeave}
          >
            Leave to Menu
          </button>
        </div>
      </div>
    </div>
  );
};
