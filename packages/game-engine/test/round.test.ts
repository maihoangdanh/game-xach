import { describe, expect, it } from 'vitest';
import { allowedActions, evaluateHand, reduceRound } from '../src/index.ts';
import { act, deepFreeze, fixture, inspect, participant, play, timeout } from './helpers.ts';

describe('T: turns, early inspection and deadlines', () => {
  it('T01 rejects underage stand without changing anything', () => {
    const state = deepFreeze(fixture(['10','8'],[['10','5']]));
    const result = act(state,'STAND');
    expect(result).toEqual({ state, error: 'UNDERAGE_CANNOT_STAND', changed: false });
    expect(result.state).toBe(state);
  });
  it('T02 may hit or stand at 16; T22 hit does not reset deadline', () => {
    const state = fixture(['10','8'],[['10','6']],['2']);
    expect(allowedActions(state,'p1',0)).toMatchObject({ hit: true, stand: true });
    const hit = play(state,'HIT','p1',50_000);
    expect(hit.turn).toEqual(state.turn);
    expect(evaluateHand(participant(hit).cards).score).toBe(18);
    expect(play(state,'STAND').phase).toBe('DEALER_TURN');
  });
  it('T03 may draw on regular 21 and R16 drops below age after ace conversion', () => {
    let state = fixture(['10','8'],[['7','7']],['7','2']);
    state = play(state,'HIT');
    expect(evaluateHand(participant(state).cards).score).toBe(21);
    expect(allowedActions(state,'p1',0).hit).toBe(true);
    expect(act(state,'HIT').error).toBeNull();
    const ace = play(fixture(['10','8'],[['A','7']],['6']),'HIT');
    expect(allowedActions(ace,'p1',0).stand).toBe(false);
    expect(act(ace,'STAND').error).toBe('UNDERAGE_CANNOT_STAND');
  });
  it('T04 quack blocks extra draw, L15 rejection preserves cursor and version', () => {
    const state = play(fixture(['10','8'],[['10','6']],['9']),'HIT');
    const result = act(state,'HIT','p1');
    expect(result.error).toBe('HAND_BUST');
    expect(result.state).toBe(state);
    expect(state.results).toHaveLength(0);
  });
  it('T05 five cards reveal and block sixth; T06 waits for dealer comparison', () => {
    let state = fixture(['10','8'],[['2','3']],['2','3','4']);
    for (let i = 0; i < 3; i++) state = play(state,'HIT');
    expect(participant(state)).toMatchObject({ revealed: true, turnStatus: 'CLOSED', closeReason: 'FIVE_CARDS' });
    expect(state.results).toHaveLength(0);
    expect(state.phase).toBe('DEALER_TURN');
    expect(act(state,'HIT','p1').error).toBe('MAX_CARDS');
    state = play(state,'STAND');
    expect(state.results[0]?.reason).toBe('PLAYER_FIVE_CARD');
  });
  it('T07 inspect waiting player; T23 leaves active deadline untouched', () => {
    const state = fixture(['10','7'],[['10','8'],['10','6']]);
    const result = inspect(state,'p2',100);
    expect(result.error).toBeNull();
    expect(result.state.results[0]).toMatchObject({ playerUserId: 'p2', outcome: 'LOSS' });
    expect(result.state.turn).toEqual(state.turn);
    expect(play(result.state,'STAND').turn?.userId).toBe('d');
  });
  it('T08 inspect active underage player cancels their timer', () => {
    const state = fixture(['10','7'],[['10','5'],['10','8']]);
    const result = inspect(state);
    expect(result.state.results[0]?.reason).toBe('PLAYER_UNDERAGE');
    expect(result.state.turn?.userId).toBe('p2');
    expect(result.state.turn?.id).not.toBe(state.turn?.id);
  });
  it('T09 underage dealer cannot inspect', () => {
    const state = fixture(['10','5']);
    expect(inspect(state)).toEqual({ state, error: 'DEALER_CANNOT_INSPECT', changed: false });
    expect(allowedActions(state,'d',0).inspectPlayerIds).toEqual([]);
  });
  it('T10 early result and private snapshot do not change when dealer later busts', () => {
    let state = fixture(['10','7'],[['10','6'],['9','9']],['8']);
    state = inspect(state).state;
    const early = structuredClone(state.results[0]);
    state = play(state,'STAND');
    state = play(state,'HIT');
    expect(state.phase).toBe('COMPLETED');
    expect(state.results[0]).toEqual(early);
    expect(state.results[0]?.dealerHand.score).toBe(17);
    expect(state.results[1]).toMatchObject({ outcome: 'WIN', reason: 'DEALER_BUST' });
    expect(evaluateHand(participant(state,'d').cards).score).toBe(25);
  });
  it('T11 final early inspection ends round without extra dealer draw; L08 no duplicate result', () => {
    const state = inspect(fixture(['10','7'])).state;
    expect(state.phase).toBe('COMPLETED');
    expect(state.deckCursor).toBe(4);
    expect(inspect(state).state.results).toHaveLength(1);
    expect(inspect(state).error).toBe('ROUND_FINISHED');
  });
  it('T12 dealer stand resolves every pending player', () => {
    let state = fixture(['10','8'],[['10','6'],['9','9']]);
    state = play(play(state,'STAND'),'STAND');
    state = play(state,'STAND');
    expect(state.phase).toBe('COMPLETED');
    expect(state.results.map(r => r.outcome)).toEqual(['LOSS','PUSH']);
  });
  it('T13 dealer fifth card reveals and finishes automatically', () => {
    let state = play(fixture(['2','3'],[['10','8']],['2','3','4']),'STAND');
    for (let i = 0; i < 3; i++) state = play(state,'HIT');
    expect(state.phase).toBe('COMPLETED');
    expect(participant(state,'d').revealed).toBe(true);
    expect(state.results[0]?.reason).toBe('DEALER_FIVE_CARD');
  });
  it('T14 dealer bust resolves without inspect action', () => {
    const state = play(play(fixture(['10','8'],[['10','6']],['9']),'STAND'),'HIT');
    expect(state.phase).toBe('COMPLETED');
    expect(state.results[0]?.reason).toBe('DEALER_BUST');
  });
  it('T15 hit before inspect compares new cards; T16 reverse order prevents hit', () => {
    const state = fixture(['10','7'],[['10','6']],['4']);
    const hitFirst = inspect(play(state,'HIT')).state;
    expect(hitFirst.results[0]).toMatchObject({ outcome: 'WIN', playerHand: { score: 20 } });
    const inspectFirst = inspect(state).state;
    expect(inspectFirst.results[0]?.outcome).toBe('LOSS');
    expect(act(inspectFirst,'HIT','p1').state.deckCursor).toBe(4);
  });
  it('T17 timeout draws to 17 then stands', () => {
    const state = timeout(fixture(['10','8'],[['10','5']],['2'])).state;
    expect(participant(state).closeReason).toBe('STAND');
    expect(evaluateHand(participant(state).cards).score).toBe(17);
    expect(state.turn?.userId).toBe('d');
  });
  it('T18 timeout stops at bust', () => {
    const state = timeout(fixture(['10','8'],[['10','5']],['9'])).state;
    expect(participant(state).closeReason).toBe('BUST');
    expect(state.deckCursor).toBe(5);
  });
  it('T19 timeout reveals five cards and logs each draw', () => {
    const state = timeout(fixture(['10','8'],[['2','3']],['2','3','4'])).state;
    expect(participant(state)).toMatchObject({ revealed: true, closeReason: 'FIVE_CARDS' });
    expect(state.log.filter(e => e.type === 'HIT' && e.source === 'TIMEOUT')).toHaveLength(3);
    expect(state.results).toHaveLength(0);
  });
  it('T20 timeout at 18 stands without drawing', () => {
    const state = timeout(fixture(['10','7'],[['10','8']])).state;
    expect(participant(state).cards).toHaveLength(2);
    expect(participant(state).closeReason).toBe('STAND');
  });
  it('T21 dealer timeout draws to 18 then resolves remaining players', () => {
    const state = timeout(play(fixture(['10','5'],[['10','6']],['3']),'STAND')).state;
    expect(state.phase).toBe('COMPLETED');
    expect(state.results[0]).toMatchObject({ outcome: 'LOSS', dealerHand: { score: 18 } });
  });
  it('T24 exact deadline runs timeout first and returns state to persist', () => {
    const state = fixture(['10','8'],[['10','5']],['2']);
    const result = act(state,'HIT','p1',60_000);
    expect(result).toMatchObject({ error: 'TURN_EXPIRED', changed: true });
    expect(result.state.deckCursor).toBe(5);
    expect(result.state.turn?.userId).toBe('d');
    expect(result.state.log.filter(e => e.type === 'HIT' && e.source === 'USER')).toHaveLength(0);
    expect(state.deckCursor).toBe(4);
  });
  it('T25 stale and premature callbacks are no-ops', () => {
    const old = fixture();
    const premature = reduceRound(old,{ type: 'TIMEOUT', roundId: old.id, turnId: old.turn!.id },59_999);
    expect(premature.changed).toBe(false);
    const next = play(old,'STAND');
    const stale = reduceRound(next,{ type: 'TIMEOUT', roundId: next.id, turnId: old.turn!.id },60_000);
    expect(stale.state).toBe(next);
    expect(stale.changed).toBe(false);
  });
  it('T26 ring order wraps around empty seats', () => {
    let state = fixture(['10','7'],[['10','6'],['9','9'],['10','8']],[],[6,7,1,4]);
    expect(state.order).toEqual(['p1','p2','p3']);
    for (const id of ['p1','p2','p3','d']) {
      expect(state.turn?.userId).toBe(id);
      state = play(state,'STAND');
    }
    expect(state.phase).toBe('COMPLETED');
  });
});

describe('reducer boundaries and immutability', () => {
  it('same frozen state/action/time gives identical next state', () => {
    const state = deepFreeze(fixture(['10','8'],[['10','6']],['2']));
    const command = { type: 'HIT' as const, roundId: state.id, expectedVersion: state.version, actorUserId: 'p1', turnId: state.turn!.id };
    const first = reduceRound(state,command,1);
    expect(first).toEqual(reduceRound(state,command,1));
    expect(first.state).not.toBe(state);
    expect(state.deckCursor).toBe(4);
  });
  it('frozen initial inputs are not mutated or retained by reference', () => {
    const state = deepFreeze(fixture());
    const copy = JSON.stringify(state);
    const next = inspect(state).state;
    next.results[0]!.dealerCards[0]!.rank = '2';
    expect(JSON.stringify(state)).toBe(copy);
    expect(participant(next,'d').cards[0]?.rank).toBe('10');
  });
  it('stale version, wrong round, wrong turn and unauthorized actor cannot draw', () => {
    const state = fixture();
    const base = { type: 'HIT' as const, roundId: state.id, expectedVersion: state.version, actorUserId: 'p1', turnId: state.turn!.id };
    expect(reduceRound(state,{...base, expectedVersion: 0},0).error).toBe('STALE_STATE');
    expect(reduceRound(state,{...base, roundId: 'other'},0).error).toBe('ROUND_MISMATCH');
    expect(reduceRound(state,{...base, turnId: 'old'},0).error).toBe('NOT_YOUR_TURN');
    expect(reduceRound(state,{...base, actorUserId: 'stranger'},0).error).toBe('FORBIDDEN');
    expect(act(state,'HIT','d').error).toBe('NOT_YOUR_TURN');
    expect(reduceRound(state,{ type: 'INSPECT', roundId: state.id, expectedVersion: state.version, actorUserId: 'p1', playerUserId: 'd' },0).error).toBe('FORBIDDEN');
  });
  it('rejects invalid and backwards clocks', () => {
    const state = play(fixture(),'STAND','p1',100);
    expect(act(state,'STAND','d',99).error).toBe('INVALID_INPUT');
    expect(act(state,'STAND','d',NaN).error).toBe('INVALID_INPUT');
  });
  it('serializable state resumes at the saved deadline', () => {
    const state = fixture(['10','8'],[['10','5']],['2']);
    const saved = JSON.parse(JSON.stringify(state));
    expect(timeout(saved)).toEqual(timeout(state));
  });
});
