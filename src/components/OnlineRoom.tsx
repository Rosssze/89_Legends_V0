import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CardData,
  Player,
  ReactionEvent,
  ReactionKind,
} from '../types/game';
import type {
  MultiplayerPlayer,
  MultiplayerRoomState,
} from '../types/multiplayer';
import {
  CHIP_PRESETS,
  MIN_BET,
  clampBetForCash,
  evaluateHand,
  formatMoney,
  formatSettlementBreakdown,
  getMaxSafeBet,
} from '../game/rules89';
import { getSocket } from '../network/socketClient';
import { soundEngine } from '../audio/soundEngine';
import {
  THROW_COOLDOWN_MS,
  THROW_DURATION_MS,
  THROW_IMPACT_MS,
  measureThrowCoordinates,
} from '../game/throwConfig';
import { PlayingCard } from './PlayingCard';
import { PlayerBadge } from './PlayerBadge';
import { OpponentSeat } from './OpponentSeat';
import { RulesModal } from './RulesModal';
import { ReactionBar, ReactionOverlay, ThrowMenu } from './ReactionOverlay';
import { AudioControls } from './AudioControls';
import { BankerRotationControl } from './BankerRotationControl';
import { GameSummaryModal } from './GameSummaryModal';
import { PrivateChatDrawer } from './PrivateChatDrawer';
import { TableAtmosphere } from './TableAtmosphere';
import { useWinStreaks } from '../hooks/useWinStreaks';
import { useSettlementReveal } from '../hooks/useSettlementReveal';
import { usePlayerCardSlam } from '../hooks/usePlayerCardSlam';
import { usePrivateChat } from '../hooks/usePrivateChat';
import { VictoryCelebration } from './victory/VictoryCelebration';
import {
  buildVictoryPayload,
  type VictoryPayload,
} from './victory/victoryConfig';
import { MultiplierCharacterOverlay } from './victory/MultiplierCharacterOverlay';
import {
  CHARACTER_CELEBRATION_DURATIONS,
  buildMultiplierDramaEvent,
  type MultiplierDramaEvent,
} from './victory/characterCelebrationConfig';
import './GameTable.css';
import './OnlineRoom.css';

interface OnlineRoomProps {
  initialRoom: MultiplayerRoomState;
  mySocketId: string;
  isMuted: boolean;
  onToggleMute: () => void;
  throwEffectsEnabled: boolean;
  onToggleThrowEffects: () => void;
  onLeaveRoom: () => void;
}

const DECK_PREVIEW_CARD: CardData = {
  id: 'deck-top-back',
  suit: 'spades',
  rank: 'A',
  faceUp: false,
};

function getPlayerFanStyle(index: number, total: number): React.CSSProperties {
  if (total <= 1) return { zIndex: 1 };
  const midpoint = (total - 1) / 2;
  const offset = index - midpoint;
  const rotation = offset * (total === 2 ? 4.5 : 5.5);
  const arcY = Math.abs(offset) * Math.abs(offset) * 2.2;

  return {
    transform: `translateY(${arcY.toFixed(1)}px) rotate(${rotation.toFixed(1)}deg)`,
    zIndex: index + 1,
  };
}

function getOpponentDensityTier(oppCount: number): string {
  if (oppCount <= 1) return 'single';
  if (oppCount <= 3) return 'few';
  if (oppCount <= 6) return 'medium';
  return 'many';
}

function toSeatPlayer(mp: MultiplayerPlayer, isMe: boolean): Player {
  return {
    id: mp.id,
    name: mp.name,
    role: mp.role,
    score: mp.score,
    bet: mp.bet,
    hand: mp.hand,
    isHuman: isMe,
    revealed: mp.revealed,
    turnDone: mp.turnDone,
    lastRoundDelta: mp.lastRoundDelta,
    lastOutcome: mp.lastOutcome,
    lastResultNote: mp.lastResultNote,
  };
}

const MULTIPLIER_NOTICE_KEY = '89legends_multiplier_notice_seen';

function hasSeenMultiplierNotice(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MULTIPLIER_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

function markMultiplierNoticeSeen(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MULTIPLIER_NOTICE_KEY, '1');
    }
  } catch {
    // Ignore storage restrictions
  }
}

export const OnlineRoom: React.FC<OnlineRoomProps> = ({
  initialRoom,
  mySocketId,
  isMuted,
  onToggleMute,
  throwEffectsEnabled,
  onToggleThrowEffects,
  onLeaveRoom,
}) => {
  const [room, setRoom] = useState<MultiplayerRoomState>(initialRoom);
  const [showRules, setShowRules] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showMultiplierNotice, setShowMultiplierNotice] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [tableImpactKind, setTableImpactKind] = useState<ReactionKind | null>(null);
  const [impactedTargets, setImpactedTargets] = useState<Record<string, ReactionKind>>({});
  const [throwMenuOpen, setThrowMenuOpen] = useState(false);
  const [throwMenuTargetId, setThrowMenuTargetId] = useState<string | null>(
    null
  );
  const [throwCooldownUntil, setThrowCooldownUntil] = useState(0);
  const [cooldownNowMs, setCooldownNowMs] = useState(() => Date.now());
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [isActionLock, setIsActionLock] = useState(false);
  const [victoryPayload, setVictoryPayload] = useState<VictoryPayload | null>(
    null
  );
  const [characterEvent, setCharacterEvent] =
    useState<MultiplierDramaEvent | null>(null);
  // Tracks celebrated room+round keys so duplicate broadcasts or reconnects never replay animations
  const celebratedRoundsRef = useRef<Set<string>>(new Set());
  // Tracks seen throw event IDs to prevent duplicate animations across reconnects/broadcasts
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionTimersRef = useRef<number[]>([]);
  const throwEffectsEnabledRef = useRef<boolean>(throwEffectsEnabled);
  const pendingLockBetAmountRef = useRef<number | null>(null);

  useEffect(() => {
    throwEffectsEnabledRef.current = throwEffectsEnabled;
  }, [throwEffectsEnabled]);

  useEffect(() => {
    const timers = reactionTimersRef;
    return () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
    };
  }, []);

  const [tableSlamKind, setTableSlamKind] = useState<'normal' | 'dramatic' | null>(null);
  const triggerSlamShake = useCallback((kind: 'normal' | 'dramatic') => {
    setTableSlamKind(kind);
    const clearT = window.setTimeout(() => {
      setTableSlamKind((curr) => (curr === kind ? null : curr));
    }, kind === 'dramatic' ? 180 : 120);
    reactionTimersRef.current.push(clearT);
  }, []);

  const seatPlayersForStreaks = useMemo(
    () => room.players.map((p) => toSeatPlayer(p, p.id === mySocketId)),
    [room.players, mySocketId],
  );
  const winStreaks = useWinStreaks(room.roundNumber, room.phase, seatPlayersForStreaks);
  const myHand = useMemo(
    () => room.players.find((p) => p.id === mySocketId)?.hand ?? [],
    [room.players, mySocketId],
  );
  const cardSlam = usePlayerCardSlam(
    room.phase,
    room.roundNumber,
    myHand,
    triggerSlamShake,
  );
  const revealOpponents = useMemo(
    () => seatPlayersForStreaks.filter((p) => p.id !== mySocketId),
    [seatPlayersForStreaks, mySocketId],
  );
  const reveal = useSettlementReveal(
    room.phase,
    room.roundNumber,
    revealOpponents,
    myHand,
    cardSlam.isHoldingSettlement,
    triggerSlamShake,
  );

  const myPlayerRecord = useMemo(
    () => room.players.find((p) => p.id === mySocketId) ?? null,
    [room.players, mySocketId],
  );

  const chatParticipants = useMemo(
    () =>
      room.players.map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        isBot: p.isBot,
      })),
    [room.players],
  );

  const privateChat = usePrivateChat({
    mode: 'online',
    myPlayerId: mySocketId,
    myRole: myPlayerRecord?.role ?? 'player',
    phase: room.phase,
    participants: chatParticipants,
  });

  const natural9PlayerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of room.players) {
      if (p.revealed && p.hand.length === 2) {
        const ev = evaluateHand(p.hand);
        if (ev.isNatural89 && ev.points === 9) {
          ids.add(p.id);
        }
      }
    }
    return ids;
  }, [room.players]);

  useEffect(() => {
    if (throwCooldownUntil <= 0) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setCooldownNowMs(now);
      if (now >= throwCooldownUntil) {
        window.clearInterval(interval);
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [throwCooldownUntil]);

  const throwCooldownSec = Math.max(
    0,
    Math.ceil((throwCooldownUntil - cooldownNowMs) / 1000)
  );

  const handleOpenThrowMenu = (targetId?: string) => {
    soundEngine.playButtonClick();
    setThrowMenuTargetId(targetId ?? null);
    setThrowMenuOpen(true);
  };

  const handleEmitThrow = (kind: ReactionKind, targetId: string) => {
    if (!throwEffectsEnabled) return;
    const now = Date.now();
    if (now < throwCooldownUntil) return;

    setCooldownNowMs(now);
    setThrowCooldownUntil(now + THROW_COOLDOWN_MS);

    getSocket().emit(
      'throw_reaction',
      { kind, targetId },
      (res?: { ok: boolean; cooldownMs?: number }) => {
        if (!res) return;
        if (!res.ok && res.cooldownMs && res.cooldownMs > 0) {
          const t = Date.now();
          setCooldownNowMs(t);
          setThrowCooldownUntil(t + res.cooldownMs);
        } else if (!res.ok) {
          setThrowCooldownUntil(0);
        }
      }
    );
  };

  useEffect(() => {
    if (room.phase !== 'betting' || !room.betDeadline) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(interval);
  }, [room.phase, room.betDeadline]);

  const betSecondsLeft = useMemo(() => {
    if (room.phase !== 'betting' || !room.betDeadline) return null;
    return Math.min(15, Math.max(0, Math.ceil((room.betDeadline - nowMs) / 1000)));
  }, [room.phase, room.betDeadline, nowMs]);

  useEffect(() => {
    const socket = getSocket();

    const handleRoomState = (nextRoom: MultiplayerRoomState) => {
      if (nextRoom.betDeadline) {
        setNowMs(Date.now());
      }
      setRoom((prev) => {
        if (prev.phase !== 'showdown' && nextRoom.phase === 'showdown') {
          const roundKey = `${nextRoom.code}:r${nextRoom.roundNumber}`;
          if (!celebratedRoundsRef.current.has(roundKey)) {
            celebratedRoundsRef.current.add(roundKey);
            const seatPlayers = nextRoom.players.map((p) =>
              toSeatPlayer(p, p.id === mySocketId)
            );
            const drama = buildMultiplierDramaEvent(
              seatPlayers,
              mySocketId,
              nextRoom.bankerIndex,
              roundKey
            );
            const payload = buildVictoryPayload(
              seatPlayers,
              mySocketId,
              roundKey,
              true
            );
            if (drama) {
              setCharacterEvent(drama);
            }
            if (payload) {
              setVictoryPayload(payload);
            } else if (drama?.kind !== 'banker_loss_vignette') {
              soundEngine.playShowdownCue(true);
            }
          }
        }
        return nextRoom;
      });
      if (nextRoom.phase !== 'showdown') {
        setVictoryPayload(null);
        setCharacterEvent(null);
      }
      if (nextRoom.phase === 'betting') {
        setSelectedCardId(null);
        setIsActionLock(false);
        if (nextRoom.roundNumber === 1) {
          celebratedRoundsRef.current.clear();
        }
      }
    };

    const handleSfx = (payload: { type: string }) => {
      if (payload.type === 'shuffle') soundEngine.playShuffle();
      else if (payload.type === 'deal') soundEngine.playCardDeal();
      else if (payload.type === 'click') soundEngine.playButtonClick();
    };

    const handleReaction = (payload: {
      id: string;
      kind: ReactionKind;
      fromId?: string;
      fromName: string;
      targetId?: string;
      targetName?: string;
      bankerId?: string;
      bankerName?: string;
      durationMs?: number;
    }) => {
      if (!throwEffectsEnabledRef.current) return;
      if (!payload?.id || seenReactionIdsRef.current.has(payload.id)) return;

      seenReactionIdsRef.current.add(payload.id);
      if (seenReactionIdsRef.current.size > 48) {
        const first = seenReactionIdsRef.current.values().next().value;
        if (first) seenReactionIdsRef.current.delete(first);
      }

      const targetId = payload.targetId ?? payload.bankerId ?? '';
      const targetName = payload.targetName ?? payload.bankerName ?? 'Player';
      const fromId = payload.fromId ?? 'unknown';
      const targetIsBottom = targetId === mySocketId;
      const durationMs = payload.durationMs ?? THROW_DURATION_MS[payload.kind];
      const impactMs = THROW_IMPACT_MS[payload.kind];

      soundEngine.playThrowReaction(payload.kind);
      const coords = measureThrowCoordinates(fromId, targetId, targetIsBottom);
      const ev: ReactionEvent = {
        id: payload.id,
        kind: payload.kind,
        fromId,
        fromName: payload.fromName,
        targetId,
        targetName,
        targetIsBottom,
        durationMs,
        coords,
      };

      setReactions((prev) => [...prev.slice(-5), ev]);
      const impactTimer = window.setTimeout(() => {
        setTableImpactKind(payload.kind);
        setImpactedTargets((prev) => ({ ...prev, [targetId]: payload.kind }));
        const clearShake = window.setTimeout(() => {
          setTableImpactKind((curr) => (curr === payload.kind ? null : curr));
        }, 580);
        const clearSeat = window.setTimeout(() => {
          setImpactedTargets((prev) => {
            if (prev[targetId] !== payload.kind) return prev;
            const next = { ...prev };
            delete next[targetId];
            return next;
          });
        }, Math.max(850, durationMs - impactMs));
        reactionTimersRef.current.push(clearShake, clearSeat);
      }, impactMs);

      const t = window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== ev.id));
      }, durationMs + 140);
      reactionTimersRef.current.push(impactTimer, t);
    };

    const attemptRejoin = () => {
      socket.emit(
        'rejoin_room',
        { code: initialRoom.code, clientId: mySocketId },
        (res: { ok: boolean; room?: MultiplayerRoomState }) => {
          if (res?.ok && res.room) {
            if (res.room.betDeadline) {
              setNowMs(Date.now());
            }
            setRoom(res.room);
          }
        }
      );
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (socket.disconnected) {
          socket.connect();
        } else {
          attemptRejoin();
        }
      }
    };

    socket.on('room_state', handleRoomState);
    socket.on('sfx', handleSfx);
    socket.on('reaction_event', handleReaction);
    socket.on('connect', attemptRejoin);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      socket.off('room_state', handleRoomState);
      socket.off('sfx', handleSfx);
      socket.off('reaction_event', handleReaction);
      socket.off('connect', attemptRejoin);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [initialRoom.code, mySocketId]);

  const inviteUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const url = new URL(window.location.href);
    url.searchParams.set('room', room.code);
    return url.toString();
  }, [room.code]);

  const handleCopyInvite = async () => {
    soundEngine.playButtonClick();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(inviteUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = inviteUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('Copy this invite link for your friends:', inviteUrl);
    }
  };

  const handleLeave = () => {
    soundEngine.playButtonClick();
    privateChat.clearAllChats();
    getSocket().emit('leave_room');
    onLeaveRoom();
  };

  const me = room.players.find((p) => p.id === mySocketId) ?? room.players[0];
  const isHost = room.hostId === mySocketId;
  const isBanker = me?.role === 'banker';
  const canControlRound = isHost || isBanker;

  const opponents = room.players.filter((p) => p.id !== me?.id);
  const densityTier = getOpponentDensityTier(opponents.length);
  const isCompactOpponents = opponents.length >= 4;

  const isMyTurn =
    (room.phase === 'player_turns' || room.phase === 'banker_turn') &&
    room.activePlayerId === me?.id;

  const myHandEval = useMemo(() => {
    if (!me || me.hand.length < 2) return null;
    return evaluateHand(me.hand);
  }, [me]);

  const canIDraw =
    isMyTurn &&
    cardSlam.bothInitialRevealed &&
    room.deckCount > 0 &&
    !(myHandEval?.mustRevealImmediately ?? false);

  const totalTableAction = useMemo(
    () => room.players.reduce((sum, p) => sum + p.bet, 0),
    [room.players]
  );

  const allBetsLocked = useMemo(
    () => room.players.every((p) => p.role === 'banker' || p.betLocked),
    [room.players]
  );

  // ================= LOBBY WAITING ROOM =================
  if (room.phase === 'lobby') {
    return (
      <div className="casino-room">
        <header className="table-header">
          <div className="table-header__brand">
            <img
              src="/logo-89-legends.png"
              alt="89 Legends logo"
              className="table-header__logo-img"
            />
            <span className="table-header__logo">89 Legends</span>
            <span className="table-header__meta">
              Online Room · {room.code}
            </span>
          </div>

          <nav className="table-header__actions" aria-label="Lobby controls">
            <button
              id="rules-btn"
              type="button"
              className="btn-table-control"
              onClick={() => {
                soundEngine.playButtonClick();
                setShowRules(true);
              }}
            >
              <span>Rules</span>
            </button>
            {privateChat.otherParticipants.length > 0 && (
              <button
                id="open-chat-btn"
                data-testid="open-chat-btn"
                type="button"
                className="btn-table-control header-chat-btn"
                onClick={privateChat.openDefaultChat}
                title="Private Chat (私聊)"
              >
                <span aria-hidden="true">💬</span>
                <span className="btn-label">私聊</span>
                {privateChat.totalUnreadCount > 0 && (
                  <span className="header-chat-badge" data-testid="header-chat-unread">
                    {privateChat.totalUnreadCount > 99 ? '99+' : privateChat.totalUnreadCount}
                  </span>
                )}
              </button>
            )}
            <BankerRotationControl
              rotateBanker={room.rotateBanker}
              roundsPerPlayer={room.bankerRoundsPerPlayer}
              currentBankerRound={room.bankerRoundCount}
              currentBankerName={
                room.players[room.bankerIndex]?.name ?? 'Banker'
              }
              canEdit={isHost}
              onChange={(enabled, roundsPerPlayer) =>
                getSocket().emit('set_banker_rotation', {
                  enabled,
                  roundsPerPlayer,
                })
              }
            />
            <AudioControls
              isMuted={isMuted}
              onToggleMute={onToggleMute}
              throwEffectsEnabled={throwEffectsEnabled}
              onToggleThrowEffects={onToggleThrowEffects}
            />
            <button
              id="leave-room-btn"
              type="button"
              className="btn-table-control"
              onClick={handleLeave}
            >
              <span>Leave</span>
            </button>
          </nav>
        </header>

        <main className="table-frame">
          <div className="table-bumper">
            <div className="lobby-felt">
              <section className="lobby-card" aria-labelledby="lobby-code-title">
                <p className="lobby-card__eyebrow">Private Online Table</p>
                <div className="lobby-code-row">
                  <h1 id="lobby-code-title" className="lobby-code" data-testid="room-code">
                    {room.code}
                  </h1>
                  <button
                    id="copy-invite-btn"
                    type="button"
                    className="btn-table-control lobby-copy-btn"
                    onClick={handleCopyInvite}
                  >
                    {copied ? '✓ Invite Copied!' : 'Copy Invite Link'}
                  </button>
                </div>

                <p className="lobby-hint">
                  Send the Room Code or Invite Link to up to 9 friends. Everyone
                  joins this exact live table.
                </p>

                <div
                  className="lobby-bankroll-pill"
                  data-testid="lobby-starting-bankroll"
                >
                  <span>
                    💰 Starting bankroll: {formatMoney(room.startingBankroll)} · 開局本金
                  </span>
                  {room.startingBankroll <= 500 && (
                    <span className="lobby-bankroll-pill__warn">
                      ⚠ Low bankroll — a 3x multiplier loss can end the game quickly!
                    </span>
                  )}
                </div>

                <div className="lobby-roster-head">
                  <span>Seats ({room.players.length} / 10)</span>
                  {isHost && room.players.length < 10 && (
                    <button
                      id="add-bot-btn"
                      type="button"
                      className="btn-table-control lobby-small-btn"
                      onClick={() => {
                        soundEngine.playButtonClick();
                        getSocket().emit('add_bot');
                      }}
                    >
                      + Add AI Bot
                    </button>
                  )}
                </div>

                <ul className="lobby-roster" data-testid="lobby-roster">
                  {room.players.map((p) => (
                    <li key={p.id} className="lobby-seat">
                      <div className="lobby-seat__left">
                        <span className="lobby-seat__name">
                          {p.name}
                          {p.id === mySocketId ? ' (You)' : ''}
                        </span>
                        {p.isHost && <span className="tag-chip">Host</span>}
                        {p.role === 'banker' && (
                          <span className="role-chip role-chip--banker">
                            莊 Banker
                          </span>
                        )}
                        {p.connected === false && (
                          <span className="tag-chip">Reconnecting…</span>
                        )}
                      </div>

                      <div className="lobby-seat__right">
                        {p.id !== mySocketId && privateChat.canChatWith(p.role) && (
                          <button
                            type="button"
                            className="lobby-mini-action"
                            data-testid={`lobby-chat-btn-${p.id}`}
                            onClick={() => privateChat.openChat(p.id)}
                          >
                            💬 私聊
                            {(privateChat.unreadCounts[p.id] ?? 0) > 0 &&
                              !privateChat.mutedPlayers[p.id] && (
                                <span className="header-chat-badge">
                                  {privateChat.unreadCounts[p.id]}
                                </span>
                              )}
                          </button>
                        )}
                        {isHost && p.role !== 'banker' && (
                          <button
                            type="button"
                            className="lobby-mini-action"
                            onClick={() => {
                              soundEngine.playButtonClick();
                              getSocket().emit('set_banker', { targetId: p.id });
                            }}
                          >
                            Make Banker
                          </button>
                        )}
                        {isHost && p.isBot && (
                          <button
                            type="button"
                            className="lobby-mini-action lobby-mini-action--danger"
                            onClick={() => {
                              soundEngine.playButtonClick();
                              getSocket().emit('remove_bot', { botId: p.id });
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="lobby-footer">
                  {isHost ? (
                    <button
                      id="start-online-match-btn"
                      type="button"
                      className="btn-gold lobby-start-btn"
                      disabled={room.players.length < 2}
                      onClick={() => {
                        soundEngine.playButtonClick();
                        getSocket().emit('start_match');
                      }}
                    >
                      {room.players.length < 2
                        ? 'Need at least 2 players (or add a Bot)'
                        : `Start Match (${room.players.length} Players)`}
                    </button>
                  ) : (
                    <div className="lobby-waiting-banner">
                      Waiting for Host to start the match…
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </main>

        <footer className="table-copyright">
          © 2026 SCM. All rights reserved.
        </footer>

        {showRules && <RulesModal onClose={() => setShowRules(false)} />}

        <PrivateChatDrawer
          isOpen={Boolean(privateChat.activeTarget)}
          target={privateChat.activeTarget}
          participants={privateChat.otherParticipants}
          unreadCounts={privateChat.unreadCounts}
          mutedPlayers={privateChat.mutedPlayers}
          myPlayerId={mySocketId}
          myRole={me?.role ?? 'player'}
          phase={room.phase}
          messages={privateChat.activeMessages}
          isMuted={
            privateChat.activeTarget
              ? Boolean(privateChat.mutedPlayers[privateChat.activeTarget.id])
              : false
          }
          rateLimited={privateChat.rateLimited}
          errorText={privateChat.errorText}
          onSelectTarget={privateChat.openChat}
          onToggleMute={privateChat.toggleMute}
          onSend={privateChat.sendMessage}
          onClose={privateChat.closeChat}
        />
      </div>
    );
  }

  // ================= LIVE MULTIPLAYER TABLE =================
  const mySeatPlayer = me ? toSeatPlayer(me, true) : null;
  const maxSafeBet = getMaxSafeBet(me?.score ?? 0);
  const settlementBreakdown =
    room.phase === 'showdown' && reveal.showPayouts && mySeatPlayer
      ? formatSettlementBreakdown(
          mySeatPlayer,
          room.players[room.bankerIndex]?.hand ?? [],
        )
      : null;

  const handleEmitSetBet = (amount: number) => {
    if (!me) return;
    const clamped = clampBetForCash(amount, me.score);
    soundEngine.playChipClick();
    getSocket().emit('set_bet', { amount: clamped });
    if (!hasSeenMultiplierNotice()) {
      pendingLockBetAmountRef.current = null;
      setShowMultiplierNotice(true);
    }
  };

  const handleEmitLockBet = () => {
    if (!me) return;
    const clamped = clampBetForCash(me.bet, me.score);
    if (!hasSeenMultiplierNotice()) {
      soundEngine.playButtonClick();
      pendingLockBetAmountRef.current = clamped;
      setShowMultiplierNotice(true);
      return;
    }
    soundEngine.playChipClick();
    getSocket().emit('lock_bet', { amount: clamped });
  };

  const handleAcknowledgeMultiplierNotice = () => {
    soundEngine.playButtonClick();
    markMultiplierNoticeSeen();
    setShowMultiplierNotice(false);
    if (pendingLockBetAmountRef.current !== null) {
      const amount = pendingLockBetAmountRef.current;
      pendingLockBetAmountRef.current = null;
      getSocket().emit('lock_bet', { amount });
    }
  };

  return (
    <div className="casino-room">
      <header className="table-header">
        <div className="table-header__brand">
          <img
            src="/logo-89-legends.png"
            alt="89 Legends logo"
            className="table-header__logo-img"
          />
          <span className="table-header__logo">89 Legends</span>
          <span className="table-header__meta">
            Room {room.code} · Round {room.roundNumber} · {room.players.length}P
          </span>
        </div>

        <nav className="table-header__actions" aria-label="Multiplayer controls">
          <button
            id="copy-invite-header-btn"
            type="button"
            className="btn-table-control"
            onClick={handleCopyInvite}
            title={`Copy invite link for room ${room.code}`}
          >
            {copied ? (
              <span>
                ✓<span className="btn-label"> Copied</span>
              </span>
            ) : (
              <span>
                <span className="btn-label">Invite (</span>
                {room.code}
                <span className="btn-label">)</span>
              </span>
            )}
          </button>

          <button
            id="rules-btn"
            type="button"
            className="btn-table-control"
            onClick={() => {
              soundEngine.playButtonClick();
              setShowRules(true);
            }}
          >
            <span>Rules</span>
          </button>

          {privateChat.otherParticipants.length > 0 && (
            <button
              id="open-chat-btn"
              data-testid="open-chat-btn"
              type="button"
              className="btn-table-control header-chat-btn"
              onClick={privateChat.openDefaultChat}
              title="Private Chat (私聊)"
            >
              <span aria-hidden="true">💬</span>
              <span className="btn-label">私聊</span>
              {privateChat.totalUnreadCount > 0 && (
                <span className="header-chat-badge" data-testid="header-chat-unread">
                  {privateChat.totalUnreadCount > 99 ? '99+' : privateChat.totalUnreadCount}
                </span>
              )}
            </button>
          )}

          <BankerRotationControl
            rotateBanker={room.rotateBanker}
            roundsPerPlayer={room.bankerRoundsPerPlayer}
            currentBankerRound={room.bankerRoundCount}
            currentBankerName={
              room.players[room.bankerIndex]?.name ?? 'Banker'
            }
            canEdit={isHost}
            onChange={(enabled, roundsPerPlayer) =>
              getSocket().emit('set_banker_rotation', {
                enabled,
                roundsPerPlayer,
              })
            }
          />

          <AudioControls
            isMuted={isMuted}
            onToggleMute={onToggleMute}
            throwEffectsEnabled={throwEffectsEnabled}
            onToggleThrowEffects={onToggleThrowEffects}
            onPreviewCharacter={(multiplier) => {
              const kind =
                multiplier === 3 ? 'god_of_gamblers' : 'god_of_wealth';
              setCharacterEvent({
                roundKey: `preview-char-${multiplier}x-${Date.now()}`,
                kind,
                multiplier,
                winnerId: mySocketId,
                winnerName: myPlayerRecord?.name ?? 'You',
                delta: multiplier === 3 ? 300 : 100,
                handLabel:
                  multiplier === 3 ? '3× Trips Showcase' : '2× Suit Showcase',
                durationMs: CHARACTER_CELEBRATION_DURATIONS[kind],
                holdsSettlement: true,
              });
            }}
          />

          {isHost && (
            <button
              id="restart-game-btn"
              type="button"
              className="btn-table-control"
              title="Restart Game"
              aria-label="Restart Game"
              onClick={() => {
                soundEngine.playButtonClick();
                getSocket().emit('restart_game');
              }}
            >
              <span aria-hidden="true">↻</span>
              <span className="btn-label">Restart</span>
            </button>
          )}

          <button
            id="leave-room-btn"
            type="button"
            className="btn-table-control"
            onClick={() => {
              soundEngine.playButtonClick();
              setShowSummary(true);
            }}
          >
            <span>Leave</span>
          </button>
        </nav>
      </header>

      <main className="table-frame">
        <div className="table-bumper">
          <div
            className={`table-felt table-felt--${densityTier} ${
              tableImpactKind ? `table-felt--impact-${tableImpactKind}` : ''
            } ${tableSlamKind ? `table-felt--slam-${tableSlamKind}` : ''}`}
          >
            <div className="table-felt__inlay" aria-hidden="true">
              <span className="table-felt__watermark">89</span>
            </div>

            <TableAtmosphere />

            {/* Other Players */}
            <section
              className={`opponents-grid opponents-grid--${densityTier}`}
              aria-label="Other players"
            >
              {opponents.map((seat) => {
                const otherHasNat9 =
                  natural9PlayerIds.size > 0 &&
                  Array.from(natural9PlayerIds).some((id) => id !== seat.id);
                const isSeatFlipped =
                  room.phase === 'showdown' &&
                  !cardSlam.isHoldingSettlement &&
                  reveal.stage !== 'idle' &&
                  (reveal.stage !== 'flipping' || reveal.flippedSeatIds.has(seat.id));
                return (
                  <OpponentSeat
                    key={seat.id}
                    player={toSeatPlayer(seat, false)}
                    isActive={room.activePlayerId === seat.id}
                    compact={isCompactOpponents}
                    onOpenThrowMenu={handleOpenThrowMenu}
                    onOpenChat={privateChat.openChat}
                    canChat={privateChat.canChatWith(seat.role)}
                    unreadChatCount={privateChat.unreadCounts[seat.id] ?? 0}
                    isChatMuted={Boolean(privateChat.mutedPlayers[seat.id])}
                    impactReaction={impactedTargets[seat.id] ?? null}
                    winStreak={winStreaks[seat.id] ?? 0}
                    roundNumber={room.roundNumber}
                    otherPlayerHasNatural9={otherHasNat9}
                    cardsFaceUpOverride={
                      room.phase === 'showdown'
                        ? cardSlam.isHoldingSettlement || reveal.stage === 'idle'
                          ? false
                          : reveal.stage === 'flipping'
                            ? reveal.flippedSeatIds.has(seat.id)
                            : true
                        : undefined
                    }
                    showPoints={reveal.showPoints}
                    showPayouts={reveal.showPayouts}
                    slamRevealed={isSeatFlipped}
                    bankerInitialHeartbeat={
                      seat.role === 'banker' && reveal.bankerInitialHeartbeat
                    }
                    bankerThirdHeartbeat={
                      seat.role === 'banker' && reveal.bankerThirdHeartbeat
                    }
                    bankerThirdSlammed={
                      seat.role === 'banker' && reveal.bankerThirdSlammed
                    }
                    bankerThirdDramatic={
                      seat.role === 'banker' && reveal.bankerThirdFlippedResult
                    }
                  />
                );
              })}
            </section>

            {/* Center Arena */}
            <section className="center-arena" aria-label="Deck and table controls">
              <div className="deck-row">
                <button
                  id="draw-deck-btn"
                  type="button"
                  className={`deck-stack ${canIDraw ? 'deck-stack--prompt' : ''}`}
                  onClick={() => canIDraw && getSocket().emit('draw_card')}
                  disabled={!canIDraw}
                  aria-label={`Deck with ${room.deckCount} cards remaining`}
                >
                  {room.deckCount > 10 && (
                    <div className="deck-stack__layer deck-stack__layer--3" />
                  )}
                  {room.deckCount > 3 && (
                    <div className="deck-stack__layer deck-stack__layer--2" />
                  )}
                  <div className="deck-stack__top">
                    <PlayingCard card={DECK_PREVIEW_CARD} />
                  </div>
                </button>

                <div className="center-hud">
                  <span className="arena-caption">
                    Deck · {room.deckCount} left · Table Bets{' '}
                    {formatMoney(totalTableAction)}
                  </span>

                  <div className="table-status" role="status" aria-live="polite" data-testid="table-status">
                    {room.phase === 'dealing'
                      ? room.statusMessage
                      : room.phase !== 'betting' &&
                          (mySeatPlayer?.hand.length ?? 0) >= 2 &&
                          !cardSlam.bothInitialRevealed
                        ? 'Your cards are dealt — drag to peel (or tap) to reveal!'
                        : (mySeatPlayer?.hand.length ?? 0) === 3 &&
                            cardSlam.thirdCardPhase !== 'landed'
                          ? cardSlam.thirdCardPhase === 'hovering' ||
                              cardSlam.thirdCardPhase === 'slamming'
                            ? 'Revealing your 3rd card…'
                            : 'Drag slowly to peel your 3rd card (or tap)!'
                          : room.phase === 'showdown' && !reveal.showPayouts
                            ? reveal.showPoints
                              ? 'All hands revealed — counting points…'
                              : reveal.stage === 'flipping'
                                ? 'Revealing hands…'
                                : 'Preparing reveal…'
                            : room.statusMessage}
                  </div>

                  {settlementBreakdown && mySeatPlayer && (
                    <div
                      className={`settlement-breakdown-pill settlement-breakdown-pill--${
                        mySeatPlayer.lastOutcome ?? 'tie'
                      }`}
                      data-testid="settlement-breakdown"
                    >
                      {settlementBreakdown}
                    </div>
                  )}

                  {/* Multiplayer Betting Panel */}
                  {room.phase === 'betting' && me && (
                    <div className="betting-panel" data-testid="betting-panel">
                      {me.role === 'player' && (
                        <>
                          <div className="chip-rack">
                            {CHIP_PRESETS.map((chip) => (
                              <button
                                key={chip}
                                id={`chip-${chip}`}
                                type="button"
                                disabled={chip > maxSafeBet}
                                className={`casino-chip casino-chip--${chip} ${
                                  me.bet === chip ? 'casino-chip--selected' : ''
                                }`}
                                onClick={() => handleEmitSetBet(chip)}
                              >
                                ${chip}
                              </button>
                            ))}
                          </div>

                          <div className="bet-slider-row">
                            <button
                              id="bet-minus-btn"
                              type="button"
                              className="bet-step-btn"
                              disabled={me.bet <= MIN_BET || maxSafeBet < MIN_BET}
                              onClick={() => handleEmitSetBet(me.bet - 5)}
                            >
                              −$5
                            </button>

                            <input
                              id="bet-slider"
                              type="range"
                              min={MIN_BET}
                              max={Math.max(MIN_BET, maxSafeBet)}
                              step={5}
                              disabled={maxSafeBet < MIN_BET}
                              value={Math.min(me.bet, Math.max(MIN_BET, maxSafeBet))}
                              onChange={(e) =>
                                handleEmitSetBet(Number(e.target.value))
                              }
                              className="bet-slider"
                            />

                            <button
                              id="bet-plus-btn"
                              type="button"
                              className="bet-step-btn"
                              disabled={me.bet >= maxSafeBet}
                              onClick={() => handleEmitSetBet(me.bet + 5)}
                            >
                              +$5
                            </button>

                            <span
                              className="bet-current-readout"
                              data-testid="current-bet-readout"
                            >
                              {formatMoney(me.bet)}
                            </span>
                          </div>

                          <div
                            className="bet-risk-summary"
                            data-testid="bet-risk-summary"
                          >
                            <div className="bet-risk-summary__line">
                              <span className="bet-risk-summary__win">
                                Max win +{formatMoney(me.bet * 3)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="bet-risk-summary__loss">
                                Max loss -{formatMoney(me.bet * 3)}
                              </span>
                            </div>
                            <div className="bet-risk-summary__line bet-risk-summary__line--zh">
                              <span>
                                最多贏 +{formatMoney(me.bet * 3)} · 最多輸 -
                                {formatMoney(me.bet * 3)}
                              </span>
                            </div>
                            <div className="bet-risk-summary__cap">
                              Max bet: {formatMoney(maxSafeBet)} (⅓ of cash — prevents negative balance)
                            </div>
                            {room.startingBankroll <= 500 && (
                              <div
                                className="bet-risk-summary__loss"
                                data-testid="bet-low-bankroll-warning"
                              >
                                ⚠ Low starting bankroll ({formatMoney(room.startingBankroll)}) — a 3x loss can end the game quickly!
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      {betSecondsLeft !== null && !allBetsLocked && (
                        <div className="bet-timer-pill" data-testid="bet-timer-pill">
                          ⏱ {betSecondsLeft}s left to place bet
                          {me.role === 'player'
                            ? ` (locks ${formatMoney(me.bet)} at 0s)`
                            : ' (auto-locks bets at 0s)'}
                        </div>
                      )}

                      <div className="action-bar">
                        {me.role === 'player' && (
                          <button
                            id="lock-bet-btn"
                            type="button"
                            disabled={maxSafeBet < MIN_BET}
                            className={
                              me.betLocked
                                ? 'btn-secondary btn-action'
                                : 'btn-gold btn-action'
                            }
                            onClick={handleEmitLockBet}
                          >
                            {maxSafeBet < MIN_BET
                              ? 'Not enough cash to bet'
                              : me.betLocked
                                ? `✓ Bet Locked (${formatMoney(me.bet)})`
                                : `Lock Bet (${formatMoney(me.bet)})`}
                          </button>
                        )}

                        {canControlRound && (
                          <button
                            id="deal-cards-btn"
                            type="button"
                            className="btn-gold btn-action"
                            disabled={!allBetsLocked}
                            onClick={() => {
                              if (!allBetsLocked) return;
                              soundEngine.playButtonClick();
                              getSocket().emit('deal_round');
                            }}
                          >
                            {allBetsLocked
                              ? 'Deal Cards'
                              : `Waiting for bets${
                                  betSecondsLeft !== null ? ` (${betSecondsLeft}s)` : '…'
                                }`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Active Turn & Showdown Controls */}
                  {room.phase !== 'betting' && (
                    <div className="action-bar">
                      {isMyTurn && cardSlam.bothInitialRevealed && (
                        <>
                          {canIDraw && (
                            <button
                              id="draw-card-btn"
                              type="button"
                              className="btn-gold btn-action"
                              disabled={isActionLock}
                              onClick={() => {
                                if (isActionLock) return;
                                setIsActionLock(true);
                                window.setTimeout(() => setIsActionLock(false), 320);
                                getSocket().emit('draw_card');
                              }}
                            >
                              Draw 3rd Card
                            </button>
                          )}
                          <button
                            id="stand-btn"
                            type="button"
                            className={
                              canIDraw
                                ? 'btn-secondary btn-action'
                                : 'btn-gold btn-action'
                            }
                            disabled={isActionLock}
                            onClick={() => {
                              if (isActionLock) return;
                              setIsActionLock(true);
                              window.setTimeout(() => setIsActionLock(false), 320);
                              getSocket().emit('stand');
                            }}
                          >
                            {isBanker ? 'Open Cards' : 'Stand'}
                          </button>
                        </>
                      )}

                      {reveal.showNextRound &&
                        room.bankerInstantOpened &&
                        !isBanker && (
                          <ReactionBar
                            bankerName={
                              room.players[room.bankerIndex]?.name || 'Banker'
                            }
                            cooldownSec={throwCooldownSec}
                            disabled={!throwEffectsEnabled}
                            onThrow={(kind) => {
                              const banker = room.players[room.bankerIndex];
                              if (banker) handleEmitThrow(kind, banker.id);
                            }}
                          />
                        )}

                      {reveal.showNextRound && canControlRound && (
                        <button
                          id="next-round-btn"
                          type="button"
                          className="btn-gold btn-action"
                          onClick={() => {
                            soundEngine.playButtonClick();
                            getSocket().emit('next_round');
                          }}
                        >
                          Next Round →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* 3D Multiplier Character Celebration (2× God of Wealth / 3× God of Gamblers / Mini AI / Banker Loss Vignette) */}
            {characterEvent &&
              (characterEvent.roundKey.startsWith('preview-') ||
                (room.phase === 'showdown' && reveal.showPayouts)) && (
                <MultiplierCharacterOverlay
                  key={characterEvent.roundKey}
                  event={characterEvent}
                  onTableShake={triggerSlamShake}
                  onComplete={() => setCharacterEvent(null)}
                />
              )}

            {/* Multi-Level Winning Celebration (Levels 1–3) */}
            {victoryPayload &&
              room.phase === 'showdown' &&
              reveal.showPayouts &&
              !characterEvent?.holdsSettlement && (
                <VictoryCelebration
                  key={victoryPayload.roundKey}
                  payload={victoryPayload}
                  onContinue={() => setVictoryPayload(null)}
                />
              )}

            {/* 3D Flying Banana / Cake / Poo Overlay */}
            {throwEffectsEnabled && <ReactionOverlay reactions={reactions} />}

            {/* Your Seat (Bottom) */}
            {mySeatPlayer && (
              <section className="seat-zone seat-zone--player" aria-label="Your seat">
                <div className="card-hand card-hand--player">
                  {mySeatPlayer.hand.length > 0 ? (
                    mySeatPlayer.hand.map((card, index) => {
                      const isInitialPending =
                        index < 2 &&
                        room.phase !== 'betting' &&
                        room.phase !== 'dealing' &&
                        !cardSlam.revealedInitial[index];
                      const isThirdPending =
                        index === 2 && cardSlam.thirdCardPhase === 'pending';
                      const isThirdHovering =
                        index === 2 && cardSlam.thirdCardPhase === 'hovering';
                      const isThrowable = isInitialPending || isThirdPending;
                      const isPeelingThisCard = cardSlam.activePeelIndex === index;
                      const effectiveFaceUp =
                        room.phase === 'betting' || room.phase === 'dealing'
                          ? false
                          : index < 2
                            ? cardSlam.revealedInitial[index]
                            : cardSlam.thirdCardPhase === 'slamming' ||
                              cardSlam.thirdCardPhase === 'landed';
                      const cardSlamStyle: 'none' | 'normal' | 'dramatic' =
                        index < 2 && cardSlam.revealedInitial[index]
                          ? cardSlam.initialSlamStyles[index]
                          : index === 2 &&
                              (cardSlam.thirdCardPhase === 'slamming' ||
                                cardSlam.thirdCardPhase === 'landed')
                            ? cardSlam.thirdSlamStyle
                            : 'none';

                      return (
                        <div
                          key={card.id}
                          className="card-hand__slot"
                          style={{
                            ...getPlayerFanStyle(index, mySeatPlayer.hand.length),
                            zIndex: isThrowable ? 35 + index : index + 1,
                          }}
                          {...(isThrowable ? cardSlam.getCardPointerHandlers(index) : {})}
                        >
                          <PlayingCard
                            card={{ ...card, faceUp: effectiveFaceUp }}
                            interactive={effectiveFaceUp}
                            selected={selectedCardId === card.id}
                            goldenShine={Boolean(
                              effectiveFaceUp &&
                                cardSlam.bothInitialRevealed &&
                                mySeatPlayer.revealed &&
                                myHandEval?.isNatural89
                            )}
                            slam={cardSlamStyle}
                            throwable={isThrowable}
                            throwHover={isThirdHovering}
                            peelProgress={isPeelingThisCard ? cardSlam.peelProgress : 0}
                            peelDirection={cardSlam.peelDirection}
                            peelSpringBack={isPeelingThisCard && cardSlam.peelSpringBack}
                            peelGoldGlow={cardSlam.isSpecialHand}
                            showPeelHint={isThrowable}
                            onClick={(clicked) => {
                              if (!effectiveFaceUp) return;
                              soundEngine.playButtonClick();
                              setSelectedCardId((prev) =>
                                prev === clicked.id ? null : clicked.id
                              );
                            }}
                            animation={
                              index === 2 ? 'play-center' : 'deal-to-player'
                            }
                          />
                        </div>
                      );
                    })
                  ) : (
                    <div className="empty-hand-prompt">
                      {mySeatPlayer.role === 'player'
                        ? `Your Wager: ${formatMoney(mySeatPlayer.bet)} ${
                            me?.betLocked ? '· Locked ✓' : '· Ready to lock'
                          }`
                        : `Banker Seat · Covering ${formatMoney(totalTableAction)}`}
                    </div>
                  )}
                </div>

                {room.phase !== 'betting' &&
                  room.phase !== 'dealing' &&
                  mySeatPlayer.hand.length >= 2 &&
                  !cardSlam.bothInitialRevealed && (
                    <div className="throw-hint-pill" data-testid="throw-hint-pill">
                      <span>👆 Drag up or left to peel (or tap) · 慢慢捽開！</span>
                      {cardSlam.autoRevealCountdown?.kind === 'initial' && (
                        <div
                          key={cardSlam.autoRevealCountdown.id}
                          className="auto-reveal-bar"
                          data-testid="auto-reveal-countdown"
                          aria-label="Auto-reveal countdown"
                        >
                          <span
                            className="auto-reveal-bar__fill"
                            style={
                              {
                                '--auto-reveal-ms': `${cardSlam.autoRevealCountdown.durationMs}ms`,
                              } as React.CSSProperties
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                {cardSlam.thirdCardPhase === 'pending' && (
                  <div className="throw-hint-pill" data-testid="throw-hint-pill">
                    <span>👆 Drag slowly to peel 3rd card · 慢慢捽開第三隻牌！</span>
                    {cardSlam.autoRevealCountdown?.kind === 'third' && (
                      <div
                        key={cardSlam.autoRevealCountdown.id}
                        className="auto-reveal-bar"
                        data-testid="auto-reveal-countdown"
                        aria-label="Auto-reveal countdown"
                      >
                        <span
                          className="auto-reveal-bar__fill"
                          style={
                            {
                              '--auto-reveal-ms': `${cardSlam.autoRevealCountdown.durationMs}ms`,
                            } as React.CSSProperties
                          }
                        />
                      </div>
                    )}
                  </div>
                )}

              <PlayerBadge
                player={mySeatPlayer}
                isActive={
                  (isMyTurn && cardSlam.bothInitialRevealed) ||
                  room.phase === 'betting'
                }
                handEval={myHandEval}
                onOpenThrowMenu={() => handleOpenThrowMenu()}
                throwCooldownSec={throwCooldownSec}
                impactReaction={impactedTargets[mySeatPlayer.id] ?? null}
                winStreak={winStreaks[mySeatPlayer.id] ?? 0}
                roundNumber={room.roundNumber}
                showPoints={
                  reveal.showPoints &&
                  cardSlam.bothInitialRevealed &&
                  (mySeatPlayer.hand.length < 3 ||
                    cardSlam.thirdCardPhase === 'slamming' ||
                    cardSlam.thirdCardPhase === 'landed')
                }
                showPayouts={reveal.showPayouts}
              />
            </section>
            )}
          </div>
        </div>
      </main>

      <footer className="table-copyright">
        <button
          id="bottom-rules-btn"
          type="button"
          className="bottom-rules-btn"
          onClick={() => {
            soundEngine.playButtonClick();
            setShowRules(true);
          }}
        >
          📖 Game Rules · 遊戲規則 · 游戏规则
        </button>
        <span>© 2026 SCM. All rights reserved.</span>
      </footer>

      {throwMenuOpen && (
        <ThrowMenu
          targets={opponents.map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
          }))}
          initialTargetId={throwMenuTargetId}
          cooldownSec={throwCooldownSec}
          throwEffectsEnabled={throwEffectsEnabled}
          onEnableThrowEffects={onToggleThrowEffects}
          onThrow={handleEmitThrow}
          onClose={() => setThrowMenuOpen(false)}
        />
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {showMultiplierNotice && (
        <div
          className="multiplier-notice-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="multiplier-notice-title"
          data-testid="multiplier-notice-modal"
        >
          <div className="multiplier-notice-modal">
            <span className="multiplier-notice-modal__badge">
              ⚠ Multiplier Rule · 倍數提示
            </span>
            <h2 id="multiplier-notice-title" className="multiplier-notice-modal__title">
              Multipliers — Win &amp; Lose
            </h2>
            <p className="multiplier-notice-modal__body">
              Multipliers apply both ways — you can lose up to 3x your bet.
            </p>
            <p className="multiplier-notice-modal__zh">
              倍數贏同輸都適用 — 如果莊家以 2倍／3倍 牌型勝出，你最多會輸 3 倍注碼。
            </p>
            <button
              id="multiplier-notice-ok-btn"
              type="button"
              className="btn-gold multiplier-notice-modal__ok"
              onClick={handleAcknowledgeMultiplierNotice}
            >
              OK
            </button>
          </div>
        </div>
      )}

      {showSummary && (
        <GameSummaryModal
          players={room.players.map((p) => toSeatPlayer(p, p.id === mySocketId))}
          myId={mySocketId}
          roundNumber={room.roundNumber}
          startingBankroll={room.startingBankroll}
          roomCode={room.code}
          onStay={() => {
            soundEngine.playButtonClick();
            setShowSummary(false);
          }}
          onConfirmLeave={() => {
            setShowSummary(false);
            handleLeave();
          }}
        />
      )}

      <PrivateChatDrawer
        isOpen={Boolean(privateChat.activeTarget)}
        target={privateChat.activeTarget}
        participants={privateChat.otherParticipants}
        unreadCounts={privateChat.unreadCounts}
        mutedPlayers={privateChat.mutedPlayers}
        myPlayerId={mySocketId}
        myRole={me?.role ?? 'player'}
        phase={room.phase}
        messages={privateChat.activeMessages}
        isMuted={
          privateChat.activeTarget
            ? Boolean(privateChat.mutedPlayers[privateChat.activeTarget.id])
            : false
        }
        rateLimited={privateChat.rateLimited}
        errorText={privateChat.errorText}
        onSelectTarget={privateChat.openChat}
        onToggleMute={privateChat.toggleMute}
        onSend={privateChat.sendMessage}
        onClose={privateChat.closeChat}
      />
    </div>
  );
};
