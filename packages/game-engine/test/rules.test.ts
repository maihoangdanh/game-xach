import { describe, expect, it } from 'vitest';
import { calculateDeltas, compareDraw, evaluateHand, initialKind } from '../src/index.ts';
import type { HandKind, Outcome, Rank, ResultReason } from '../src/index.ts';
import { hand, pair } from './helpers.ts';

describe('R: scoring acceptance cases', () => {
  const cases: [string, Rank[], number, HandKind][] = [
    ['R01', ['2','3'], 5, 'UNDERAGE'], ['R02', ['J','Q'], 20, 'REGULAR'],
    ['R03', ['A','7'], 18, 'REGULAR'], ['R04', ['A','5','5'], 21, 'REGULAR'],
    ['R05', ['A','A','9'], 21, 'REGULAR'], ['R06', ['A','9','5'], 15, 'UNDERAGE'],
    ['R07', ['K','Q','3'], 23, 'BUST'], ['R08', ['A','2','2','3','3'], 21, 'REGULAR'],
    ['R09', ['2','2','3','4','5'], 16, 'FIVE_CARD'], ['R10', ['2','2','3','3','4'], 14, 'FIVE_CARD'],
    ['R11', ['2','3','4','5','7'], 21, 'REGULAR'], ['R12', ['2','3','4','5','8'], 22, 'BUST'],
    ['R15', ['A','7','8'], 16, 'REGULAR'], ['R16', ['A','7','6'], 14, 'UNDERAGE'],
    ['R17', ['10','5','5','A','A'], 22, 'BUST'],
  ];
  it.each(cases)('%s %j => %i %s', (_id, ranks, score, kind) => {
    expect(evaluateHand(hand(ranks))).toEqual({ score, kind });
  });
  it('R05 three cards cannot be an initial special', () => expect(initialKind(hand(['A','A','9']))).toBe('REGULAR'));
  it('R13 AA is xi ban', () => expect(initialKind(hand(['A','A']))).toBe('XI_BAN'));
  it.each(['10','J','Q','K'] as Rank[])('R14 A + %s is xi dach', rank => expect(initialKind(hand(['A', rank]))).toBe('XI_DACH'));
  it('R18 suits and ordering do not affect score or special', () => {
    const original = hand(['A','2','3','4','5']);
    expect(evaluateHand(original.map(c => ({ ...c, suit: 'spades' as const })).reverse())).toEqual(evaluateHand(original));
    expect(initialKind(hand(['K','A']))).toBe('XI_DACH');
  });
});

describe('C: comparisons use actual cards', () => {
  const cases: [string, Rank[], Rank[], Outcome, ResultReason][] = [
    ['C01',['10','8'],['10','9'],'WIN','PLAYER_HIGHER_SCORE'],
    ['C02',['10','9'],['10','8'],'LOSS','DEALER_HIGHER_SCORE'],
    ['C03',['10','8'],['10','8'],'PUSH','EQUAL_SCORE'],
    ['C04',['10','6'],['10','5'],'LOSS','PLAYER_UNDERAGE'],
    ['C05',['10','8'],['K','Q','3'],'LOSS','PLAYER_BUST'],
    ['C06',['K','Q','3'],['10','8'],'WIN','DEALER_BUST'],
    ['C07',['K','Q','3'],['K','Q','4'],'PUSH','BOTH_BUST'],
    ['C08',['K','Q','3'],['10','5'],'WIN','DEALER_BUST'],
    ['C09',['7','7','7'],['2','2','3','3','4'],'WIN','PLAYER_FIVE_CARD'],
    ['C10',['2','3','4','5','6'],['7','7','7'],'LOSS','DEALER_FIVE_CARD'],
    ['C11',['2','2','3','5','6'],['2','2','3','4','5'],'WIN','FIVE_CARD_LOWER_PLAYER'],
    ['C12',['2','2','3','4','5'],['2','2','3','5','6'],'LOSS','FIVE_CARD_LOWER_DEALER'],
    ['C13',['2','2','3','4','5'],['2','2','3','4','5'],'PUSH','FIVE_CARD_EQUAL'],
    ['C14',['2','2','3','3','4'],['10','5'],'LOSS','DEALER_FIVE_CARD'],
    ['C15',['K','Q','3'],['2','2','3','3','4'],'WIN','PLAYER_FIVE_CARD'],
    ['C17',['2','3','4','5','7'],['3','4','6','8'],'PUSH','EQUAL_SCORE'],
  ];
  it.each(cases)('%s compares %j vs %j', (_id, dealer, player, outcome, reason) => {
    expect(compareDraw(...pair(dealer, player))).toEqual({ outcome, reason });
  });
  it('C16 rejects underage dealer comparison', () => expect(() => compareDraw(...pair(['10','5'], ['10','8']))).toThrow('INVALID_COMPARISON_STATE'));
  it('rejects a physical card appearing in both hands', () => expect(() => compareDraw(hand(['10','8']), hand(['10','9']))).toThrow('INVALID_HAND'));
  it('never compares initial specials against five-card hands', () => expect(() => compareDraw(hand(['A','K']), hand(['2','2','3','3','4']))).toThrow('INVALID_COMPARISON_STATE'));
});

describe('L: pure zero-sum deltas', () => {
  it.each([
    ['L01',7,'WIN',7,-7], ['L02',7,'LOSS',-7,7], ['L03',7,'PUSH',0,0], ['L04',10,'WIN',10,-10],
  ] as [string, number, Outcome, number, number][])('%s', (_id, wager, outcome, playerDelta, dealerDelta) => {
    expect(calculateDeltas(wager, outcome)).toEqual({ playerDelta, dealerDelta });
  });
  it.each([0,11,1.5,NaN,Infinity,-1])('A10 rejects invalid wager %s', wager => expect(() => calculateDeltas(wager, 'WIN')).toThrow('INVALID_WAGER'));
  it('rejects malformed and duplicate physical cards', () => {
    expect(() => evaluateHand([])).toThrow('INVALID_HAND');
    const card = hand(['A'])[0]!;
    expect(() => evaluateHand([card, card])).toThrow('INVALID_HAND');
    expect(() => evaluateHand(hand(['2','3','4','5','6','7']))).toThrow('INVALID_HAND');
  });
});
