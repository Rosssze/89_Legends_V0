import React, { useEffect, useRef, useState } from 'react';
import {
  PRIVATE_CHAT_MAX_LENGTH,
  PRIVATE_CHAT_QUICK_PHRASES,
  isHandInProgressPhase,
  type PrivateChatMessage,
} from '../game/privateChat';
import './PrivateChatDrawer.css';

export interface PrivateChatTarget {
  id: string;
  name: string;
  role: 'banker' | 'player';
}

interface PrivateChatDrawerProps {
  isOpen: boolean;
  target: PrivateChatTarget | null;
  participants?: PrivateChatTarget[];
  unreadCounts?: Record<string, number>;
  mutedPlayers?: Record<string, boolean>;
  myPlayerId: string;
  myRole: 'banker' | 'player';
  phase: string;
  messages: PrivateChatMessage[];
  isMuted: boolean;
  rateLimited: boolean;
  errorText: string | null;
  onSelectTarget?: (playerId: string) => void;
  onToggleMute: (playerId: string) => void;
  onSend: (toPlayerId: string, message: string) => boolean | void;
  onClose: () => void;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const PrivateChatDrawer: React.FC<PrivateChatDrawerProps> = ({
  isOpen,
  target,
  participants = [],
  unreadCounts = {},
  mutedPlayers = {},
  myPlayerId,
  myRole,
  phase,
  messages,
  isMuted,
  rateLimited,
  errorText,
  onSelectTarget,
  onToggleMute,
  onSend,
  onClose,
}) => {
  const [draft, setDraft] = useState('');
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, messages.length, target?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !target) return null;

  const isBankerBlocked = myRole === 'banker' || target.role === 'banker';
  const handInProgress = isHandInProgressPhase(phase);
  const canSendQuick = !isBankerBlocked && !rateLimited;
  const canSendFreeText = !isBankerBlocked && !handInProgress && !rateLimited;

  const handleQuickPhrase = (phrase: string) => {
    if (!canSendQuick) return;
    onSend(target.id, phrase);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSendFreeText) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    const sent = onSend(target.id, trimmed);
    if (sent !== false) {
      setDraft('');
    }
  };

  const initial = target.name.trim().charAt(0).toUpperCase() || 'P';

  return (
    <aside
      className="private-chat-drawer"
      data-testid="private-chat-drawer"
      aria-label={`Private chat with ${target.name}`}
    >
      {/* Header */}
      <div className="private-chat__header">
        <div className="private-chat__partner">
          <span className="private-chat__avatar" aria-hidden="true">
            {initial}
          </span>
          <div className="private-chat__partner-meta">
            <span className="private-chat__name" data-testid="private-chat-partner-name">
              {target.name}
            </span>
            <span className="private-chat__badge">私聊 · Private</span>
          </div>
        </div>

        <div className="private-chat__header-actions">
          <button
            id="private-chat-mute-btn"
            type="button"
            className={`private-chat__icon-btn ${
              isMuted ? 'private-chat__icon-btn--muted' : ''
            }`}
            onClick={() => onToggleMute(target.id)}
            aria-pressed={isMuted}
            title={isMuted ? `Unmute ${target.name}` : `Mute ${target.name}`}
          >
            <span aria-hidden="true">{isMuted ? '🔕' : '🔔'}</span>
            <span>{isMuted ? 'Muted' : 'Mute'}</span>
          </button>

          <button
            id="private-chat-close-btn"
            type="button"
            className="private-chat__close-btn"
            onClick={onClose}
            aria-label="Close private chat"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Partner Switcher Tabs */}
      {participants.length > 1 && onSelectTarget && (
        <div className="private-chat__tabs" data-testid="private-chat-tabs">
          {participants.map((p) => {
            const active = p.id === target.id;
            const unread = !mutedPlayers[p.id] ? (unreadCounts[p.id] ?? 0) : 0;
            const isBankerSeat = p.role === 'banker';
            return (
              <button
                key={p.id}
                type="button"
                className={`private-chat__tab ${
                  active ? 'private-chat__tab--active' : ''
                } ${isBankerSeat ? 'private-chat__tab--banker' : ''}`}
                data-testid={`chat-tab-${p.id}`}
                onClick={() => onSelectTarget(p.id)}
              >
                <span>{p.name}</span>
                {isBankerSeat && <span className="private-chat__tab-lock">莊</span>}
                {unread > 0 && (
                  <span className="private-chat__tab-unread">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Banker Exclusion Notice */}
      {isBankerBlocked && (
        <div className="private-chat__blocked-banner" data-testid="private-chat-banker-blocked">
          <span aria-hidden="true">🔒</span>
          <span>
            {myRole === 'banker'
              ? 'You are the banker and cannot use private chat this round. · 你係今局莊家，唔可以使用私聊。'
              : `${target.name} is the banker and cannot use private chat this round. · ${target.name} 係今局莊家，唔可以使用私聊。`}
          </span>
        </div>
      )}

      {/* Muted Notice */}
      {!isBankerBlocked && isMuted && (
        <div className="private-chat__muted-banner" data-testid="private-chat-muted-banner">
          🔕 You muted {target.name}. Incoming messages from them are hidden.
        </div>
      )}

      {/* Messages */}
      <div className="private-chat__messages" data-testid="private-chat-messages">
        {messages.length === 0 ? (
          <div className="private-chat__empty" data-testid="private-chat-empty">
            {isBankerBlocked ? (
              <>
                <p>
                  🔒{' '}
                  {myRole === 'banker'
                    ? 'You are the banker and cannot use private chat this round.'
                    : `${target.name} is the banker and cannot use private chat this round.`}
                </p>
                <p className="private-chat__empty-sub">
                  {myRole === 'banker'
                    ? '你係今局莊家，今局唔可以使用私聊。'
                    : `${target.name} 係今局莊家，今局唔可以使用私聊。`}
                </p>
              </>
            ) : (
              <>
                <p>🔒 只有你同 {target.name} 睇到私聊訊息，莊家完全睇唔到。</p>
                <p className="private-chat__empty-sub">
                  Private chat between you and {target.name} only — never visible to the banker.
                </p>
              </>
            )}
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.fromPlayerId === myPlayerId;
            return (
              <div
                key={msg.id}
                className={`private-chat__bubble-row ${
                  isMine ? 'private-chat__bubble-row--mine' : 'private-chat__bubble-row--theirs'
                }`}
                data-testid={isMine ? 'chat-msg-mine' : 'chat-msg-theirs'}
              >
                <div className="private-chat__bubble">
                  <span className="private-chat__bubble-text">{msg.message}</span>
                  <span className="private-chat__bubble-time">
                    {formatTime(msg.timestamp)}
                  </span>
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Quick Phrases (always available when not banker) */}
      <div className="private-chat__quick-bar" data-testid="private-chat-quick-phrases">
        {PRIVATE_CHAT_QUICK_PHRASES.map((phrase, idx) => (
          <button
            key={phrase}
            type="button"
            className="private-chat__quick-btn"
            data-testid={`quick-phrase-${idx}`}
            disabled={!canSendQuick}
            onClick={() => handleQuickPhrase(phrase)}
          >
            {phrase}
          </button>
        ))}
      </div>

      {/* Anti-collusion hand notice */}
      {!isBankerBlocked && handInProgress && (
        <div
          className="private-chat__hand-notice"
          data-testid="private-chat-hand-notice"
        >
          🛡️ 開牌期間只可以用短句
        </div>
      )}

      {/* Inline error / rate limit feedback */}
      {errorText && (
        <div
          className="private-chat__error"
          data-testid="private-chat-error"
          role="alert"
        >
          {errorText}
        </div>
      )}

      {/* Free Text Composer */}
      <form className="private-chat__composer" onSubmit={handleSubmit}>
        <div className="private-chat__input-wrap">
          <input
            id="private-chat-input"
            type="text"
            className="private-chat__input"
            value={draft}
            maxLength={PRIVATE_CHAT_MAX_LENGTH}
            disabled={isBankerBlocked || handInProgress}
            placeholder={
              isBankerBlocked
                ? '莊家不可私聊'
                : handInProgress
                  ? '開牌期間只可以用短句'
                  : `Message ${target.name}… (max ${PRIVATE_CHAT_MAX_LENGTH})`
            }
            onChange={(e) => setDraft(e.target.value.slice(0, PRIVATE_CHAT_MAX_LENGTH))}
          />
          <span className="private-chat__char-count">
            {draft.length}/{PRIVATE_CHAT_MAX_LENGTH}
          </span>
        </div>
        <button
          id="private-chat-send-btn"
          type="submit"
          className="private-chat__send-btn"
          disabled={!canSendFreeText || !draft.trim()}
        >
          Send
        </button>
      </form>
    </aside>
  );
};
