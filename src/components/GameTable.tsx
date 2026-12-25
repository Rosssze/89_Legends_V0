import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CardData,
  GameConfig,
  LoanRecord,
  LoanRequest,
  ReactionEvent,
  ReactionKind,
  TableState,
} from '../types/game';
import {
  CHIP_PRESETS,
  DEFAULT_BET,
  MAX_BET,
  MIN_BET,
  beginDealingPhase,
  buildInitialDealOrder,
  clampBet,
  createBettingState,
  createInitialPlayers,
  dealCardToSeat,
  evaluateHand,
  finishInitialDeal,
  formatMoney,
  performDrawThirdCard,
  performStand,
  rotateBankerPlayers,
  shouldAiDrawThirdCard,
} from '../game/rules89';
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
  BANKRUPT_RESET_CASH,
  BORROW_MAX_DEBT,
  BORROW_MIN,
  BORROW_STEP,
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

interface GameTableProps {
  config: GameConfig;
  isMuted: boolean;
  onToggleMute: () => void;
  throwEffectsEnabled: boolean;
  onToggleThrowEffects: () => void;
  onReturnToWelcome: () => void;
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

export const GameTable: React.FC<GameTableProps> = ({
  config,
  isMuted,
  onToggleMute,
  throwEffectsEnabled,
  onToggleThrowEffects,
  onReturnToWelcome,
}) => {
  const [table, setTable] = useState<TableState>(() =>
    createBettingState(createInitialPlayers(config), 1, true)
  );
  const [dealSession, setDealSession] = useState(0);
  const [betSecondsLeft, setBetSecondsLeft] = useState(15);
  const [bankerPopoverOpen, setBankerPopoverOpen] = useState(false);
  const [audioPopoverOpen, setAudioPopoverOpen] = useState(false);
  const [aiBetsReady, setAiBetsReady] = useState(
    () => config.humanRole !== 'banker'
  );
  const [rotateBanker, setRotateBanker] = useState<boolean>(
    () => config.rotateBanker ?? false
  );
  const [bankerRoundsPerPlayer, setBankerRoundsPerPlayer] = useState<number>(
    () => Math.max(1, Math.min(10, config.bankerRoundsPerPlayer ?? 3))
  );
  const [bankerRoundCount, setBankerRoundCount] = useState<number>(1);
  const [showRules, setShowRules] = useState(false);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [soloLoanRequests, setSoloLoanRequests] = useState<LoanRequest[]>([]);
  const [showLoans, setShowLoans] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [houseDebt, setHouseDebt] = useState(0);
  const [biggestWin, setBiggestWin] = useState(0);
  const [borrowModal, setBorrowModal] = useState<{
    tab: 'borrow' | 'repay';
    autoTriggered: boolean;
  } | null>(null);
  const [borrowPopup, setBorrowPopup] = useState<{ id: number; amount: number } | null>(null);
  const [showBankruptGameOver, setShowBankruptGameOver] = useState(false);
  const autoBorrowRoundRef = useRef<number>(0);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [tableImpactKind, setTableImpactKind] = useState<ReactionKind | null>(null);
  const [tableSlamKind, setTableSlamKind] = useState<'normal' | 'dramatic' | null>(null);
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

  const timersRef = useRef<number[]>([]);
  const reactionTimersRef = useRef<number[]>([]);
  const lastShowdownRoundRef = useRef<number>(0);
  const bankerIndexRef = useRef<number>(table.bankerIndex);

  useEffect(() => {
    bankerIndexRef.current = table.bankerIndex;
  }, [table.bankerIndex]);

  const chatParticipants = useMemo(
    () =>
      table.players.map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        isBot: !p.isHuman,
      })),
    [table.players]
  );

  const privateChat = usePrivateChat({
    mode: 'solo',
    myPlayerId: table.players[0]?.id ?? 'human',
    myRole: table.players[0]?.role ?? 'player',
    phase: table.phase,
    participants: chatParticipants,
  });

  const clearScheduledTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    const timers = reactionTimersRef;
    return () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
    };
  }, []);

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

  const launchReaction = useCallback(
    (
      kind: ReactionKind,
      fromId: string,
      fromName: string,
      targetId: string,
      targetName: string,
      targetIsBottom: boolean
    ) => {
      if (!throwEffectsEnabled) return;
      soundEngine.playThrowReaction(kind);
      const durationMs = THROW_DURATION_MS[kind];
      const impactMs = THROW_IMPACT_MS[kind];
      const coords = measureThrowCoordinates(fromId, targetId, targetIsBottom);
      const ev: ReactionEvent = {
        id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind,
        fromId,
        fromName,
        targetId,
        targetName,
        targetIsBottom,
        durationMs,
        coords,
      };
      setReactions((prev) => [...prev.slice(-5), ev]);

      const impactTimer = window.setTimeout(() => {
        setTableImpactKind(kind);
        setImpactedTargets((prev) => ({ ...prev, [targetId]: kind }));
        const clearShake = window.setTimeout(() => {
          setTableImpactKind((curr) => (curr === kind ? null : curr));
        }, 580);
        const clearSeat = window.setTimeout(() => {
          setImpactedTargets((prev) => {
            if (prev[targetId] !== kind) return prev;
            const next = { ...prev };
            delete next[targetId];
            return next;
          });
        }, Math.max(850, durationMs - impactMs));
        reactionTimersRef.current.push(clearShake, clearSeat);
      }, impactMs);

      const removeTimer = window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== ev.id));
      }, durationMs + 140);
      reactionTimersRef.current.push(impactTimer, removeTimer);
    },
    [throwEffectsEnabled]
  );

  const handleHumanThrow = useCallback(
    (kind: ReactionKind, targetId: string) => {
      if (!throwEffectsEnabled) return;
      const now = Date.now();
      if (now < throwCooldownUntil) return;

      const sender = table.players[0];
      const target = table.players.find((p) => p.id === targetId);
      if (!sender || !target || target.id === sender.id) return;

      setCooldownNowMs(now);
      setThrowCooldownUntil(now + THROW_COOLDOWN_MS);
      launchReaction(kind, sender.id, sender.name, target.id, target.name, false);
    },
    [throwEffectsEnabled, throwCooldownUntil, table.players, launchReaction]
  );

  const handleOpenThrowMenu = useCallback((targetId?: string) => {
    soundEngine.playButtonClick();
    setThrowMenuTargetId(targetId ?? null);
    setThrowMenuOpen(true);
  }, []);

  // When the human IS the Banker and instant-opens in Solo mode, 1 AI player
  // playfully throws 1 single chosen object (never throwing all 3 at once).
  // When the human is a Player, nothing auto-throws — the player picks 1 item.
  useEffect(() => {
    if (
      !throwEffectsEnabled ||
      table.phase !== 'showdown' ||
      !table.bankerInstantOpened
    ) {
      return;
    }
    const banker = table.players[table.bankerIndex];
    if (!banker || !banker.isHuman) return;

    const firstAiPlayer = table.players.find(
      (p) => !p.isHuman && p.role !== 'banker'
    );
    if (!firstAiPlayer) return;

    const kinds: ReactionKind[] = ['cake', 'poop', 'banana'];
    const t = window.setTimeout(() => {
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      launchReaction(
        kind,
        firstAiPlayer.id,
        firstAiPlayer.name,
        banker.id,
        banker.name,
        true
      );
    }, 650);
    timersRef.current.push(t);
  }, [
    throwEffectsEnabled,
    table.phase,
    table.bankerInstantOpened,
    table.bankerIndex,
    table.players,
    launchReaction,
  ]);

  /**
   * 10-second betting countdown in Solo mode:
   * - If human is Player: auto-places $25 and starts dealing if 10s expires.
   * - If human is Banker: AI players finish placing bets (~1.2s) before Banker can Deal.
   */
  const currentHumanRole = table.players[0]?.role ?? config.humanRole;
  const isAnyModalOpen =
    showRules ||
    showLoans ||
    showSummary ||
    Boolean(borrowModal) ||
    showBankruptGameOver ||
    throwMenuOpen ||
    bankerPopoverOpen ||
    audioPopoverOpen;

  useEffect(() => {
    if (table.phase !== 'betting') return;

    if (currentHumanRole === 'banker') {
      const readyTimer = window.setTimeout(() => {
        setAiBetsReady(true);
      }, 1100);
      return () => window.clearTimeout(readyTimer);
    }

    if (isAnyModalOpen) return;

    const interval = window.setInterval(() => {
      setBetSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          // Keep the player's previously set bet and start dealing when 15 seconds run out
          soundEngine.playChipClick();
          setTable((curr) => {
            if (curr.phase !== 'betting') return curr;
            const currentHuman = curr.players[0];
            const keptBet = clampBet(currentHuman?.bet || DEFAULT_BET);
            const withKeptBet: TableState = {
              ...curr,
              players: curr.players.map((p, idx) =>
                idx === 0 ? { ...p, bet: keptBet } : p
              ),
            };
            return {
              ...beginDealingPhase(withKeptBet),
              statusMessage: `Time's up! Bet ${formatMoney(keptBet)} locked — dealing cards…`,
            };
          });
          setDealSession((s) => s + 1);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [table.phase, table.roundNumber, currentHumanRole, isAnyModalOpen]);

  /**
   * Animated 2-pass dealing sequence triggered whenever the user clicks "Deal Cards".
   */
  useEffect(() => {
    if (dealSession === 0) return;

    clearScheduledTimers();
    soundEngine.playShuffle();

    const totalPlayers = Math.max(2, Math.min(10, config.totalPlayers));
    const bankerIndex = bankerIndexRef.current;
    const dealOrder = buildInitialDealOrder(totalPlayers, bankerIndex);

    const initialDelayMs = 220;
    const stepIntervalMs = totalPlayers <= 6 ? 105 : 90;

    dealOrder.forEach((seatIdx, step) => {
      const timerId = window.setTimeout(() => {
        soundEngine.playCardDeal();
        setTable((prev) => dealCardToSeat(prev, seatIdx).nextState);
      }, initialDelayMs + step * stepIntervalMs);

      timersRef.current.push(timerId);
    });

    const finishTimerId = window.setTimeout(() => {
      setTable((prev) => finishInitialDeal(prev));
    }, initialDelayMs + dealOrder.length * stepIntervalMs + 240);

    timersRef.current.push(finishTimerId);

    return () => clearScheduledTimers();
  }, [dealSession, config.totalPlayers, clearScheduledTimers]);

  /**
   * Runs AI player & AI banker 3rd-card decisions step by step.
   */
  useEffect(() => {
    if (table.phase !== 'player_turns' && table.phase !== 'banker_turn') {
      return;
    }
    if (table.activePlayerIndex === null) return;

    const activeSeat = table.players[table.activePlayerIndex];
    if (!activeSeat || activeSeat.isHuman || activeSeat.turnDone) return;

    const activeIndex = table.activePlayerIndex;
    const delayMs = table.players.length <= 5 ? 600 : 400;

    const aiTimer = window.setTimeout(() => {
      const shouldDraw = shouldAiDrawThirdCard(
        activeSeat.hand,
        activeSeat.role === 'banker'
      );

      if (shouldDraw) {
        soundEngine.playCardDeal();
        setTable((prev) => performDrawThirdCard(prev, activeIndex));
      } else {
        soundEngine.playButtonClick();
        setTable((prev) => performStand(prev, activeIndex));
      }
    }, delayMs);

    return () => window.clearTimeout(aiTimer);
  }, [table.phase, table.activePlayerIndex, table.players]);

  const triggerSlamShake = useCallback((kind: 'normal' | 'dramatic') => {
    setTableSlamKind(kind);
    const clearT = window.setTimeout(() => {
      setTableSlamKind((curr) => (curr === kind ? null : curr));
    }, kind === 'dramatic' ? 180 : 120);
    timersRef.current.push(clearT);
  }, []);

  const opponents = table.players.slice(1);
  const humanHand = table.players[0]?.hand ?? [];
  const cardSlam = usePlayerCardSlam(
    table.phase,
    table.roundNumber,
    humanHand,
    triggerSlamShake,
  );
  const reveal = useSettlementReveal(
    table.phase,
    table.roundNumber,
    opponents,
    humanHand,
    cardSlam.isHoldingSettlement,
    triggerSlamShake,
  );

  /**
   * Plays showdown audio once per completed round and triggers multi-level victory celebration
   * only after card flips, slams, and points have been revealed.
   */
  useEffect(() => {
    if (
      table.phase === 'showdown' &&
      reveal.showPayouts &&
      lastShowdownRoundRef.current !== table.roundNumber
    ) {
      lastShowdownRoundRef.current = table.roundNumber;
      const humanDelta = table.players[0]?.lastRoundDelta ?? 0;
      const payload = buildVictoryPayload(
        table.players,
        table.players[0]?.id ?? 'human',
        `solo-r${table.roundNumber}`,
        false
      );

      if (payload) {
        const startT = window.setTimeout(() => setVictoryPayload(payload), 60);
        timersRef.current.push(startT);
      } else {
        soundEngine.playShowdownCue(humanDelta >= 0);
      }

      if (humanDelta > 0) {
        const winT = window.setTimeout(() => {
          setBiggestWin((prev) => Math.max(prev, humanDelta));
        }, 0);
        timersRef.current.push(winT);
      }
    }
  }, [table.phase, table.roundNumber, table.players, reveal.showPayouts]);

  /**
   * Auto-popup Borrow panel (or friendly Game Over screen if debt is already at $5,000 cap)
   * between rounds when the player's cash drops below the minimum bet.
   */
  const humanScoreNow = table.players[0]?.score ?? 0;
  useEffect(() => {
    if (
      table.phase !== 'showdown' ||
      !reveal.showNextRound ||
      humanScoreNow >= MIN_BET ||
      autoBorrowRoundRef.current === table.roundNumber
    ) {
      return;
    }

    autoBorrowRoundRef.current = table.roundNumber;
    const t = window.setTimeout(() => {
      if (houseDebt >= BORROW_MAX_DEBT) {
        setBorrowModal(null);
        setShowBankruptGameOver(true);
      } else {
        setBorrowModal({ tab: 'borrow', autoTriggered: true });
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [table.phase, table.roundNumber, reveal.showNextRound, humanScoreNow, houseDebt]);

  const handleSetBet = (amount: number) => {
    if (table.phase !== 'betting') return;
    const clamped = clampBet(amount);
    soundEngine.playChipClick();
    setTable((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) =>
        idx === 0 ? { ...p, bet: clamped } : p
      ),
    }));
  };

  const handleDealCards = () => {
    if (table.phase !== 'betting') return;
    if (currentHumanRole === 'banker' && !aiBetsReady) return;
    soundEngine.playButtonClick();
    lastShowdownRoundRef.current = 0;
    setTable((prev) => beginDealingPhase(prev));
    setDealSession((prev) => prev + 1);
  };

  const handleTopUp = () => {
    soundEngine.playChipClick();
    setTable((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) =>
        idx === 0 ? { ...p, score: p.score + 1000 } : p
      ),
    }));
  };

  const triggerActionLock = () => {
    setIsActionLock(true);
    const t = window.setTimeout(() => setIsActionLock(false), 320);
    timersRef.current.push(t);
  };

  const handleDrawThirdCard = () => {
    if (table.activePlayerIndex !== 0 || isActionLock) return;
    triggerActionLock();
    soundEngine.playCardDeal();
    setTable((prev) => performDrawThirdCard(prev, 0));
  };

  const handleStand = () => {
    if (table.activePlayerIndex !== 0 || isActionLock) return;
    triggerActionLock();
    soundEngine.playButtonClick();
    setTable((prev) => performStand(prev, 0));
  };

  const handleNextRound = () => {
    soundEngine.playButtonClick();
    clearScheduledTimers();
    lastShowdownRoundRef.current = 0;
    setSelectedCardId(null);
    setIsActionLock(false);
    setVictoryPayload(null);
    setBetSecondsLeft(15);

    const shouldRotate =
      rotateBanker && bankerRoundCount >= bankerRoundsPerPlayer;

    if (shouldRotate) {
      setBankerRoundCount(1);
    } else if (rotateBanker) {
      setBankerRoundCount((c) => c + 1);
    } else {
      setBankerRoundCount(1);
    }

    const predictedHumanRole = shouldRotate
      ? rotateBankerPlayers(table.players, table.bankerIndex).players[0]?.role
      : currentHumanRole;
    setAiBetsReady(predictedHumanRole !== 'banker');

    setTable((prev) => {
      if (shouldRotate) {
        const { players: rotatedPlayers, nextBankerIndex } =
          rotateBankerPlayers(prev.players, prev.bankerIndex);
        const nextState = createBettingState(
          rotatedPlayers,
          prev.roundNumber + 1,
          false
        );
        const nextBankerName = rotatedPlayers[nextBankerIndex]?.name ?? 'Banker';
        return {
          ...nextState,
          statusMessage: `Round ${prev.roundNumber + 1} — New Banker: ${nextBankerName} (1/${bankerRoundsPerPlayer})!`,
        };
      }
      return createBettingState(prev.players, prev.roundNumber + 1, false);
    });
  };

  const handleRestartGame = () => {
    soundEngine.playButtonClick();
    clearScheduledTimers();
    lastShowdownRoundRef.current = 0;
    setDealSession(0);
    setSelectedCardId(null);
    setIsActionLock(false);
    setVictoryPayload(null);
    setBetSecondsLeft(15);
    setBankerRoundCount(1);
    setLoans([]);
    setHouseDebt(0);
    setBiggestWin(0);
    setBorrowModal(null);
    setShowBankruptGameOver(false);
    privateChat.clearAllChats();
    autoBorrowRoundRef.current = 0;
    setAiBetsReady(config.humanRole !== 'banker');
    setTable(createBettingState(createInitialPlayers(config), 1, true));
  };

  const handleConfirmHouseBorrow = (amount: number) => {
    if (table.phase !== 'showdown') return;
    const remainingCap = Math.max(0, BORROW_MAX_DEBT - houseDebt);
    if (
      amount < BORROW_MIN ||
      amount > remainingCap ||
      amount % BORROW_STEP !== 0
    ) {
      return;
    }

    soundEngine.playCoinCascade();
    setHouseDebt((d) => d + amount);
    setTable((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) =>
        idx === 0 ? { ...p, score: p.score + amount } : p
      ),
    }));
    const popId = Date.now();
    setBorrowPopup({ id: popId, amount });
    const clearPop = window.setTimeout(() => {
      setBorrowPopup((curr) => (curr?.id === popId ? null : curr));
    }, 1400);
    timersRef.current.push(clearPop);
    setBorrowModal(null);
  };

  const handleConfirmHouseRepay = (amount: number, repayAll: boolean) => {
    if (table.phase !== 'showdown') return;
    const currentCash = table.players[0]?.score ?? 0;
    const maxRepay = Math.max(0, Math.min(currentCash, houseDebt));
    if (maxRepay <= 0) return;

    const actualRepay = repayAll
      ? maxRepay
      : Math.min(maxRepay, Math.max(BORROW_STEP, Math.round(amount / BORROW_STEP) * BORROW_STEP));
    if (actualRepay <= 0 || actualRepay > maxRepay) return;

    soundEngine.playChipClick();
    setHouseDebt((d) => Math.max(0, d - actualRepay));
    setTable((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) =>
        idx === 0 ? { ...p, score: p.score - actualRepay } : p
      ),
    }));
    setBorrowModal(null);
  };

  const handleBankruptStartAgain = () => {
    soundEngine.playButtonClick();
    clearScheduledTimers();
    lastShowdownRoundRef.current = 0;
    autoBorrowRoundRef.current = 0;
    setDealSession(0);
    setSelectedCardId(null);
    setIsActionLock(false);
    setVictoryPayload(null);
    setBetSecondsLeft(15);
    setBankerRoundCount(1);
    setLoans([]);
    setHouseDebt(0);
    setBiggestWin(0);
    setBorrowModal(null);
    setShowBankruptGameOver(false);
    setAiBetsReady(config.humanRole !== 'banker');
    const freshPlayers = createInitialPlayers(config).map((p, idx) =>
      idx === 0 ? { ...p, score: BANKRUPT_RESET_CASH } : p
    );
    setTable(createBettingState(freshPlayers, 1, false));
  };

  const handleBorrowMoney = (lenderId: string, amount: number) => {
    if (table.phase !== 'betting' && table.phase !== 'showdown') return;
    const borrower = table.players[0];
    const lender = table.players.find((p) => p.id === lenderId && p.id !== borrower?.id);
    if (!borrower || !lender || borrower.score >= 0) return;

    const rounded = Math.round(amount / 5) * 5;
    if (rounded < 5 || rounded > lender.score) return;

    soundEngine.playButtonClick();

    const reqId = `solo-lreq-${Date.now()}`;
    setSoloLoanRequests((prev) => [
      ...prev.filter((r) => !(r.borrowerId === borrower.id && r.lenderId === lender.id)),
      {
        id: reqId,
        borrowerId: borrower.id,
        borrowerName: borrower.name,
        lenderId: lender.id,
        lenderName: lender.name,
        amount: rounded,
        createdAt: Date.now(),
      },
    ]);

    setTable((prev) => ({
      ...prev,
      statusMessage: `Asking ${lender.name} to lend ${formatMoney(rounded)}…`,
    }));

    const t = window.setTimeout(() => {
      setSoloLoanRequests((prev) => prev.filter((r) => r.id !== reqId));

      setTable((prev) => {
        const currLender = prev.players.find((p) => p.id === lender.id);
        const currBorrower = prev.players[0];
        if (!currLender || !currBorrower || currBorrower.score >= 0 || currLender.score < rounded) {
          return {
            ...prev,
            statusMessage: `${lender.name} declined the loan request.`,
          };
        }
        return {
          ...prev,
          players: prev.players.map((p) => {
            if (p.id === currBorrower.id) return { ...p, score: p.score + rounded };
            if (p.id === currLender.id) return { ...p, score: p.score - rounded };
            return p;
          }),
          statusMessage: `${lender.name} agreed to lend ${formatMoney(rounded)} to ${currBorrower.name}!`,
        };
      });

      setLoans((prev) => {
        const existing = prev.find(
          (l) => l.borrowerId === borrower.id && l.lenderId === lender.id && l.remaining > 0
        );
        if (existing) {
          return prev.map((l) =>
            l.id === existing.id
              ? {
                  ...l,
                  amount: l.amount + rounded,
                  remaining: l.remaining + rounded,
                }
              : l
          );
        }
        return [
          ...prev,
          {
            id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            borrowerId: borrower.id,
            borrowerName: borrower.name,
            lenderId: lender.id,
            lenderName: lender.name,
            amount: rounded,
            remaining: rounded,
            createdAt: Date.now(),
          },
        ];
      });
    }, 550);
    timersRef.current.push(t);
  };

  const handleRepayLoan = (loanId: string, amount?: number) => {
    if (table.phase !== 'betting' && table.phase !== 'showdown') return;
    const borrower = table.players[0];
    const targetLoan = loans.find((l) => l.id === loanId && l.borrowerId === borrower?.id);
    if (!borrower || !targetLoan) return;

    const requested =
      amount !== undefined ? Math.round(amount / 5) * 5 : targetLoan.remaining;
    const repayAmount = Math.min(targetLoan.remaining, Math.max(5, requested));
    if (repayAmount <= 0 || borrower.score < repayAmount) return;

    soundEngine.playButtonClick();

    setTable((prev) => ({
      ...prev,
      players: prev.players.map((p) => {
        if (p.id === borrower.id) return { ...p, score: p.score - repayAmount };
        if (p.id === targetLoan.lenderId) return { ...p, score: p.score + repayAmount };
        return p;
      }),
      statusMessage: `${borrower.name} paid back ${formatMoney(repayAmount)} to ${targetLoan.lenderName}!`,
    }));

    setLoans((prev) =>
      prev
        .map((l) =>
          l.id === loanId ? { ...l, remaining: l.remaining - repayAmount } : l
        )
        .filter((l) => l.remaining > 0)
    );
  };

  const humanPlayer = table.players[0];
  const densityTier = getOpponentDensityTier(opponents.length);
  const isCompactOpponents = opponents.length >= 4;

  const isHumanTurn =
    (table.phase === 'player_turns' || table.phase === 'banker_turn') &&
    table.activePlayerIndex === 0;

  const humanHandEval = useMemo(() => {
    if (!humanPlayer || humanPlayer.hand.length < 2) return null;
    return evaluateHand(humanPlayer.hand);
  }, [humanPlayer]);

  const canHumanDraw =
    isHumanTurn &&
    cardSlam.bothInitialRevealed &&
    table.deck.length > 0 &&
    !(humanHandEval?.mustRevealImmediately ?? false);

  const totalTableAction = useMemo(
    () => table.players.reduce((sum, p) => sum + p.bet, 0),
    [table.players]
  );

  const winStreaks = useWinStreaks(table.roundNumber, table.phase, table.players);

  const natural9PlayerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of table.players) {
      if (p.revealed && p.hand.length === 2) {
        const ev = evaluateHand(p.hand);
        if (ev.isNatural89 && ev.points === 9) {
          ids.add(p.id);
        }
      }
    }
    return ids;
  }, [table.players]);

  return (
    <div className="casino-room">
      {/* Top Bar Controls */}
      <header className="table-header">
        <div className="table-header__brand">
          <img
            src="/logo-89-legends.png"
            alt="89 Legends logo"
            className="table-header__logo-img"
          />
          <span className="table-header__logo">89 Legends</span>
          <span className="table-header__meta">
            Round {table.roundNumber} · {table.players.length} Players
          </span>
        </div>

        <nav className="table-header__actions" aria-label="Game controls">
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
            <span>Loans</span>
            {loans.some((l) => l.borrowerId === humanPlayer.id && l.remaining > 0) && (
              <span className="header-loans-badge">
                $
                {loans
                  .filter((l) => l.borrowerId === humanPlayer.id && l.remaining > 0)
                  .reduce((sum, l) => sum + l.remaining, 0)}
              </span>
            )}
          </button>

          <BankerRotationControl
            rotateBanker={rotateBanker}
            roundsPerPlayer={bankerRoundsPerPlayer}
            currentBankerRound={bankerRoundCount}
            currentBankerName={
              table.players[table.bankerIndex]?.name ?? 'Banker'
            }
            canEdit={true}
            onChange={(enabled, rounds) => {
              setRotateBanker(enabled);
              setBankerRoundsPerPlayer(rounds);
            }}
            onOpenChange={setBankerPopoverOpen}
          />

          <AudioControls
            isMuted={isMuted}
            onToggleMute={onToggleMute}
            throwEffectsEnabled={throwEffectsEnabled}
            onToggleThrowEffects={onToggleThrowEffects}
            onOpenChange={setAudioPopoverOpen}
            onPreviewVictory={(level) => {
              const sampleCards: CardData[] =
                level === 3
                  ? [
                      { id: 'pv-k-spades', rank: 'K', suit: 'spades', faceUp: true },
                      { id: 'pv-q-hearts', rank: 'Q', suit: 'hearts', faceUp: true },
                    ]
                  : level === 2
                    ? [
                        { id: 'pv-9-hearts', rank: '9', suit: 'hearts', faceUp: true },
                        { id: 'pv-k-hearts', rank: 'K', suit: 'hearts', faceUp: true },
                      ]
                    : [
                        { id: 'pv-5-diamonds', rank: '5', suit: 'diamonds', faceUp: true },
                        { id: 'pv-2-clubs', rank: '2', suit: 'clubs', faceUp: true },
                      ];
              const sampleDelta = level === 3 ? 300 : level === 2 ? 200 : 100;
              setVictoryPayload({
                roundKey: `preview-l${level}-${Date.now()}`,
                level,
                winnerId: humanPlayer.id,
                winnerName: humanPlayer.name,
                isViewerWinner: true,
                delta: sampleDelta,
                finalScore: humanPlayer.score + sampleDelta,
                startingScore: humanPlayer.score,
                handLabel:
                  level === 3
                    ? 'Two Face · 3× Showcase'
                    : level === 2
                      ? 'Natural 9 · 2× Suit'
                      : '7 pts',
                multiplier: level === 3 ? 3 : level === 2 ? 2 : 1,
                isNatural89: level === 2,
                resultNote: null,
                winningCards: sampleCards,
              });
            }}
          />

          <button
            id="restart-game-btn"
            type="button"
            className="btn-table-control"
            onClick={handleRestartGame}
          >
            <span aria-hidden="true">↻</span>
            <span>Restart Game</span>
          </button>

          <button
            id="back-to-menu-btn"
            type="button"
            className="btn-table-control"
            onClick={() => {
              soundEngine.playButtonClick();
              setShowSummary(true);
            }}
          >
            <span>Menu</span>
          </button>
        </nav>
      </header>

      {/* Luxury Casino Table Frame */}
      <main className="table-frame">
        <div className="table-bumper">
          <div
            className={`table-felt table-felt--${densityTier} ${
              tableImpactKind ? `table-felt--impact-${tableImpactKind}` : ''
            } ${tableSlamKind ? `table-felt--slam-${tableSlamKind}` : ''}`}
          >
            {/* Brass Pinstripe & Debossed Watermark */}
            <div className="table-felt__inlay" aria-hidden="true">
              <span className="table-felt__watermark">89</span>
            </div>

            <TableAtmosphere />

            {/* Opponents Arc / Grid (1 to 9 other players) */}
            <section
              className={`opponents-grid opponents-grid--${densityTier}`}
              aria-label="Other players"
            >
              {opponents.map((seat, idx) => {
                const actualIndex = idx + 1;
                const otherHasNat9 =
                  natural9PlayerIds.size > 0 &&
                  Array.from(natural9PlayerIds).some((id) => id !== seat.id);
                const isSeatFlipped =
                  table.phase === 'showdown' &&
                  !cardSlam.isHoldingSettlement &&
                  (reveal.stage !== 'flipping' || reveal.flippedSeatIds.has(seat.id));
                return (
                  <OpponentSeat
                    key={seat.id}
                    player={seat}
                    isActive={table.activePlayerIndex === actualIndex}
                    compact={isCompactOpponents}
                    onOpenThrowMenu={handleOpenThrowMenu}
                    onOpenChat={privateChat.openChat}
                    canChat={privateChat.canChatWith(seat.role)}
                    unreadChatCount={privateChat.unreadCounts[seat.id] ?? 0}
                    isChatMuted={Boolean(privateChat.mutedPlayers[seat.id])}
                    impactReaction={impactedTargets[seat.id] ?? null}
                    winStreak={winStreaks[seat.id] ?? 0}
                    roundNumber={table.roundNumber}
                    otherPlayerHasNatural9={otherHasNat9}
                    cardsFaceUpOverride={
                      table.phase === 'showdown'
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

            {/* Center Arena: 3D Deck + Status + Betting / Decision Controls */}
            <section className="center-arena" aria-label="Deck and table controls">
              <div className="deck-row">
                <button
                  id="draw-deck-btn"
                  type="button"
                  className={`deck-stack ${
                    canHumanDraw ? 'deck-stack--prompt' : ''
                  }`}
                  onClick={handleDrawThirdCard}
                  disabled={!canHumanDraw}
                  aria-label={`Deck with ${table.deck.length} cards remaining`}
                  title={
                    canHumanDraw
                      ? 'Click to draw your 3rd card'
                      : `${table.deck.length} cards remaining in deck`
                  }
                >
                  {table.deck.length > 10 && (
                    <div className="deck-stack__layer deck-stack__layer--3" />
                  )}
                  {table.deck.length > 3 && (
                    <div className="deck-stack__layer deck-stack__layer--2" />
                  )}
                  <div className="deck-stack__top">
                    <PlayingCard card={DECK_PREVIEW_CARD} />
                  </div>
                </button>

                <div className="center-hud">
                  <span className="arena-caption">
                    Deck · {table.deck.length} left · Table Bets{' '}
                    {formatMoney(totalTableAction)}
                  </span>

                  <div className="table-status" role="status" aria-live="polite">
                    {table.phase === 'showdown' && !reveal.showPayouts
                      ? reveal.showPoints
                        ? 'All hands revealed — counting points…'
                        : 'Revealing hands…'
                      : table.statusMessage}
                  </div>

                  {/* Pre-Round Betting Panel ($5 – $500) */}
                  {table.phase === 'betting' && (
                    <div className="betting-panel" data-testid="betting-panel">
                      {humanPlayer.role === 'player' && (
                        <>
                          <div className="chip-rack" role="group" aria-label="Quick bet chips">
                            {CHIP_PRESETS.map((chip) => (
                              <button
                                key={chip}
                                id={`chip-${chip}`}
                                type="button"
                                className={`casino-chip casino-chip--${chip} ${
                                  humanPlayer.bet === chip
                                    ? 'casino-chip--selected'
                                    : ''
                                }`}
                                onClick={() => handleSetBet(chip)}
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
                              onClick={() => handleSetBet(humanPlayer.bet - 5)}
                              disabled={humanPlayer.bet <= MIN_BET}
                              aria-label="Decrease bet by $5"
                            >
                              −$5
                            </button>

                            <input
                              id="bet-slider"
                              type="range"
                              min={MIN_BET}
                              max={MAX_BET}
                              step={5}
                              value={humanPlayer.bet}
                              onChange={(e) =>
                                handleSetBet(Number(e.target.value))
                              }
                              className="bet-slider"
                              aria-label="Bet amount from $5 to $500"
                            />

                            <button
                              id="bet-plus-btn"
                              type="button"
                              className="bet-step-btn"
                              onClick={() => handleSetBet(humanPlayer.bet + 5)}
                              disabled={humanPlayer.bet >= MAX_BET}
                              aria-label="Increase bet by $5"
                            >
                              +$5
                            </button>

                            <span
                              className="bet-current-readout"
                              data-testid="current-bet-readout"
                            >
                              {formatMoney(humanPlayer.bet)}
                            </span>
                          </div>
                        </>
                      )}

                      {humanPlayer.role === 'player' && (
                        <div className="bet-timer-pill" data-testid="bet-timer-pill">
                          ⏱ {betSecondsLeft}s left to place bet
                          {isAnyModalOpen
                            ? ' (paused)'
                            : ` (locks ${formatMoney(humanPlayer.bet)} at 0s)`}
                        </div>
                      )}

                      <div className="action-bar">
                        <button
                          id="deal-cards-btn"
                          type="button"
                          className="btn-gold btn-action"
                          disabled={
                            humanPlayer.role === 'banker' && !aiBetsReady
                          }
                          onClick={handleDealCards}
                        >
                          {humanPlayer.role === 'player'
                            ? `Deal Cards (${formatMoney(humanPlayer.bet)})`
                            : aiBetsReady
                              ? 'Deal Cards'
                              : 'Waiting for players to bet…'}
                        </button>

                        {humanPlayer.score < 0 && (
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

                        {humanPlayer.score < MIN_BET && (
                          <button
                            id="topup-btn"
                            type="button"
                            className="btn-secondary btn-action"
                            onClick={handleTopUp}
                          >
                            Top Up +$1,000
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Turn & Showdown Action Buttons */}
                  {table.phase !== 'betting' && (
                    <div className="action-bar">
                      {isHumanTurn && cardSlam.bothInitialRevealed && (
                        <>
                          {canHumanDraw && (
                            <button
                              id="draw-card-btn"
                              type="button"
                              className="btn-gold btn-action"
                              disabled={isActionLock}
                              onClick={handleDrawThirdCard}
                            >
                              Draw 3rd Card
                            </button>
                          )}
                          <button
                            id="stand-btn"
                            type="button"
                            className={
                              canHumanDraw
                                ? 'btn-secondary btn-action'
                                : 'btn-gold btn-action'
                            }
                            disabled={isActionLock}
                            onClick={handleStand}
                          >
                            {humanPlayer.role === 'banker'
                              ? 'Open Cards'
                              : 'Stand'}
                          </button>
                        </>
                      )}

                      {reveal.showNextRound &&
                        table.bankerInstantOpened &&
                        humanPlayer.role !== 'banker' && (
                          <ReactionBar
                            bankerName={
                              table.players[table.bankerIndex]?.name || 'Banker'
                            }
                            cooldownSec={throwCooldownSec}
                            disabled={!throwEffectsEnabled}
                            onThrow={(kind) => {
                              const banker = table.players[table.bankerIndex];
                              if (banker) handleHumanThrow(kind, banker.id);
                            }}
                          />
                        )}

                      {reveal.showNextRound && humanPlayer.score < 0 && (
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
                            disabled={houseDebt >= BORROW_MAX_DEBT}
                            title={
                              houseDebt >= BORROW_MAX_DEBT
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

                          {houseDebt > 0 && (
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

                          <button
                            id="next-round-btn"
                            type="button"
                            className="btn-gold btn-action"
                            onClick={() => {
                              setVictoryPayload(null);
                              handleNextRound();
                            }}
                          >
                            Next Round →
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Multi-Level Winning Celebration (Levels 1–3) */}
            {victoryPayload && (
              <VictoryCelebration
                key={victoryPayload.roundKey}
                payload={victoryPayload}
                onContinue={() => setVictoryPayload(null)}
              />
            )}

            {/* 3D Flying Banana / Cake / Poo Overlay */}
            {throwEffectsEnabled && <ReactionOverlay reactions={reactions} />}

            {/* Human Player Area (Bottom) */}
            <section className="seat-zone seat-zone--player" aria-label="Your seat">
              {table.phase !== 'betting' &&
                table.phase !== 'dealing' &&
                humanPlayer.hand.length >= 2 &&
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
                {humanPlayer.hand.length > 0 ? (
                  humanPlayer.hand.map((card, index) => {
                    const isInitialPending =
                      index < 2 &&
                      table.phase !== 'betting' &&
                      table.phase !== 'dealing' &&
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
                        style={getPlayerFanStyle(index, humanPlayer.hand.length)}
                        {...(isThrowable ? cardSlam.getCardPointerHandlers(index) : {})}
                      >
                        <PlayingCard
                          card={{ ...card, faceUp: effectiveFaceUp }}
                          interactive={effectiveFaceUp}
                          selected={selectedCardId === card.id}
                          goldenShine={Boolean(
                            humanPlayer.revealed && humanHandEval?.isNatural89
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
                    {humanPlayer.role === 'player'
                      ? `Wager: ${formatMoney(humanPlayer.bet)} ($5–$500)`
                      : `Banker Seat · Covering ${formatMoney(totalTableAction)}`}
                  </div>
                )}
              </div>

              <PlayerBadge
                player={humanPlayer}
                isActive={isHumanTurn || table.phase === 'betting'}
                handEval={humanHandEval}
                onOpenThrowMenu={() => handleOpenThrowMenu()}
                throwCooldownSec={throwCooldownSec}
                impactReaction={impactedTargets[humanPlayer.id] ?? null}
                winStreak={winStreaks[humanPlayer.id] ?? 0}
                roundNumber={table.roundNumber}
                debt={houseDebt}
                borrowPopup={borrowPopup}
                showPoints={
                  reveal.showPoints &&
                  cardSlam.bothInitialRevealed &&
                  (humanPlayer.hand.length < 3 ||
                    cardSlam.thirdCardPhase === 'slamming' ||
                    cardSlam.thirdCardPhase === 'landed')
                }
                showPayouts={reveal.showPayouts}
              />
            </section>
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
          onThrow={handleHumanThrow}
          onClose={() => setThrowMenuOpen(false)}
        />
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {showLoans && (
        <LoanModal
          myId={humanPlayer.id}
          myName={humanPlayer.name}
          myScore={humanPlayer.score}
          players={table.players}
          loans={loans}
          loanRequests={soloLoanRequests}
          canTransact={table.phase === 'betting' || table.phase === 'showdown'}
          onBorrow={handleBorrowMoney}
          onRepay={handleRepayLoan}
          onClose={() => setShowLoans(false)}
        />
      )}

      {borrowModal && table.phase === 'showdown' && (
        <BorrowRepayModal
          initialTab={borrowModal.tab}
          cash={humanPlayer.score}
          debt={houseDebt}
          autoTriggered={borrowModal.autoTriggered}
          onConfirmBorrow={handleConfirmHouseBorrow}
          onConfirmRepay={handleConfirmHouseRepay}
          onClose={() => setBorrowModal(null)}
        />
      )}

      {showBankruptGameOver && (
        <BankruptGameOverModal
          roundsPlayed={table.roundNumber}
          biggestWin={biggestWin}
          debt={houseDebt}
          onStartAgain={handleBankruptStartAgain}
        />
      )}

      {showSummary && (
        <GameSummaryModal
          players={table.players}
          myId={humanPlayer.id}
          roundNumber={table.roundNumber}
          loans={loans}
          onStay={() => {
            soundEngine.playButtonClick();
            setShowSummary(false);
          }}
          onConfirmLeave={() => {
            soundEngine.playButtonClick();
            privateChat.clearAllChats();
            setShowSummary(false);
            onReturnToWelcome();
          }}
        />
      )}

      <PrivateChatDrawer
        isOpen={Boolean(privateChat.activeTarget)}
        target={privateChat.activeTarget}
        myPlayerId={humanPlayer.id}
        myRole={humanPlayer.role}
        phase={table.phase}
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
