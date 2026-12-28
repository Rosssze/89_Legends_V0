/**
 * Server-side authoritative rules engine for multiplayer "89".
 * Keeps the 52-card deck secret on the server and sanitizes hidden cards per player.
 */

export const MIN_BET = 5;
export const MAX_BET = 500;
export const DEFAULT_BET = 25;
export const MIN_STARTING_BANKROLL = 100;
export const MAX_STARTING_BANKROLL = 50000;
export const STARTING_BANKROLL_STEP = 100;
export const DEFAULT_STARTING_BANKROLL = 2000;
export const STARTING_PLAYER_CASH = 2000;
export const STARTING_BANKER_CASH = 2000;

const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const AI_BETS = [5, 10, 15, 25, 50, 75, 100, 150, 200, 250, 300, 500];
const BOT_NAMES = ['Marcus', 'Chloe', 'Kenji', 'Elena', 'Victor', 'Sofia', 'Leo', 'Mei', 'Dante'];

export function clampStartingBankroll(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return DEFAULT_STARTING_BANKROLL;
  const rounded = Math.round(num / STARTING_BANKROLL_STEP) * STARTING_BANKROLL_STEP;
  return Math.max(MIN_STARTING_BANKROLL, Math.min(MAX_STARTING_BANKROLL, rounded));
}

export function clampBet(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return DEFAULT_BET;
  const rounded = Math.round(num / 5) * 5;
  return Math.max(MIN_BET, Math.min(MAX_BET, rounded));
}

/**
 * Maximum safe bet (1/3 of cash, rounded down to $5 step, capped at MAX_BET)
 * so a 3x multiplier loss can never take a player's cash below $0.
 */
export function getMaxSafeBet(cash) {
  const safeThird = Math.floor(Math.max(0, Number(cash) || 0) / 15) * 5;
  return Math.min(MAX_BET, Math.max(0, safeThird));
}

export function clampBetForCash(amount, cash) {
  const maxSafe = getMaxSafeBet(cash);
  const clamped = clampBet(amount);
  if (maxSafe < MIN_BET) return 0;
  return Math.min(clamped, maxSafe);
}

export function formatMoney(amount) {
  const abs = Math.abs(amount).toLocaleString('en-US');
  return amount < 0 ? `-$${abs}` : `$${abs}`;
}

export function formatSignedMoney(amount) {
  if (amount === 0) return 'Tie';
  const abs = Math.abs(amount).toLocaleString('en-US');
  return amount > 0 ? `+$${abs}` : `-$${abs}`;
}

export function randomAiBet() {
  return AI_BETS[Math.floor(Math.random() * AI_BETS.length)];
}

export function createShuffledDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ id: `${rank}-${suit}`, rank, suit, faceUp: false });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function isFaceCard(card) {
  return card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';
}

export function getCardValue(card) {
  if (card.rank === 'A') return 1;
  if (card.rank === '10' || isFaceCard(card)) return 0;
  return Number(card.rank);
}

export function evaluateHand(hand) {
  const total = hand.reduce((sum, c) => sum + getCardValue(c), 0);
  const points = total % 10;

  const isTwoFaceCards =
    hand.length === 2 && isFaceCard(hand[0]) && isFaceCard(hand[1]);
  const isNatural89 =
    hand.length === 2 && !isTwoFaceCards && (points === 8 || points === 9);
  const mustRevealImmediately = isTwoFaceCards || isNatural89;

  const rankCounts = new Map();
  for (const card of hand) {
    rankCounts.set(card.rank, (rankCounts.get(card.rank) || 0) + 1);
  }
  const maxSameRank = Math.max(0, ...rankCounts.values());
  const isSameSuit =
    hand.length >= 2 && hand.every((card) => card.suit === hand[0].suit);

  let multiplier = 1;
  let multiplierBadge = null;

  if (maxSameRank >= 3) {
    multiplier = 3;
    multiplierBadge = '3× Trips';
  } else if (hand.length === 3 && isSameSuit) {
    multiplier = 3;
    multiplierBadge = '3× Suit';
  } else if (hand.length === 2 && maxSameRank === 2) {
    multiplier = 2;
    multiplierBadge = '2× Pair';
  } else if (isSameSuit) {
    multiplier = 2;
    multiplierBadge = '2× Suit';
  }

  let label;
  if (isTwoFaceCards) {
    label = multiplierBadge ? `Two Face · ${multiplierBadge}` : 'Two Face';
  } else if (isNatural89) {
    label = multiplierBadge ? `Natural ${points} · ${multiplierBadge}` : `Natural ${points}`;
  } else if (multiplierBadge) {
    label = `${points} pts · ${multiplierBadge}`;
  } else {
    label = `${points} ${points === 1 ? 'pt' : 'pts'}`;
  }

  return {
    points,
    isTwoFaceCards,
    isNatural89,
    mustRevealImmediately,
    multiplier,
    multiplierBadge,
    label,
  };
}

export function compareBankerVsPlayer(bankerHand, playerHand) {
  const bankerEval = evaluateHand(bankerHand);
  const playerEval = evaluateHand(playerHand);

  if (bankerEval.isTwoFaceCards && playerEval.isTwoFaceCards) {
    return { winner: 'tie', multiplier: 0, reason: 'Both Two Face · Tie' };
  }
  if (bankerEval.isTwoFaceCards) {
    return {
      winner: 'banker',
      multiplier: bankerEval.multiplier,
      reason: bankerEval.multiplierBadge
        ? `Banker Two Face (${bankerEval.multiplierBadge})`
        : 'Banker Two Face',
    };
  }
  if (playerEval.isTwoFaceCards) {
    return {
      winner: 'player',
      multiplier: playerEval.multiplier,
      reason: playerEval.multiplierBadge
        ? `Two Face (${playerEval.multiplierBadge})`
        : 'Two Face Win',
    };
  }
  if (bankerEval.points > playerEval.points) {
    return {
      winner: 'banker',
      multiplier: bankerEval.multiplier,
      reason: bankerEval.multiplierBadge
        ? `Banker ${bankerEval.points} (${bankerEval.multiplierBadge})`
        : `Banker ${bankerEval.points} vs ${playerEval.points}`,
    };
  }
  if (playerEval.points > bankerEval.points) {
    return {
      winner: 'player',
      multiplier: playerEval.multiplier,
      reason: playerEval.multiplierBadge
        ? `Won ${playerEval.points} (${playerEval.multiplierBadge})`
        : `Won ${playerEval.points} vs ${bankerEval.points}`,
    };
  }
  return { winner: 'tie', multiplier: 0, reason: `Tie at ${playerEval.points}` };
}

export function shouldBotDraw(hand, isBanker) {
  const ev = evaluateHand(hand);
  if (ev.mustRevealImmediately || hand.length >= 3) return false;
  if (ev.points <= 4) return true;
  if (ev.points === 5) return isBanker ? Math.random() < 0.45 : Math.random() < 0.55;
  return false;
}

export function nextBotName(existingPlayers) {
  const used = new Set(existingPlayers.map((p) => p.name));
  for (const name of BOT_NAMES) {
    if (!used.has(name)) return `${name} (Bot)`;
  }
  return `Bot ${existingPlayers.length + 1}`;
}

export function buildDealOrder(totalPlayers, bankerIndex) {
  const pass = [bankerIndex];
  for (let offset = 1; offset < totalPlayers; offset++) {
    pass.push((bankerIndex + offset) % totalPlayers);
  }
  return [...pass, ...pass];
}

/**
 * Produces a viewer-specific snapshot of a room so hidden cards are NEVER sent
 * to other players' browsers until legally revealed.
 */
export function serializeRoomForViewer(room, viewerId) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    roundNumber: room.roundNumber,
    deckCount: room.deck.length,
    bankerIndex: room.bankerIndex,
    startingBankroll: room.startingBankroll ?? DEFAULT_STARTING_BANKROLL,
    rotateBanker: Boolean(room.rotateBanker),
    bankerRoundsPerPlayer: room.bankerRoundsPerPlayer ?? 3,
    bankerRoundCount: room.bankerRoundCount ?? 1,
    betDeadline: room.betDeadline ?? null,
    bankerInstantOpened: Boolean(room.bankerInstantOpened),
    activePlayerId:
      room.activePlayerIndex !== null && room.players[room.activePlayerIndex]
        ? room.players[room.activePlayerIndex].id
        : null,
    statusMessage: room.statusMessage,
    players: room.players.map((p) => {
      const canSeeCards =
        room.phase !== 'dealing' &&
        (p.id === viewerId || p.revealed || room.phase === 'showdown');
      return {
        id: p.id,
        name: p.name,
        role: p.role,
        isBot: p.isBot,
        isHost: p.id === room.hostId,
        connected: p.isBot ? true : p.connected !== false,
        score: p.score,
        bet: p.bet,
        betLocked: p.betLocked,
        revealed: p.revealed,
        turnDone: p.turnDone,
        lastRoundDelta: p.lastRoundDelta,
        lastOutcome: p.lastOutcome,
        lastResultNote: p.lastResultNote,
        hand: p.hand.map((card, idx) =>
          canSeeCards
            ? { ...card, faceUp: true }
            : { id: `hidden-${p.id}-${idx}`, rank: 'A', suit: 'spades', faceUp: false }
        ),
      };
    }),
  };
}
