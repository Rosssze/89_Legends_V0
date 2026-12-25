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
  MAX_BET,
  MIN_BET,
  clampBet,
  evaluateHand,
  formatMoney,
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
import { LoanModal } from './LoanModal';
import {
  BORROW_MAX_DEBT,
  BankruptGameOverModal,
  BorrowRepayModal,
} from './BorrowRepayModal';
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
    debt: mp.debt ?? 0,
    hasDebt: Boolean(mp.hasDebt),
  };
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
  const [showLoans, setShowLoans] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [biggestWin, setBiggestWin] = useState(0);
  const [borrowModal, setBorrowModal] = useState<{
    tab: 'borrow' | 'repay';
    autoTriggered: boolean;
  } | null>(null);
  const [borrowPopup, setBorrowPopup] = useState<{ id: number; amount: number } | null>(null);
  const [showBankruptGameOver, setShowBankruptGameOver] = useState(false);
  const autoBorrowRoundRef = useRef<number>(0);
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
  // Tracks celebrated room+round keys so duplicate broadcasts or reconnects never replay animations
  const celebratedRoundsRef = useRef<Set<string>>(new Set());
  // Tracks seen throw event IDs to prevent duplicate animations across reconnects/broadcasts
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionTimersRef = useRef<number[]>([]);
  const throwEffectsEnabledRef = useRef<boolean>(throwEffectsEnabled);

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
  const myHouseDebt = myPlayerRecord?.debt ?? 0;
  const myCashNow = myPlayerRecord?.score ?? 0;
  const myLastDelta = myPlayerRecord?.lastRoundDelta ?? 0;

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

  useEffect(() => {
    if (room.phase === 'showdown' && reveal.showPayouts && myLastDelta > 0) {
      const t = window.setTimeout(() => {
        setBiggestWin((prev) => Math.max(prev, myLastDelta));
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [room.phase, reveal.showPayouts, myLastDelta]);

  useEffect(() => {
    if (
      room.phase !== 'showdown' ||
      !reveal.showNextRound ||
      myCashNow >= MIN_BET ||
      autoBorrowRoundRef.current === room.roundNumber
    ) {
      return;
    }

    autoBorrowRoundRef.current = room.roundNumber;
    const t = window.setTimeout(() => {
      if (myHouseDebt >= BORROW_MAX_DEBT) {
        setBorrowModal(null);
        setShowBankruptGameOver(true);
      } else {
        setBorrowModal({ tab: 'borrow', autoTriggered: true });
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [room.phase, room.roundNumber, reveal.showNextRound, myCashNow, myHouseDebt]);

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
            const payload = buildVictoryPayload(
              seatPlayers,
              mySocketId,
              roundKey,
              true
            );
            if (payload) {
              setVictoryPayload(payload);
            } else {
              soundEngine.playShowdownCue(true);
            }
          }
        }
        return nextRoom;
      });
      if (nextRoom.phase !== 'showdown') {
        setVictoryPayload(null);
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
      </div>
    );
  }

  // ================= LIVE MULTIPLAYER TABLE =================
  const mySeatPlayer = me ? toSeatPlayer(me, true) : null;

  const myIncomingLoanRequests = (room.loanRequests ?? []).filter(
    (r) => r.lenderId === mySocketId,
  );

  return (
    <div className="casino-room">
      {myIncomingLoanRequests.length > 0 && (
        <div
          className="loan-consent-banner"
          role="alert"
          data-testid="loan-consent-banner"
        >
          <span className="loan-consent-banner__text">
            💸 <b>{myIncomingLoanRequests[0].borrowerName}</b> asks to borrow{' '}
            <b>${myIncomingLoanRequests[0].amount.toLocaleString()}</b> from you
          </span>
          <div className="loan-request-actions">
            <button
              type="button"
              className="loan-approve-btn"
              disabled={(me?.score ?? 0) < myIncomingLoanRequests[0].amount}
              onClick={() => {
                soundEngine.playButtonClick();
                getSocket().emit('respond_loan_request', {
                  requestId: myIncomingLoanRequests[0].id,
                  approve: true,
                });
              }}
            >
              ✓ Approve &amp; Lend
            </button>
            <button
              type="button"
              className="loan-decline-btn"
              onClick={() => {
                soundEngine.playButtonClick();
                getSocket().emit('respond_loan_request', {
                  requestId: myIncomingLoanRequests[0].id,
                  approve: false,
                });
              }}
            >
              ✕ Decline
            </button>
          </div>
        </div>
      )}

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

          <button
            id="loans-btn"
            type="button"
            className="btn-table-control header-loans-btn"
            onClick={() => {
              soundEngine.playButtonClick();
              setShowLoans(true);
            }}
          >
            <span aria-hidden="true">💳</span>
            <span className="btn-label">Loans</span>
            {(room.loans ?? []).some((l) => l.borrowerId === mySocketId && l.remaining > 0) && (
              <span className="header-loans-badge">
                $
                {(room.loans ?? [])
                  .filter((l) => l.borrowerId === mySocketId && l.remaining > 0)
                  .reduce((sum, l) => sum + l.remaining, 0)}
              </span>
            )}
          </button>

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
                        ? cardSlam.isHoldingSettlement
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

                  <div className="table-status" role="status" aria-live="polite">
                    {room.phase === 'showdown' && !reveal.showPayouts
                      ? reveal.showPoints
                        ? 'All hands revealed — counting points…'
                        : 'Revealing hands…'
                      : room.statusMessage}
                  </div>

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
                                className={`casino-chip casino-chip--${chip} ${
                                  me.bet === chip ? 'casino-chip--selected' : ''
                                }`}
                                onClick={() => {
                                  soundEngine.playChipClick();
                                  getSocket().emit('set_bet', { amount: chip });
                                }}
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
                              disabled={me.bet <= MIN_BET}
                              onClick={() => {
                                soundEngine.playChipClick();
                                getSocket().emit('set_bet', {
                                  amount: clampBet(me.bet - 5),
                                });
                              }}
                            >
                              −$5
                            </button>

                            <input
                              id="bet-slider"
                              type="range"
                              min={MIN_BET}
                              max={MAX_BET}
                              step={5}
                              value={me.bet}
                              onChange={(e) =>
                                getSocket().emit('set_bet', {
                                  amount: clampBet(Number(e.target.value)),
                                })
                              }
                              className="bet-slider"
                            />

                            <button
                              id="bet-plus-btn"
                              type="button"
                              className="bet-step-btn"
                              disabled={me.bet >= MAX_BET}
                              onClick={() => {
                                soundEngine.playChipClick();
                                getSocket().emit('set_bet', {
                                  amount: clampBet(me.bet + 5),
                                });
                              }}
                            >
                              +$5
                            </button>

                            <span className="bet-current-readout">
                              {formatMoney(me.bet)}
                            </span>
                          </div>
                        </>
                      )}

                      {betSecondsLeft !== null && !allBetsLocked && (
                        <div className="bet-timer-pill" data-testid="bet-timer-pill">
                          ⏱ {betSecondsLeft}s left to place bet (auto-$25 at 0s)
                        </div>
                      )}

                      <div className="action-bar">
                        {me.role === 'player' && (
                          <button
                            id="lock-bet-btn"
                            type="button"
                            className={
                              me.betLocked
                                ? 'btn-secondary btn-action'
                                : 'btn-gold btn-action'
                            }
                            onClick={() => {
                              soundEngine.playChipClick();
                              getSocket().emit('lock_bet', { amount: me.bet });
                            }}
                          >
                            {me.betLocked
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

                        {me.score < 0 && (
                          <button
                            id="borrow-money-btn"
                            type="button"
                            className="btn-action borrow-money-btn"
                            onClick={() => {
                              soundEngine.playButtonClick();
                              setShowLoans(true);
                            }}
                          >
                            💳 Borrow Money
                          </button>
                        )}

                        {me.score < MIN_BET && (
                          <button
                            id="topup-btn"
                            type="button"
                            className="btn-secondary btn-action"
                            onClick={() => {
                              soundEngine.playChipClick();
                              getSocket().emit('top_up');
                            }}
                          >
                            Top Up +$1,000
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

                      {reveal.showNextRound && me && me.score < 0 && (
                        <button
                          id="borrow-money-showdown-btn"
                          type="button"
                          className="btn-action borrow-money-btn"
                          onClick={() => {
                            soundEngine.playButtonClick();
                            setShowLoans(true);
                          }}
                        >
                          💳 Borrow Money
                        </button>
                      )}

                      {reveal.showNextRound && (
                        <>
                          <button
                            id="house-borrow-btn"
                            data-testid="house-borrow-btn"
                            type="button"
                            className="btn-action borrow-money-btn"
                            disabled={myHouseDebt >= BORROW_MAX_DEBT}
                            title={
                              myHouseDebt >= BORROW_MAX_DEBT
                                ? 'Debt cap ($5,000) reached'
                                : 'Borrow chips ($500–$5,000)'
                            }
                            onClick={() => {
                              soundEngine.playButtonClick();
                              setBorrowModal({ tab: 'borrow', autoTriggered: false });
                            }}
                          >
                            💰 Borrow · 借錢
                          </button>

                          {myHouseDebt > 0 && (
                            <button
                              id="house-repay-btn"
                              data-testid="house-repay-btn"
                              type="button"
                              className="btn-action repay-action-btn"
                              onClick={() => {
                                soundEngine.playButtonClick();
                                setBorrowModal({ tab: 'repay', autoTriggered: false });
                              }}
                            >
                              💸 Repay · 還錢
                            </button>
                          )}
                        </>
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

            {/* Multi-Level Winning Celebration (Levels 1–3) */}
            {victoryPayload && room.phase === 'showdown' && reveal.showPayouts && (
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
                {room.phase !== 'betting' &&
                  room.phase !== 'dealing' &&
                  mySeatPlayer.hand.length >= 2 &&
                  !cardSlam.bothInitialRevealed && (
                    <div className="throw-hint-pill" data-testid="throw-hint-pill">
                      <span>👆 Tap or swipe up to reveal! · 㩒或者向上甩開牌！</span>
                    </div>
                  )}

                {cardSlam.thirdCardPhase === 'pending' && (
                  <div className="throw-hint-pill" data-testid="throw-hint-pill">
                    <span>👆 Swipe up to throw! · 向上甩牌！</span>
                  </div>
                )}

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
                      const effectiveFaceUp =
                        isThrowable || isThirdHovering ? false : card.faceUp;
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
                          style={getPlayerFanStyle(index, mySeatPlayer.hand.length)}
                          {...(isThrowable ? cardSlam.getCardPointerHandlers(index) : {})}
                        >
                          <PlayingCard
                            card={{ ...card, faceUp: effectiveFaceUp }}
                            interactive={effectiveFaceUp}
                            selected={selectedCardId === card.id}
                            goldenShine={Boolean(
                              mySeatPlayer.revealed && myHandEval?.isNatural89
                            )}
                            slam={cardSlamStyle}
                            throwable={isThrowable}
                            throwHover={isThirdHovering}
                            dragOffsetY={
                              isThrowable && cardSlam.activeDragIndex === index
                                ? cardSlam.dragOffsetY
                                : 0
                            }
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

              <PlayerBadge
                player={mySeatPlayer}
                isActive={isMyTurn || room.phase === 'betting'}
                handEval={myHandEval}
                onOpenThrowMenu={() => handleOpenThrowMenu()}
                throwCooldownSec={throwCooldownSec}
                impactReaction={impactedTargets[mySeatPlayer.id] ?? null}
                winStreak={winStreaks[mySeatPlayer.id] ?? 0}
                roundNumber={room.roundNumber}
                debt={myHouseDebt}
                borrowPopup={borrowPopup}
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

      {showLoans && mySeatPlayer && (
        <LoanModal
          myId={mySeatPlayer.id}
          myName={mySeatPlayer.name}
          myScore={mySeatPlayer.score}
          players={room.players.map((p) => toSeatPlayer(p, p.id === mySocketId))}
          loans={room.loans ?? []}
          loanRequests={room.loanRequests ?? []}
          canTransact={room.phase === 'betting' || room.phase === 'showdown'}
          onBorrow={(lenderId, amount) => {
            soundEngine.playButtonClick();
            getSocket().emit('borrow_money', { lenderId, amount });
          }}
          onRepay={(loanId, amount) => {
            soundEngine.playButtonClick();
            getSocket().emit('repay_loan', { loanId, amount });
          }}
          onRespondRequest={(requestId, approve) => {
            soundEngine.playButtonClick();
            getSocket().emit('respond_loan_request', { requestId, approve });
          }}
          onClose={() => setShowLoans(false)}
        />
      )}

      {borrowModal && room.phase === 'showdown' && mySeatPlayer && (
        <BorrowRepayModal
          initialTab={borrowModal.tab}
          cash={mySeatPlayer.score}
          debt={myHouseDebt}
          autoTriggered={borrowModal.autoTriggered}
          onConfirmBorrow={(amount) => {
            getSocket().emit(
              'house_borrow',
              { amount },
              (res?: { ok: boolean }) => {
                if (res?.ok) {
                  soundEngine.playCoinCascade();
                  const popId = Date.now();
                  setBorrowPopup({ id: popId, amount });
                  const clearPop = window.setTimeout(() => {
                    setBorrowPopup((curr) => (curr?.id === popId ? null : curr));
                  }, 1400);
                  reactionTimersRef.current.push(clearPop);
                }
              },
            );
            setBorrowModal(null);
          }}
          onConfirmRepay={(amount, repayAll) => {
            soundEngine.playChipClick();
            getSocket().emit('house_repay', { amount, all: repayAll });
            setBorrowModal(null);
          }}
          onClose={() => setBorrowModal(null)}
        />
      )}

      {showBankruptGameOver && (
        <BankruptGameOverModal
          roundsPlayed={room.roundNumber}
          biggestWin={biggestWin}
          debt={myHouseDebt}
          onStartAgain={() => {
            soundEngine.playButtonClick();
            getSocket().emit('bankrupt_restart');
            setBiggestWin(0);
            setShowBankruptGameOver(false);
          }}
        />
      )}

      {showSummary && (
        <GameSummaryModal
          players={room.players.map((p) => toSeatPlayer(p, p.id === mySocketId))}
          myId={mySocketId}
          roundNumber={room.roundNumber}
          roomCode={room.code}
          loans={room.loans ?? []}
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
        onToggleMute={privateChat.toggleMute}
        onSend={privateChat.sendMessage}
        onClose={privateChat.closeChat}
      />
    </div>
  );
};
