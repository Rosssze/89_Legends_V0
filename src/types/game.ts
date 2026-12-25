/**
 * Core data types for the "89" card game.
 */

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

export type Rank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K';

export interface CardData {
  /** Unique identifier, e.g. "A-spades" */
  id: string;
  suit: Suit;
  rank: Rank;
  /** Whether the card face is currently visible */
  faceUp: boolean;
}

export type PlayerRole = 'banker' | 'player';

export type ScreenView = 'welcome' | 'table';

export type GamePhase =
  | 'betting'
  | 'dealing'
  | 'player_turns'
  | 'banker_turn'
  | 'showdown';

export type MatchupOutcome = 'win' | 'loss' | 'tie';

export interface HandEvaluation {
  /** Point total modulo 10 (0..9) */
  points: number;
  /** True when the initial 2 cards are both face cards (J, Q, or K) */
  isTwoFaceCards: boolean;
  /** True when the initial 2 cards sum to 8 or 9 (and are not two face cards) */
  isNatural89: boolean;
  /** True when the player must immediately reveal on the initial 2 cards */
  mustRevealImmediately: boolean;
  /** Payout multiplier if this hand wins (1 = normal, 2 = 2-card pair or 2-card same suit, 3 = three of a kind or 3-card same suit) */
  multiplier: 1 | 2 | 3;
  /** Short human-readable label for the hand */
  label: string;
  /** Short badge for multiplier if > 1 (e.g. "2× Pair", "2× Suit", "3× Suit", "3× Trips") */
  multiplierBadge: string | null;
}

export interface Player {
  id: string;
  name: string;
  role: PlayerRole;
  /** Current money bankroll in USD ($) */
  score: number;
  /** Current round wager in USD ($5–$500 for non-banker players; 0 for banker) */
  bet: number;
  hand: CardData[];
  isHuman: boolean;
  /** True once cards are opened on the table */
  revealed: boolean;
  /** True once this player has finished their 3rd-card decision */
  turnDone: boolean;
  /** Net dollars won/lost on the most recent showdown */
  lastRoundDelta: number | null;
  /** Result against the Banker (or net outcome for Banker) on the most recent showdown */
  lastOutcome: MatchupOutcome | null;
  /** Brief reason text shown after showdown */
  lastResultNote: string | null;
  /** Outstanding house borrow debt (only visible to self) */
  debt?: number;
  /** Whether this player currently has outstanding debt (shown as icon to others without amount) */
  hasDebt?: boolean;
}

export interface GameConfig {
  playerName: string;
  totalPlayers: number; // 2 to 10
  humanRole: PlayerRole;
  rotateBanker?: boolean;
  bankerRoundsPerPlayer?: number; // 1 to 10
}

export type ReactionKind = 'cake' | 'poop' | 'banana';

export interface ThrowCoordinates {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  midX: number;
  midY: number;
}

export interface ReactionEvent {
  id: string;
  kind: ReactionKind;
  fromId: string;
  fromName: string;
  targetId: string;
  targetName: string;
  /** True when aimed at the bottom human seat; false when aimed at an opponent seat */
  targetIsBottom: boolean;
  /** Animation duration in milliseconds (banana: 1800, cake: 2200, poop: 2000) */
  durationMs: number;
  /** Measured stage-relative coordinates for curved 3D trajectory from sender avatar to target avatar */
  coords?: ThrowCoordinates;
}

export interface LoanRecord {
  id: string;
  borrowerId: string;
  borrowerName: string;
  lenderId: string;
  lenderName: string;
  amount: number;
  remaining: number;
  createdAt: number;
}

export interface LoanRequest {
  id: string;
  borrowerId: string;
  borrowerName: string;
  lenderId: string;
  lenderName: string;
  amount: number;
  createdAt: number;
}

export interface TableState {
  deck: CardData[];
  players: Player[];
  bankerIndex: number;
  activePlayerIndex: number | null;
  phase: GamePhase;
  roundNumber: number;
  statusMessage: string;
  /** True when the Banker instant-opened on Natural 8/9 or Two Face Cards (unlocks fun reactions!) */
  bankerInstantOpened: boolean;
}
