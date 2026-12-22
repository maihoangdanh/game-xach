import { createDeck, reduceRound, startRound } from '../src/index.ts';
import type { Card, Rank, RoundState, Suit } from '../src/index.ts';

export function hand(ranks: readonly Rank[]): Card[] {
  const counts = new Map<Rank, number>();
  const suits: Suit[] = ['clubs', 'diamonds', 'hearts', 'spades'];
  return ranks.map(rank => {
    const count = counts.get(rank) ?? 0;
    counts.set(rank, count + 1);
    if (count > 3) throw new Error('Impossible fixture: fifth copy of rank');
    return { rank, suit: suits[count]! };
  });
}

export function pair(dealer: Rank[], player: Rank[]): [Card[], Card[]] {
  const cards = hand([...dealer, ...player]);
  return [cards.slice(0,dealer.length), cards.slice(dealer.length)];
}

export function fixture(dealer: Rank[] = ['10', '8'], players: Rank[][] = [['10', '6']], draws: Rank[] = [], seats?: number[]): RoundState {
  const pool = createDeck();
  const desired: Rank[] = [];
  // Fixture hands are in play order; optional seat values must preserve that order.
  for (let pass = 0; pass < 2; pass++) {
    for (const p of players) desired.push(p[pass]!);
    desired.push(dealer[pass]!);
  }
  desired.push(...draws);
  const prefix = desired.map(rank => {
    const index = pool.findIndex(card => card.rank === rank);
    if (index < 0) throw new Error(`Impossible fixture rank: ${rank}`);
    return pool.splice(index, 1)[0]!;
  });
  return startRound({
    id: 'r1', dealerUserId: 'd', now: 0, deck: [...prefix, ...pool],
    players: [{ userId: 'd', seat: seats?.[0] ?? 0, wager: null }, ...players.map((_, i) => ({ userId: `p${i + 1}`, seat: seats?.[i + 1] ?? i + 1, wager: 7 }))],
  });
}

export function act(state: RoundState, type: 'HIT' | 'STAND', actor = state.turn!.userId, now = state.updatedAt) {
  return reduceRound(state, { type, actorUserId: actor, roundId: state.id, expectedVersion: state.version, turnId: state.turn?.id ?? 'closed' }, now);
}
export function play(state: RoundState, type: 'HIT' | 'STAND', actor = state.turn!.userId, now = state.updatedAt): RoundState {
  const result = act(state, type, actor, now);
  if (result.error) throw new Error(result.error);
  return result.state;
}
export function inspect(state: RoundState, target = 'p1', now = state.updatedAt) {
  return reduceRound(state, { type: 'INSPECT', actorUserId: 'd', playerUserId: target, roundId: state.id, expectedVersion: state.version }, now);
}
export function timeout(state: RoundState) {
  return reduceRound(state, { type: 'TIMEOUT', roundId: state.id, turnId: state.turn!.id }, state.turn!.deadlineAt);
}
export function participant(state: RoundState, id = 'p1') {
  return state.players.find(p => p.userId === id)!;
}
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
