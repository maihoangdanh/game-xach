import { validateDeck } from './cards.ts';
import { calculateDeltas, compareDraw, compareInitial, evaluateHand, initialKind } from './rules.ts';
import { RULE_VERSION, TURN_DURATION_MS, RuleError, requireRule } from './types.ts';
import type { ActionLog, Comparison, Participant, RoundAction, RoundState, StartRoundInput, Transition } from './types.ts';

function player(state: RoundState, id: string): Participant {
  const found = state.players.find(p => p.userId === id);
  requireRule(found, 'FORBIDDEN');
  return found;
}
function isSettled(state: RoundState, id: string): boolean {
  return state.results.some(result => result.playerUserId === id);
}
function pending(state: RoundState): Participant[] {
  return state.order.map(id => player(state, id)).filter(p => !isSettled(state, p.userId));
}
function log(state: RoundState, type: ActionLog['type'], now: number, source: ActionLog['source'] = 'SYSTEM', actorUserId: string | null = null, targetUserId: string | null = null, card: ActionLog['card'] = null): void {
  state.log.push({ sequence: state.log.length + 1, type, source, actorUserId, targetUserId, card: card ? { ...card } : null, at: now });
}
function draw(state: RoundState, p: Participant, now: number, source: ActionLog['source']): void {
  const card = state.deck[state.deckCursor];
  requireRule(card, 'INVALID_DECK');
  state.deckCursor++;
  p.cards.push({ ...card });
  log(state, 'HIT', now, source, p.userId, null, card);
}
function closeAfterDraw(p: Participant): void {
  if (p.cards.length === 5) {
    p.revealed = true;
    p.turnStatus = 'CLOSED';
    p.closeReason = 'FIVE_CARDS';
  } else if (evaluateHand(p.cards).kind === 'BUST') {
    p.turnStatus = 'CLOSED';
    p.closeReason = 'BUST';
  }
}
function settle(state: RoundState, p: Participant, comparison: Comparison, stage: 'INITIAL' | 'DRAW', now: number): void {
  requireRule(!isSettled(state, p.userId), 'HAND_ALREADY_SETTLED');
  requireRule(p.wager !== null, 'INVALID_WAGER');
  const dealer = player(state, state.dealerUserId);
  state.results.push({
    ...comparison, ...calculateDeltas(p.wager, comparison.outcome),
    stage, wager: p.wager, playerUserId: p.userId, dealerUserId: dealer.userId,
    playerCards: p.cards.map(card => ({ ...card })), dealerCards: dealer.cards.map(card => ({ ...card })),
    playerHand: evaluateHand(p.cards), dealerHand: evaluateHand(dealer.cards), settledAt: now,
  });
  if (p.turnStatus !== 'CLOSED') p.closeReason = stage === 'INITIAL' ? 'INITIAL_SPECIAL' : 'SETTLED_EARLY';
  p.turnStatus = 'CLOSED';
  p.revealed = true;
  log(state, 'SETTLE', now, 'SYSTEM', dealer.userId, p.userId);
}
function complete(state: RoundState, now: number): void {
  state.phase = 'COMPLETED';
  state.turn = null;
  state.endedAt = now;
  const dealer = player(state, state.dealerUserId);
  if (dealer.turnStatus !== 'CLOSED') {
    dealer.turnStatus = 'CLOSED';
    dealer.closeReason = 'SETTLED_EARLY';
  }
  log(state, 'COMPLETE', now);
}
function openTurn(state: RoundState, p: Participant, now: number): void {
  state.turnSequence++;
  p.turnStatus = 'ACTIVE';
  state.turn = { id: `${state.id}:turn:${state.turnSequence}`, userId: p.userId, openedAt: now, deadlineAt: now + TURN_DURATION_MS };
}
function advance(state: RoundState, now: number): void {
  const remaining = pending(state);
  if (!remaining.length) { complete(state, now); return; }
  if (state.turn && player(state, state.turn.userId).turnStatus === 'ACTIVE') return;
  const next = remaining.find(p => p.turnStatus === 'WAITING');
  if (next) {
    state.phase = 'PLAYER_TURNS';
    openTurn(state, next, now);
    return;
  }
  const dealer = player(state, state.dealerUserId);
  state.phase = 'DEALER_TURN';
  if (dealer.turnStatus === 'WAITING') { openTurn(state, dealer, now); return; }
  for (const p of remaining) settle(state, p, compareDraw(dealer.cards, p.cards), 'DRAW', now);
  complete(state, now);
}
function validateTime(now: number, previous = 0): void {
  requireRule(Number.isSafeInteger(now) && now >= previous && now <= Number.MAX_SAFE_INTEGER - TURN_DURATION_MS, 'INVALID_INPUT');
}

/** Input deck order is draw order. Deal one card per seat, twice, starting to dealer's right. */
export function startRound(input: StartRoundInput): RoundState {
  validateTime(input.now);
  requireRule(typeof input.id === 'string' && input.id.trim().length > 0, 'INVALID_INPUT');
  requireRule(Array.isArray(input.players) && input.players.length >= 2 && input.players.length <= 8, 'INVALID_INPUT');
  requireRule(new Set(input.players.map(p => p.userId)).size === input.players.length, 'INVALID_INPUT');
  requireRule(new Set(input.players.map(p => p.seat)).size === input.players.length, 'INVALID_INPUT');
  requireRule(input.players.some(p => p.userId === input.dealerUserId), 'INVALID_INPUT');
  for (const p of input.players) {
    requireRule(typeof p.userId === 'string' && p.userId.trim().length > 0 && Number.isInteger(p.seat) && p.seat >= 0 && p.seat <= 7, 'INVALID_INPUT');
    if (p.userId === input.dealerUserId) requireRule(p.wager === null, 'INVALID_WAGER');
    else { requireRule(p.wager !== null, 'INVALID_WAGER'); calculateDeltas(p.wager, 'PUSH'); }
  }
  validateDeck(input.deck);
  const players: Participant[] = input.players.map(p => ({ ...p, role: p.userId === input.dealerUserId ? 'DEALER' : 'PLAYER', cards: [], turnStatus: 'WAITING', closeReason: null, revealed: false }));
  const dealer = players.find(p => p.role === 'DEALER')!;
  const order = players.filter(p => p.role === 'PLAYER').sort((a, b) => (a.seat - dealer.seat + 8) % 8 - (b.seat - dealer.seat + 8) % 8).map(p => p.userId);
  const state: RoundState = {
    id: input.id, ruleVersion: RULE_VERSION, phase: 'PLAYER_TURNS', version: 1,
    dealerUserId: input.dealerUserId, players, order,
    deck: input.deck.map(card => ({ ...card })), deckCursor: 0, results: [], turn: null,
    turnSequence: 0, startedAt: input.now, updatedAt: input.now, endedAt: null, log: [],
  };
  for (let pass = 0; pass < 2; pass++) {
    for (const id of [...order, dealer.userId]) {
      const p = player(state, id), card = state.deck[state.deckCursor++]!;
      p.cards.push({ ...card });
      log(state, 'DEAL', input.now, 'SYSTEM', null, id, card);
    }
  }
  dealer.revealed = initialKind(dealer.cards) !== 'REGULAR';
  for (const id of order) {
    const p = player(state, id), result = compareInitial(dealer.cards, p.cards);
    if (result) settle(state, p, result, 'INITIAL', input.now);
  }
  advance(state, input.now);
  return state;
}

function applyTimeout(state: RoundState, now: number): void {
  const p = player(state, state.turn!.userId);
  log(state, 'TIMEOUT', now, 'TIMEOUT', p.userId);
  while (evaluateHand(p.cards).kind === 'UNDERAGE' && p.cards.length < 5) draw(state, p, now, 'TIMEOUT');
  closeAfterDraw(p);
  if (p.turnStatus !== 'CLOSED') {
    p.turnStatus = 'CLOSED'; p.closeReason = 'STAND';
    log(state, 'STAND', now, 'TIMEOUT', p.userId);
  }
  advance(state, now);
}

/** Pure transition. Always persist returned state even when error=TURN_EXPIRED: timeout won. */
export function reduceRound(original: RoundState, action: RoundAction, now: number): Transition {
  try {
    validateTime(now, original.updatedAt);
    requireRule(action.roundId === original.id, 'ROUND_MISMATCH');
    if (action.type === 'TIMEOUT') {
      if (!original.turn || action.turnId !== original.turn.id || now < original.turn.deadlineAt) return { state: original, error: null, changed: false };
    } else {
      requireRule(['HIT', 'STAND', 'INSPECT'].includes(action.type), 'INVALID_INPUT');
      player(original, action.actorUserId);
      requireRule(original.phase !== 'COMPLETED', 'ROUND_FINISHED');
    }
    const state = structuredClone(original);
    if (state.turn && now >= state.turn.deadlineAt) {
      applyTimeout(state, now);
      state.version++; state.updatedAt = now;
      return { state, error: action.type === 'TIMEOUT' ? null : 'TURN_EXPIRED', changed: true };
    }
    // TIMEOUT is a no-op before its deadline (handled above).
    requireRule(action.type !== 'TIMEOUT', 'INVALID_INPUT');
    requireRule(action.expectedVersion === state.version, 'STALE_STATE');
    const actor = player(state, action.actorUserId);
    if (action.type === 'INSPECT') {
      requireRule(actor.role === 'DEALER', 'FORBIDDEN');
      const hand = evaluateHand(actor.cards);
      requireRule(hand.kind === 'REGULAR' || hand.kind === 'FIVE_CARD', 'DEALER_CANNOT_INSPECT');
      const target = player(state, action.playerUserId);
      requireRule(target.role === 'PLAYER', 'INVALID_INPUT');
      requireRule(!isSettled(state, target.userId), 'HAND_ALREADY_SETTLED');
      log(state, 'INSPECT', now, 'USER', actor.userId, target.userId);
      settle(state, target, compareDraw(actor.cards, target.cards), 'DRAW', now);
    } else {
      requireRule(!isSettled(state, actor.userId), 'HAND_ALREADY_SETTLED');
      if (action.type === 'HIT') {
        requireRule(actor.cards.length < 5, 'MAX_CARDS');
        requireRule(evaluateHand(actor.cards).kind !== 'BUST', 'HAND_BUST');
      }
      requireRule(state.turn?.id === action.turnId && state.turn.userId === actor.userId && actor.turnStatus === 'ACTIVE', 'NOT_YOUR_TURN');
      if (action.type === 'HIT') {
        draw(state, actor, now, 'USER');
        closeAfterDraw(actor);
      } else {
        requireRule(evaluateHand(actor.cards).kind === 'REGULAR', 'UNDERAGE_CANNOT_STAND');
        actor.turnStatus = 'CLOSED'; actor.closeReason = 'STAND';
        log(state, 'STAND', now, 'USER', actor.userId);
      }
    }
    advance(state, now);
    state.version++; state.updatedAt = now;
    return { state, error: null, changed: true };
  } catch (error) {
    if (error instanceof RuleError) return { state: original, error: error.code, changed: false };
    throw error;
  }
}

/** Server helper, for the requesting participant only. Does not expose hidden opponents' hands. */
export function allowedActions(state: RoundState, userId: string, now: number) {
  const actor = state.players.find(p => p.userId === userId);
  const none = { hit: false, stand: false, inspectPlayerIds: [] as string[] };
  if (!actor || !Number.isSafeInteger(now) || now < state.updatedAt || state.phase === 'COMPLETED' || !state.turn || now >= state.turn.deadlineAt || isSettled(state, userId)) return none;
  const hand = evaluateHand(actor.cards);
  const active = state.turn.userId === userId && actor.turnStatus === 'ACTIVE';
  return {
    hit: active && actor.cards.length < 5 && hand.kind !== 'BUST',
    stand: active && hand.kind === 'REGULAR',
    inspectPlayerIds: actor.role === 'DEALER' && (hand.kind === 'REGULAR' || hand.kind === 'FIVE_CARD') ? pending(state).map(p => p.userId) : [],
  };
}
