/**
 * ============================================================================
 * OFFICIAL "89" CARD GAME RULES ENGINE (WITH $5–$500 BETTING)
 * ============================================================================
 * 1. Standard 52-card deck, 2 to 10 players (1 Banker / 莊家 + 1..9 Players).
 * 2. Players place bets from $5 to $500 before cards are dealt.
 * 3. Round 1 deal: 1 card to Banker, then 1 card to each other player.
 * 4. Round 2 deal: 2nd card to Banker, then 2nd card to each other player.
 * 5. Card values: J, Q, K, 10 = 0; A = 1; 2–9 = face value. Points = sum % 10.
 * 6. Non-banker Players with Natural 8/9 or Two Face Cards open at once.
 *    Banker keeps cards hidden until all players finish their turns.
 * 7. Two Face Cards (JJ/QQ/KK or mixed JQ/JK/QK) beat all other hands
 *    (ties only another Two Face Cards hand).
 * 8. Players may draw a 3rd card or stand; Banker decides last, then opens.
 * 9. Showdown multipliers (applied to each player's bet):
 *    - Three of a kind (e.g., 3-3-3): 3× payout
 *    - 3-card Same Suit (all 3 cards same suit): 3× payout
 *    - Pair (2-card pair, e.g., 3-3, JJ, QQ, KK): 2× payout
 *    - 2-card Same Suit (both cards same suit): 2× payout
 *    - Standard win: 1× payout
 * ============================================================================
 */

import type {
  CardData,
  GameConfig,
  HandEvaluation,
  MatchupOutcome,
  Player,
  TableState,
} from '../types/game';
import { createStandardDeck, shuffleDeck } from './deck';

export const MIN_BET = 5;
export const MAX_BET = 500;
export const DEFAULT_BET = 25;
export const MIN_STARTING_BANKROLL = 100;
export const MAX_STARTING_BANKROLL = 50000;
export const STARTING_BANKROLL_STEP = 100;
export const DEFAULT_STARTING_BANKROLL = 2000;
export const STARTING_PLAYER_BANKROLL = 2000;
export const STARTING_BANKER_BANKROLL = 2000;
export const CHIP_PRESETS = [5, 25, 50, 100, 250, 500] as const;

export const BANKROLL_PRESETS = [
  { amount: 500, label: '$500', desc: 'Quick game · 快打' },
  { amount: 1000, label: '$1,000', desc: 'Casual · 輕鬆' },
  { amount: 2000, label: '$2,000', desc: 'Standard · 標準' },
  { amount: 5000, label: '$5,000', desc: 'Big table · 中大注' },
  { amount: 10000, label: '$10,000', desc: 'High roller · 大注碼' },
] as const;

export function clampStartingBankroll(amount: number | undefined | null): number {
  const num = Number(amount);
  if (!Number.isFinite(num)) return DEFAULT_STARTING_BANKROLL;
  const rounded = Math.round(num / STARTING_BANKROLL_STEP) * STARTING_BANKROLL_STEP;
  return Math.max(MIN_STARTING_BANKROLL, Math.min(MAX_STARTING_BANKROLL, rounded));
}

const AI_BET_CHOICES = [5, 10, 15, 25, 50, 75, 100, 150, 200, 250, 300, 500];

const AI_NAMES = [
  'Marcus',
  'Chloe',
  'Kenji',
  'Elena',
  'Victor',
  'Sofia',
  'Leo',
  'Mei',
  'Dante',
];

export function clampBet(amount: number): number {
  const rounded = Math.round(amount / 5) * 5;
  return Math.max(MIN_BET, Math.min(MAX_BET, rounded));
}

/**
 * Maximum safe bet (1/3 of cash, rounded down to $5 step, capped at MAX_BET)
 * so a 3x multiplier loss can never take a player's cash below $0.
 */
export function getMaxSafeBet(cash: number): number {
  const safeThird = Math.floor(Math.max(0, cash) / 15) * 5;
  return Math.min(MAX_BET, Math.max(0, safeThird));
}

export function clampBetForCash(amount: number, cash: number): number {
  const maxSafe = getMaxSafeBet(cash);
  const clamped = clampBet(amount);
  if (maxSafe < MIN_BET) return 0;
  return Math.min(clamped, maxSafe);
}

export function formatMoney(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-US');
  return amount < 0 ? `-$${abs}` : `$${abs}`;
}

export function formatSignedMoney(amount: number): string {
  if (amount === 0) return 'Tie';
  const abs = Math.abs(amount).toLocaleString('en-US');
  return amount > 0 ? `+$${abs}` : `-$${abs}`;
}

/**
 * Formats an explicit settlement breakdown string (e.g. "Banker 3x Suit — you lose $25 x 3 = $75")
 * without changing any payout calculation.
 */
export function formatSettlementBreakdown(
  player: Player,
  bankerHand: CardData[],
): string | null {
  if (player.lastRoundDelta === null) return null;
  const delta = player.lastRoundDelta;

  if (player.role === 'banker') {
    const note = player.lastResultNote ? ` (${player.lastResultNote})` : '';
    if (delta > 0) return `Banker wins ${formatSignedMoney(delta)}${note}`;
    if (delta < 0) return `Banker pays ${formatMoney(Math.abs(delta))}${note}`;
    return `Banker breaks even ($0)${note}`;
  }

  const bet = player.bet;
  const absDelta = Math.abs(delta);
  if (delta === 0) {
    return `${player.lastResultNote || 'Tie'} — $0`;
  }

  let comp: ComparisonResult | null = null;
  if (bankerHand.length >= 2 && player.hand.length >= 2) {
    comp = compareBankerVsPlayer(bankerHand, player.hand);
  }

  const mult = comp ? comp.multiplier : bet > 0 ? Math.max(1, Math.round(absDelta / bet)) : 1;

  if (delta < 0) {
    const bankerBadge = comp?.bankerEval.multiplierBadge?.replace('×', 'x');
    if (mult > 1 && bet > 0) {
      const label = bankerBadge
        ? `Banker ${bankerBadge}`
        : comp?.bankerEval.isTwoFaceCards
          ? `Banker Two Face ${mult}x`
          : `Banker ${mult}x`;
      return `${label} — you lose ${formatMoney(bet)} x ${mult} = ${formatMoney(absDelta)}`;
    }
    const baseLabel = player.lastResultNote || 'Banker wins';
    return `${baseLabel} — you lose ${formatMoney(absDelta)}`;
  }

  // Player won (delta > 0)
  const playerBadge = comp?.playerEval.multiplierBadge?.replace('×', 'x');
  if (mult > 1 && bet > 0) {
    const label = playerBadge
      ? `Your ${playerBadge}`
      : comp?.playerEval.isTwoFaceCards
        ? `Your Two Face ${mult}x`
        : `Your ${mult}x`;
    return `${label} — you win ${formatMoney(bet)} x ${mult} = +${formatMoney(absDelta)}`;
  }
  const winLabel = player.lastResultNote || 'You win';
  return `${winLabel} — you win +${formatMoney(absDelta)}`;
}

function pickRandomAiBet(cash = STARTING_PLAYER_BANKROLL): number {
  const maxSafe = getMaxSafeBet(cash);
  const valid = AI_BET_CHOICES.filter((b) => b <= maxSafe);
  if (valid.length === 0) return MIN_BET;
  return valid[Math.floor(Math.random() * valid.length)];
}

export function isFaceCard(card: CardData): boolean {
  return card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';
}

/**
 * Returns the numeric value of a card under 89 rules:
 * J, Q, K (and 10) = 0; A = 1; 2..9 = face value.
 */
export function getCardPointValue(card: CardData): number {
  switch (card.rank) {
    case 'A':
      return 1;
    case '2':
    case '3':
    case '4':
    case '5':
    case '6':
    case '7':
    case '8':
    case '9':
      return Number(card.rank);
    case '10':
    case 'J':
    case 'Q':
    case 'K':
      return 0;
  }
}

/**
 * Evaluates a 2-card or 3-card hand under the official 89 rules.
 */
export function evaluateHand(hand: CardData[]): HandEvaluation {
  const total = hand.reduce((sum, card) => sum + getCardPointValue(card), 0);
  const points = total % 10;

  const isTwoFaceCards =
    hand.length === 2 && isFaceCard(hand[0]) && isFaceCard(hand[1]);

  const isNatural89 =
    hand.length === 2 && !isTwoFaceCards && (points === 8 || points === 9);

  const mustRevealImmediately = isTwoFaceCards || isNatural89;

  // Count duplicate ranks for 2× (pair) and 3× (three of a kind) multipliers
  const rankCounts = new Map<string, number>();
  for (const card of hand) {
    rankCounts.set(card.rank, (rankCounts.get(card.rank) ?? 0) + 1);
  }
  const maxSameRank = Math.max(0, ...rankCounts.values());

  // Same suit: all 3 cards same suit pays 3×; all 2 cards same suit pays 2×
  const isSameSuit =
    hand.length >= 2 && hand.every((card) => card.suit === hand[0].suit);

  let multiplier: 1 | 2 | 3 = 1;
  let multiplierBadge: string | null = null;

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

  let label: string;
  if (isTwoFaceCards) {
    label = multiplierBadge ? `Two Face · ${multiplierBadge}` : 'Two Face';
  } else if (isNatural89) {
    label = multiplierBadge
      ? `Natural ${points} · ${multiplierBadge}`
      : `Natural ${points}`;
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
    label,
    multiplierBadge,
  };
}

export interface ComparisonResult {
  winner: 'banker' | 'player' | 'tie';
  /** Multiplier (1, 2, or 3) if not a tie; 0 on tie */
  multiplier: number;
  bankerEval: HandEvaluation;
  playerEval: HandEvaluation;
  reason: string;
}

/**
 * Compares the Banker's hand against a single Player's hand.
 */
export function compareBankerVsPlayer(
  bankerHand: CardData[],
  playerHand: CardData[]
): ComparisonResult {
  const bankerEval = evaluateHand(bankerHand);
  const playerEval = evaluateHand(playerHand);

  if (bankerEval.isTwoFaceCards && playerEval.isTwoFaceCards) {
    return {
      winner: 'tie',
      multiplier: 0,
      bankerEval,
      playerEval,
      reason: 'Both Two Face · Tie',
    };
  }

  if (bankerEval.isTwoFaceCards) {
    return {
      winner: 'banker',
      multiplier: bankerEval.multiplier,
      bankerEval,
      playerEval,
      reason: bankerEval.multiplierBadge
        ? `Banker Two Face (${bankerEval.multiplierBadge})`
        : 'Banker Two Face',
    };
  }

  if (playerEval.isTwoFaceCards) {
    return {
      winner: 'player',
      multiplier: playerEval.multiplier,
      bankerEval,
      playerEval,
      reason: playerEval.multiplierBadge
        ? `Two Face (${playerEval.multiplierBadge})`
        : 'Two Face Win',
    };
  }

  if (bankerEval.points > playerEval.points) {
    return {
      winner: 'banker',
      multiplier: bankerEval.multiplier,
      bankerEval,
      playerEval,
      reason: bankerEval.multiplierBadge
        ? `Banker ${bankerEval.points} (${bankerEval.multiplierBadge})`
        : `Banker ${bankerEval.points} vs ${playerEval.points}`,
    };
  }

  if (playerEval.points > bankerEval.points) {
    return {
      winner: 'player',
      multiplier: playerEval.multiplier,
      bankerEval,
      playerEval,
      reason: playerEval.multiplierBadge
        ? `Won ${playerEval.points} (${playerEval.multiplierBadge})`
        : `Won ${playerEval.points} vs ${bankerEval.points}`,
    };
  }

  return {
    winner: 'tie',
    multiplier: 0,
    bankerEval,
    playerEval,
    reason: `Tie at ${playerEval.points}`,
  };
}

/**
 * Builds the initial players list for a new match (2 to 10 players) with starting bankrolls.
 */
export function createInitialPlayers(config: GameConfig): Player[] {
  const clampedTotal = Math.max(2, Math.min(10, Math.round(config.totalPlayers)));
  const cleanHumanName = config.playerName.trim() || 'Player 1';
  const startCash = clampStartingBankroll(config.startingBankroll);

  const players: Player[] = [
    {
      id: 'human',
      name: cleanHumanName,
      role: config.humanRole,
      score: startCash,
      bet:
        config.humanRole === 'banker'
          ? 0
          : clampBetForCash(DEFAULT_BET, startCash),
      hand: [],
      isHuman: true,
      revealed: false,
      turnDone: false,
      lastRoundDelta: null,
      lastOutcome: null,
      lastResultNote: null,
    },
  ];

  for (let i = 1; i < clampedTotal; i++) {
    const isBanker = config.humanRole === 'player' && i === 1;
    const aiName = AI_NAMES[(i - 1) % AI_NAMES.length];
    players.push({
      id: `ai-${i}`,
      name: aiName,
      role: isBanker ? 'banker' : 'player',
      score: startCash,
      bet: isBanker ? 0 : pickRandomAiBet(startCash),
      hand: [],
      isHuman: false,
      revealed: false,
      turnDone: false,
      lastRoundDelta: null,
      lastOutcome: null,
      lastResultNote: null,
    });
  }

  return players;
}

/**
 * Prepares a fresh round in the BETTING phase so the player can choose a bet ($5–$500)
 * before cards are dealt.
 */
export function createBettingState(
  existingPlayers: Player[],
  roundNumber: number,
  resetBankrolls = false,
  startingBankroll?: number
): TableState {
  const startCash = clampStartingBankroll(startingBankroll);
  const players: Player[] = existingPlayers.map((p) => {
    const nextCash = resetBankrolls ? startCash : p.score;
    const nextBet =
      p.role === 'banker'
        ? 0
        : p.isHuman
          ? clampBetForCash(p.bet || DEFAULT_BET, nextCash)
          : pickRandomAiBet(nextCash);

    return {
      ...p,
      score: nextCash,
      bet: nextBet,
      hand: [],
      revealed: false,
      turnDone: false,
      lastRoundDelta: null,
      lastOutcome: null,
      lastResultNote: null,
    };
  });

  const bankerIndex = Math.max(
    0,
    players.findIndex((p) => p.role === 'banker')
  );

  const human = players[0];
  const totalTableBets = players.reduce((sum, p) => sum + p.bet, 0);

  return {
    deck: shuffleDeck(createStandardDeck()),
    players,
    bankerIndex,
    activePlayerIndex: null,
    phase: 'betting',
    roundNumber,
    bankerInstantOpened: false,
    statusMessage:
      human?.role === 'banker'
        ? `Round ${roundNumber} — Players wagered ${formatMoney(totalTableBets)} total. Click Deal Cards when ready.`
        : `Round ${roundNumber} — Place your bet ($${MIN_BET}–$${MAX_BET}), then click Deal Cards.`,
  };
}

/**
 * Rotates the Banker role to the next seat clockwise when Banker rotation is enabled.
 */
export function rotateBankerPlayers(
  players: Player[],
  currentBankerIndex: number
): { players: Player[]; nextBankerIndex: number } {
  if (players.length < 2) {
    return { players, nextBankerIndex: 0 };
  }
  const nextBankerIndex = (currentBankerIndex + 1) % players.length;
  const updated = players.map((p, idx) => {
    const isNextBanker = idx === nextBankerIndex;
    return {
      ...p,
      role: (isNextBanker ? 'banker' : 'player') as Player['role'],
      bet: isNextBanker ? 0 : clampBet(p.bet || DEFAULT_BET),
    };
  });
  return { players: updated, nextBankerIndex };
}

/**
 * Transitions from betting phase into dealing phase with a freshly shuffled 52-card deck.
 */
export function beginDealingPhase(state: TableState): TableState {
  return {
    ...state,
    deck: shuffleDeck(createStandardDeck()),
    phase: 'dealing',
    activePlayerIndex: null,
    bankerInstantOpened: false,
    statusMessage: `Round ${state.roundNumber} — Shuffling & dealing 2 cards each…`,
  };
}

/**
 * Returns the exact dealing order:
 * Pass 1: Banker gets 1 card, then every other player gets 1 card.
 * Pass 2: Banker gets a 2nd card, then every other player gets a 2nd card.
 */
export function buildInitialDealOrder(
  totalPlayers: number,
  bankerIndex: number
): number[] {
  const singlePass: number[] = [bankerIndex];
  for (let offset = 1; offset < totalPlayers; offset++) {
    singlePass.push((bankerIndex + offset) % totalPlayers);
  }
  return [...singlePass, ...singlePass];
}

/**
 * Deals one card from the top of the deck to a specific player.
 */
export function dealCardToSeat(
  state: TableState,
  seatIndex: number
): { nextState: TableState; dealtCard: CardData | null } {
  if (state.deck.length === 0) {
    return { nextState: state, dealtCard: null };
  }

  const [topCard, ...remainingDeck] = state.deck;
  const target = state.players[seatIndex];
  if (!target) return { nextState: state, dealtCard: null };

  const dealtCard: CardData = {
    ...topCard,
    faceUp: state.phase === 'dealing' ? false : target.isHuman || target.revealed,
  };

  const nextPlayers = state.players.map((p, idx) =>
    idx === seatIndex ? { ...p, hand: [...p.hand, dealtCard] } : p
  );

  return {
    dealtCard,
    nextState: {
      ...state,
      deck: remainingDeck,
      players: nextPlayers,
    },
  };
}

/**
 * Runs immediately after everyone receives their initial 2 cards.
 * - If the Banker has Natural 8/9 or Two Face Cards (JJ/QQ/KK/JQ/JK/QK),
 *   the Banker opens at once, NO player may draw a 3rd card, and everyone
 *   opens and settles immediately (unlocking fun throwable reactions!).
 * - Otherwise, non-banker Players with Natural 8/9 or Two Face Cards open at
 *   once and wait for the Banker while remaining players take their turns.
 */
export function finishInitialDeal(state: TableState): TableState {
  const banker = state.players[state.bankerIndex];
  if (banker) {
    const bankerEval = evaluateHand(banker.hand);
    if (bankerEval.mustRevealImmediately) {
      const settled = settleShowdown(state);
      return {
        ...settled,
        bankerInstantOpened: true,
        statusMessage: `Banker (${banker.name}) opened ${bankerEval.label}! No 3rd cards — ${settled.statusMessage}`,
      };
    }
  }

  const revealedNames: string[] = [];

  const updatedPlayers = state.players.map((p) => {
    if (p.role === 'banker') {
      return p;
    }

    const evalResult = evaluateHand(p.hand);
    if (evalResult.mustRevealImmediately) {
      if (p.isHuman) {
        revealedNames.push(`${p.name} (${evalResult.label})`);
        return {
          ...p,
          revealed: true,
          turnDone: true,
          hand: p.hand.map((c) => ({ ...c, faceUp: true })),
        };
      }
      // AI players with Natural 8/9 or Two Face Cards cannot draw a 3rd card,
      // but their cards stay face-down until settlement.
      return {
        ...p,
        revealed: false,
        turnDone: true,
      };
    }
    return p;
  });

  const baseState: TableState = {
    ...state,
    players: updatedPlayers,
  };

  const nextState = advanceToNextTurn(baseState);

  if (revealedNames.length > 0 && nextState.phase !== 'showdown') {
    return {
      ...nextState,
      statusMessage: `Opened at once: ${revealedNames.join(', ')}. ${nextState.statusMessage}`,
    };
  }

  return nextState;
}

/**
 * Advances to the next non-banker player or to the Banker's turn.
 */
export function advanceToNextTurn(state: TableState): TableState {
  const { players, bankerIndex } = state;

  for (let offset = 1; offset < players.length; offset++) {
    const idx = (bankerIndex + offset) % players.length;
    const seat = players[idx];
    if (!seat.turnDone) {
      return {
        ...state,
        phase: 'player_turns',
        activePlayerIndex: idx,
        statusMessage: seat.isHuman
          ? 'Your turn — Draw a 3rd card or Stand.'
          : `${seat.name} is deciding whether to draw a 3rd card…`,
      };
    }
  }

  const banker = players[bankerIndex];
  if (!banker.turnDone) {
    const bankerEval = evaluateHand(banker.hand);
    return {
      ...state,
      phase: 'banker_turn',
      activePlayerIndex: bankerIndex,
      statusMessage: banker.isHuman
        ? bankerEval.mustRevealImmediately
          ? `Banker turn (You) — ${bankerEval.label}! Click Open Cards for showdown.`
          : 'Banker turn (You) — Draw a 3rd card or Open Cards.'
        : `Banker (${banker.name}) is deciding whether to draw a 3rd card…`,
    };
  }

  return settleShowdown(state);
}

/**
 * Executes a player's or Banker's decision to draw a 3rd card.
 */
export function performDrawThirdCard(
  state: TableState,
  seatIndex: number
): TableState {
  const seat = state.players[seatIndex];
  if (!seat || seat.turnDone || seat.hand.length >= 3) return state;

  const { nextState } = dealCardToSeat(state, seatIndex);
  const updatedPlayers = nextState.players.map((p, idx) =>
    idx === seatIndex ? { ...p, turnDone: true } : p
  );

  const afterDraw: TableState = {
    ...nextState,
    players: updatedPlayers,
  };

  if (seatIndex === state.bankerIndex) {
    return settleShowdown(afterDraw);
  }

  return advanceToNextTurn(afterDraw);
}

/**
 * Executes a player's or Banker's decision to stand / open cards.
 */
export function performStand(state: TableState, seatIndex: number): TableState {
  const seat = state.players[seatIndex];
  if (!seat || seat.turnDone) return state;

  const updatedPlayers = state.players.map((p, idx) =>
    idx === seatIndex ? { ...p, turnDone: true } : p
  );

  const afterStand: TableState = {
    ...state,
    players: updatedPlayers,
  };

  if (seatIndex === state.bankerIndex) {
    return settleShowdown(afterStand);
  }

  return advanceToNextTurn(afterStand);
}

/**
 * Simple AI heuristic for deciding whether to draw a 3rd card.
 */
export function shouldAiDrawThirdCard(
  hand: CardData[],
  isBanker: boolean
): boolean {
  const evalResult = evaluateHand(hand);
  if (evalResult.mustRevealImmediately || hand.length >= 3) return false;
  if (evalResult.points <= 4) return true;
  if (evalResult.points === 5) return isBanker ? Math.random() < 0.45 : Math.random() < 0.55;
  return false;
}

/**
 * Opens all cards and settles dollar payouts (bet × multiplier) between Banker and each Player.
 */
export function settleShowdown(state: TableState): TableState {
  const banker = state.players[state.bankerIndex];
  let bankerNetDelta = 0;
  let bankerWins = 0;
  let bankerLosses = 0;
  let ties = 0;

  const settledPlayers: Player[] = state.players.map((p, idx) => {
    const faceUpHand = p.hand.map((c) => ({ ...c, faceUp: true }));

    if (idx === state.bankerIndex) {
      return {
        ...p,
        hand: faceUpHand,
        revealed: true,
        turnDone: true,
      };
    }

    const result = compareBankerVsPlayer(banker.hand, p.hand);
    const dollarPayout = p.bet * result.multiplier;
    let delta = 0;
    let outcome: MatchupOutcome = 'tie';

    if (result.winner === 'player') {
      delta = dollarPayout;
      outcome = 'win';
      bankerNetDelta -= dollarPayout;
      bankerLosses += 1;
    } else if (result.winner === 'banker') {
      delta = -dollarPayout;
      outcome = 'loss';
      bankerNetDelta += dollarPayout;
      bankerWins += 1;
    } else {
      ties += 1;
    }

    return {
      ...p,
      hand: faceUpHand,
      revealed: true,
      turnDone: true,
      score: p.score + delta,
      lastRoundDelta: delta,
      lastOutcome: outcome,
      lastResultNote: result.reason,
    };
  });

  const bankerOutcome: MatchupOutcome =
    bankerNetDelta > 0 ? 'win' : bankerNetDelta < 0 ? 'loss' : 'tie';
  const bankerSummaryParts: string[] = [];
  if (bankerWins > 0) bankerSummaryParts.push(`${bankerWins}W`);
  if (bankerLosses > 0) bankerSummaryParts.push(`${bankerLosses}L`);
  if (ties > 0) bankerSummaryParts.push(`${ties}T`);

  settledPlayers[state.bankerIndex] = {
    ...settledPlayers[state.bankerIndex],
    score: settledPlayers[state.bankerIndex].score + bankerNetDelta,
    lastRoundDelta: bankerNetDelta,
    lastOutcome: bankerOutcome,
    lastResultNote:
      bankerSummaryParts.length > 0 ? bankerSummaryParts.join(' · ') : 'Tie',
  };

  const human = settledPlayers[0];
  let statusMessage = `Round ${state.roundNumber} complete!`;
  if (human) {
    if (human.lastRoundDelta && human.lastRoundDelta > 0) {
      statusMessage = `Round ${state.roundNumber} — You won ${formatSignedMoney(human.lastRoundDelta)}!`;
    } else if (human.lastRoundDelta && human.lastRoundDelta < 0) {
      statusMessage = `Round ${state.roundNumber} — You lost ${formatMoney(Math.abs(human.lastRoundDelta))}.`;
    } else {
      statusMessage = `Round ${state.roundNumber} — Push / Tie ($0).`;
    }
  }

  return {
    ...state,
    players: settledPlayers,
    activePlayerIndex: null,
    phase: 'showdown',
    statusMessage,
  };
}
