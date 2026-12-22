import { describe, expect, it } from 'vitest';
import { allowedActions, createDeck, evaluateHand, reduceRound, shuffleDeck, startRound } from '../src/index.ts';
import { createShuffledDeck } from '../src/random.node.ts';
import type { Card, Rank, RoundAction, RoundState } from '../src/index.ts';
import { deepFreeze, hand } from './helpers.ts';

// Reproducible test-only random stream; production uses node:crypto in a separate adapter.
function seeded(seed: number) {
  let value = seed >>> 0;
  return (max: number) => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value % max;
  };
}
function key(card: Card) { return `${card.rank}:${card.suit}`; }
function invariant(state: RoundState): void {
  const dealt = state.players.flatMap(p => p.cards);
  expect(dealt.length).toBe(state.deckCursor);
  expect(new Set(dealt.map(key)).size).toBe(dealt.length);
  expect(dealt.map(key).sort()).toEqual(state.deck.slice(0,state.deckCursor).map(key).sort());
  expect(new Set([...dealt, ...state.deck.slice(state.deckCursor)].map(key)).size).toBe(52);
  expect(state.players.every(p => p.cards.length >= 2 && p.cards.length <= 5)).toBe(true);
  expect(state.players.filter(p => p.role === 'DEALER')).toHaveLength(1);
  expect(new Set(state.results.map(r => r.playerUserId)).size).toBe(state.results.length);
  expect(state.results.reduce((sum,r) => sum + r.playerDelta + r.dealerDelta,0)).toBe(0);
  for (const result of state.results) {
    expect(result.playerHand).toEqual(evaluateHand(result.playerCards));
    expect(result.dealerHand).toEqual(evaluateHand(result.dealerCards));
    expect(Math.abs(result.playerDelta)).toBe(result.outcome === 'PUSH' ? 0 : result.wager);
  }
  if (state.phase === 'COMPLETED') {
    expect(state.turn).toBeNull();
    expect(state.results).toHaveLength(state.players.length - 1);
    expect(state.players.every(p => p.turnStatus === 'CLOSED')).toBe(true);
  } else {
    expect(state.players.filter(p => p.turnStatus === 'ACTIVE')).toHaveLength(1);
    expect(state.players.find(p => p.userId === state.turn!.userId)?.turnStatus).toBe('ACTIVE');
    expect(state.turn!.deadlineAt - state.turn!.openedAt).toBe(60_000);
  }
}

describe('generated full-game invariants', () => {
  const batches = [2,3,4,5,6,7,8].flatMap(count => Array.from({ length: 10 }, (_, batch) => [count, batch * 20 + 1] as const));
  it.each(batches)('20 reproducible games with %i participants, starting seed %i', (count, firstSeed) => {
    for (let seed = firstSeed; seed < firstSeed + 20; seed++) {
      const rng = seeded(seed * 31 + count);
      let state = startRound({
        id: `generated-${count}-${seed}`, now: 0, dealerUserId: 'u0',
        deck: shuffleDeck(createDeck(),rng),
        players: Array.from({ length: count },(_,i) => ({ userId: `u${i}`, seat: (i + seed) % 8, wager: i === 0 ? null : rng(10) + 1 })),
      });
      invariant(state);
      let steps = 0;
      while (state.phase !== 'COMPLETED') {
        if (++steps > 60) throw new Error(`Game did not terminate: ${state.id}`);
        const actor = state.turn!.userId;
        const allowed = allowedActions(state,actor,state.updatedAt);
        const inspect = allowedActions(state,'u0',state.updatedAt).inspectPlayerIds;
        let action: RoundAction;
        let now = state.updatedAt + 1;
        if (rng(5) === 0) {
          action = { type: 'TIMEOUT', roundId: state.id, turnId: state.turn!.id };
          now = state.turn!.deadlineAt;
        } else if (inspect.length && rng(3) === 0) {
          action = { type: 'INSPECT', actorUserId: 'u0', roundId: state.id, expectedVersion: state.version, playerUserId: inspect[rng(inspect.length)]! };
        } else {
          action = { type: allowed.stand && rng(2) === 0 ? 'STAND' : 'HIT', actorUserId: actor, roundId: state.id, expectedVersion: state.version, turnId: state.turn!.id };
        }
        const before = structuredClone(state);
        deepFreeze(state);
        const result = reduceRound(state,action,now);
        expect(result.error).toBeNull();
        expect(result.changed).toBe(true);
        expect(state).toEqual(before);
        expect(result.state.results.slice(0,state.results.length)).toEqual(state.results);
        state = result.state;
        invariant(state);
      }
    }
  });
});

describe('deck, validation and independent score oracle', () => {
  it('secure adapter produces a complete valid deck without touching input', () => {
    const deck = deepFreeze(createDeck());
    const shuffled = shuffleDeck(deck,max => max - 1);
    expect(shuffled).toEqual(deck);
    expect(shuffled).not.toBe(deck);
    expect(shuffled[0]).not.toBe(deck[0]);
    const secure = createShuffledDeck();
    expect(secure.map(key).sort()).toEqual(deck.map(key).sort());
  });
  it('rejects incomplete/duplicate decks and invalid RNG outputs', () => {
    expect(() => shuffleDeck(createDeck().slice(1),() => 0)).toThrow('INVALID_DECK');
    const deck = createDeck(); deck[1] = deck[0]!;
    expect(() => shuffleDeck(deck,() => 0)).toThrow('INVALID_DECK');
    for (const value of [-1,52,0.5,NaN]) expect(() => shuffleDeck(createDeck(),() => value)).toThrow('INVALID_INPUT');
  });
  it('validates round seats, IDs, wagers, time and dealer before dealing', () => {
    const valid = { id: 'valid', now: 0, dealerUserId: 'd', deck: createDeck(), players: [{ userId: 'd', seat: 0, wager: null }, { userId: 'p', seat: 1, wager: 7 }] };
    expect(() => startRound({...valid, players: valid.players.slice(0,1)})).toThrow('INVALID_INPUT');
    expect(() => startRound({...valid, dealerUserId: 'absent'})).toThrow('INVALID_INPUT');
    expect(() => startRound({...valid, now: -1})).toThrow('INVALID_INPUT');
    expect(() => startRound({...valid, players: valid.players.map(p => ({...p, seat: 0}))})).toThrow('INVALID_INPUT');
    expect(() => startRound({...valid, players: valid.players.map(p => ({...p, userId: 'd'}))})).toThrow('INVALID_INPUT');
    expect(() => startRound({...valid, players: [{ userId: 'd', seat: 0, wager: 1 },valid.players[1]!]})).toThrow('INVALID_WAGER');
    expect(() => startRound({...valid, players: [valid.players[0]!,{ userId: 'p', seat: 1, wager: 11 }]})).toThrow('INVALID_WAGER');
    const input = deepFreeze(valid);
    const state = startRound(input);
    state.deck[0]!.rank = 'K';
    expect(input.deck[0]?.rank).toBe('A');
  });
  it('all rank multisets of 2–5 cards agree with independent ace-count oracle', () => {
    const ranks: Rank[] = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
    let checked = 0;
    function visit(chosen: Rank[], from: number, target: number): void {
      if (chosen.length === target) {
        const aces = chosen.filter(r => r === 'A').length;
        const base = chosen.filter(r => r !== 'A').reduce((sum,r) => sum + (['J','Q','K'].includes(r) ? 10 : Number(r)),0);
        const sums: number[] = [];
        for (let elevens = 0; elevens <= aces; elevens++) {
          for (let tens = 0; tens <= aces - elevens; tens++) sums.push(base + elevens * 11 + tens * 10 + aces - elevens - tens);
        }
        sums.sort((a,b) => a-b);
        const expected = sums.filter(n => n <= 21).at(-1) ?? sums[0];
        expect(evaluateHand(hand(chosen)).score).toBe(expected);
        checked++;
        return;
      }
      for (let i = from; i < ranks.length; i++) {
        const rank = ranks[i]!;
        if (chosen.filter(r => r === rank).length < 4) visit([...chosen,rank],i,target);
      }
    }
    for (let count = 2; count <= 5; count++) visit([],0,count);
    expect(checked).toBe(8_541);
  });
  it('L05 eight-player game can pay seven winners and dealer -70', () => {
    const pool = createDeck();
    // Each player receives two cards summing 16; dealer starts 15, then busts.
    const first: Rank[] = ['6','6','6','6','7','7','8','10'];
    const second: Rank[] = ['10','J','Q','K','9','9','8','5'];
    const wanted: Rank[] = [...first,...second,'K'];
    const prefix = wanted.map(rank => pool.splice(pool.findIndex(c => c.rank === rank),1)[0]!);
    let state = startRound({ id: 'seven-wins', now: 0, dealerUserId: 'd', deck: [...prefix,...pool], players: [{ userId: 'd',seat: 0,wager: null },...Array.from({length:7},(_,i) => ({userId:`p${i}`,seat:i+1,wager:10}))] });
    while (state.phase !== 'COMPLETED') {
      state = reduceRound(state,{type:'TIMEOUT',roundId:state.id,turnId:state.turn!.id},state.turn!.deadlineAt).state;
    }
    expect(state.results.map(r => r.playerDelta)).toEqual([10,10,10,10,10,10,10]);
    expect(state.results.reduce((sum,r) => sum + r.dealerDelta,0)).toBe(-70);
  });
});
