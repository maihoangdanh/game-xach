import { describe, expect, it } from 'vitest';
import type { Outcome, Rank, ResultReason } from '../src/index.ts';
import { act, fixture, participant } from './helpers.ts';

describe('G: automatic initial resolution', () => {
  const cases: [string, Rank[], Rank[], Outcome, ResultReason][] = [
    ['G01',['A','A'],['A','A'],'PUSH','INITIAL_EQUAL_SPECIAL'],
    ['G02',['A','A'],['A','K'],'LOSS','INITIAL_DEALER_HIGHER_SPECIAL'],
    ['G03',['A','A'],['10','9'],'LOSS','INITIAL_DEALER_HIGHER_SPECIAL'],
    ['G04',['A','Q'],['A','A'],'WIN','INITIAL_PLAYER_HIGHER_SPECIAL'],
    ['G05',['A','Q'],['A','10'],'PUSH','INITIAL_EQUAL_SPECIAL'],
    ['G06',['A','Q'],['10','9'],'LOSS','INITIAL_DEALER_HIGHER_SPECIAL'],
    ['G07',['10','8'],['A','A'],'WIN','INITIAL_PLAYER_SPECIAL'],
    ['G08',['10','8'],['A','J'],'WIN','INITIAL_PLAYER_SPECIAL'],
  ];
  it.each(cases)('%s %j vs %j', (_id, dealer, player, outcome, reason) => {
    const state = fixture(dealer, [player]);
    expect(state.phase).toBe('COMPLETED');
    expect(state.turn).toBeNull();
    expect(state.results).toHaveLength(1);
    expect(state.results[0]).toMatchObject({ stage: 'INITIAL', outcome, reason, playerDelta: outcome === 'PUSH' ? 0 : outcome === 'WIN' ? 7 : -7 });
    expect(state.deckCursor).toBe(4);
    expect(act(state,'HIT','p1').error).toBe('ROUND_FINISHED');
  });
  it('G09 all special players end round without dealer draw', () => {
    const state = fixture(['10','8'], [['A','A'],['A','K']]);
    expect(state.phase).toBe('COMPLETED');
    expect(state.results.map(r => r.outcome)).toEqual(['WIN','WIN']);
    expect(state.deckCursor).toBe(6);
  });
  it('G10 skips already paid player, G11 requires no reveal command', () => {
    const state = fixture(['10','8'], [['A','J'],['10','6']]);
    expect(state.phase).toBe('PLAYER_TURNS');
    expect(state.turn?.userId).toBe('p2');
    expect(participant(state).revealed).toBe(true);
    expect(state.results).toHaveLength(1);
    expect(act(state,'HIT','p1').error).toBe('HAND_ALREADY_SETTLED');
  });
});
