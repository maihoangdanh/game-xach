export const RULE_VERSION = 'xi-dach-v1' as const;
export type RuleVersion = typeof RULE_VERSION;
export const TURN_DURATION_MS = 60_000;
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'] as const;
export type Rank = typeof RANKS[number];
export type Suit = typeof SUITS[number];
export interface Card { rank: Rank; suit: Suit }
export type HandKind = 'UNDERAGE' | 'REGULAR' | 'BUST' | 'FIVE_CARD';
export interface HandEvaluation { score: number; kind: HandKind }
export type InitialKind = 'XI_BAN' | 'XI_DACH' | 'REGULAR';
export type Outcome = 'WIN' | 'LOSS' | 'PUSH';
export type ResultReason =
  | 'INITIAL_EQUAL_SPECIAL' | 'INITIAL_PLAYER_HIGHER_SPECIAL'
  | 'INITIAL_DEALER_HIGHER_SPECIAL' | 'INITIAL_PLAYER_SPECIAL'
  | 'FIVE_CARD_LOWER_PLAYER' | 'FIVE_CARD_LOWER_DEALER' | 'FIVE_CARD_EQUAL'
  | 'PLAYER_FIVE_CARD' | 'DEALER_FIVE_CARD' | 'BOTH_BUST'
  | 'PLAYER_BUST' | 'DEALER_BUST' | 'PLAYER_UNDERAGE'
  | 'PLAYER_HIGHER_SCORE' | 'DEALER_HIGHER_SCORE' | 'EQUAL_SCORE';
export interface Comparison { outcome: Outcome; reason: ResultReason }
export type ErrorCode =
  | 'INVALID_INPUT' | 'INVALID_DECK' | 'INVALID_HAND' | 'INVALID_WAGER'
  | 'INVALID_COMPARISON_STATE' | 'ROUND_MISMATCH' | 'ROUND_FINISHED'
  | 'STALE_STATE' | 'NOT_YOUR_TURN' | 'TURN_EXPIRED' | 'FORBIDDEN'
  | 'HAND_ALREADY_SETTLED' | 'HAND_BUST' | 'MAX_CARDS'
  | 'UNDERAGE_CANNOT_STAND' | 'DEALER_CANNOT_INSPECT';
export class RuleError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) { super(code); this.code = code; this.name = 'RuleError'; }
}
export function requireRule(condition: unknown, code: ErrorCode): asserts condition {
  if (!condition) throw new RuleError(code);
}
export interface PlayerSetup { userId: string; seat: number; wager: number | null }
export type CloseReason = 'STAND' | 'BUST' | 'FIVE_CARDS' | 'SETTLED_EARLY' | 'INITIAL_SPECIAL';
export interface Participant extends PlayerSetup {
  role: 'DEALER' | 'PLAYER';
  cards: Card[];
  turnStatus: 'WAITING' | 'ACTIVE' | 'CLOSED';
  closeReason: CloseReason | null;
  revealed: boolean;
}
export interface RoundResult extends Comparison {
  playerUserId: string;
  dealerUserId: string;
  stage: 'INITIAL' | 'DRAW';
  wager: number;
  playerDelta: number;
  dealerDelta: number;
  playerCards: Card[];
  dealerCards: Card[];
  playerHand: HandEvaluation;
  dealerHand: HandEvaluation;
  settledAt: number;
}
export interface Turn { id: string; userId: string; openedAt: number; deadlineAt: number }
export interface ActionLog {
  sequence: number;
  type: 'DEAL' | 'HIT' | 'STAND' | 'INSPECT' | 'TIMEOUT' | 'SETTLE' | 'COMPLETE';
  source: 'USER' | 'TIMEOUT' | 'SYSTEM';
  actorUserId: string | null;
  targetUserId: string | null;
  card: Card | null;
  at: number;
}
/** SERVER-PRIVATE. Contains every hand and the remaining deck; never broadcast this object. */
export interface RoundState {
  id: string;
  ruleVersion: RuleVersion;
  phase: 'PLAYER_TURNS' | 'DEALER_TURN' | 'COMPLETED';
  version: number;
  dealerUserId: string;
  players: Participant[];
  order: string[];
  deck: Card[];
  deckCursor: number;
  results: RoundResult[];
  turn: Turn | null;
  turnSequence: number;
  startedAt: number;
  updatedAt: number;
  endedAt: number | null;
  log: ActionLog[];
}
export interface StartRoundInput {
  id: string;
  dealerUserId: string;
  players: readonly PlayerSetup[];
  deck: readonly Card[];
  now: number;
}
interface CommandBase { roundId: string; expectedVersion: number; actorUserId: string }
export type PlayerCommand = CommandBase & (
  | { type: 'HIT' | 'STAND'; turnId: string }
  | { type: 'INSPECT'; playerUserId: string }
);
export type RoundAction = PlayerCommand | { type: 'TIMEOUT'; roundId: string; turnId: string };
export interface Transition { state: RoundState; error: ErrorCode | null; changed: boolean }
