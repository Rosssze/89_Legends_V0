import type { CardData, LoanRecord, LoanRequest, MatchupOutcome, PlayerRole } from './game';

export type MultiplayerPhase =
  | 'lobby'
  | 'betting'
  | 'dealing'
  | 'player_turns'
  | 'banker_turn'
  | 'showdown';

export interface MultiplayerPlayer {
  id: string;
  name: string;
  role: PlayerRole;
  isBot: boolean;
  isHost: boolean;
  connected?: boolean;
  score: number;
  bet: number;
  betLocked: boolean;
  revealed: boolean;
  turnDone: boolean;
  lastRoundDelta: number | null;
  lastOutcome: MatchupOutcome | null;
  lastResultNote: string | null;
  debt?: number;
  hasDebt?: boolean;
  hand: CardData[];
}

export interface MultiplayerRoomState {
  code: string;
  hostId: string;
  phase: MultiplayerPhase;
  roundNumber: number;
  deckCount: number;
  bankerIndex: number;
  rotateBanker: boolean;
  bankerRoundsPerPlayer: number;
  bankerRoundCount: number;
  betDeadline: number | null;
  activePlayerId: string | null;
  statusMessage: string;
  bankerInstantOpened: boolean;
  players: MultiplayerPlayer[];
  loans: LoanRecord[];
  loanRequests?: LoanRequest[];
}
