import { validateCards } from './cards.ts';
import { requireRule } from './types.ts';
import type { Card, Comparison, HandEvaluation, InitialKind, Outcome } from './types.ts';

export function evaluateHand(cards: readonly Card[]): HandEvaluation {
  validateCards(cards, 2, 5);
  let totals = new Set([0]);
  for (const { rank } of cards) {
    const values = rank === 'A' ? [1, 10, 11] : [rank === 'J' || rank === 'Q' || rank === 'K' ? 10 : Number(rank)];
    totals = new Set([...totals].flatMap(total => values.map(value => total + value)));
  }
  const valid = [...totals].filter(total => total <= 21);
  const score = valid.length ? Math.max(...valid) : Math.min(...totals);
  const kind = score > 21 ? 'BUST' : cards.length === 5 && score < 21 ? 'FIVE_CARD' : score < 16 ? 'UNDERAGE' : 'REGULAR';
  return { score, kind };
}

export function initialKind(cards: readonly Card[]): InitialKind {
  validateCards(cards, 2, 5);
  if (cards.length !== 2) return 'REGULAR';
  if (cards.every(card => card.rank === 'A')) return 'XI_BAN';
  if (cards.some(card => card.rank === 'A') && cards.some(card => ['10', 'J', 'Q', 'K'].includes(card.rank))) return 'XI_DACH';
  return 'REGULAR';
}

/** null means the pair continues to stage 2. */
export function compareInitial(dealer: readonly Card[], player: readonly Card[]): Comparison | null {
  validateCards(dealer, 2, 2);
  validateCards(player, 2, 2);
  validateCards([...dealer, ...player], 4, 4);
  const d = initialKind(dealer), p = initialKind(player);
  if (d === 'REGULAR') return p === 'REGULAR' ? null : { outcome: 'WIN', reason: 'INITIAL_PLAYER_SPECIAL' };
  if (d === p) return { outcome: 'PUSH', reason: 'INITIAL_EQUAL_SPECIAL' };
  if (p === 'XI_BAN') return { outcome: 'WIN', reason: 'INITIAL_PLAYER_HIGHER_SPECIAL' };
  return { outcome: 'LOSS', reason: 'INITIAL_DEALER_HIGHER_SPECIAL' };
}

export function compareDraw(dealer: readonly Card[], player: readonly Card[]): Comparison {
  const d = evaluateHand(dealer), p = evaluateHand(player);
  validateCards([...dealer, ...player], 4, 10);
  requireRule(initialKind(dealer) === 'REGULAR' && initialKind(player) === 'REGULAR' && d.kind !== 'UNDERAGE', 'INVALID_COMPARISON_STATE');
  if (d.kind === 'FIVE_CARD' && p.kind === 'FIVE_CARD') {
    if (p.score === d.score) return { outcome: 'PUSH', reason: 'FIVE_CARD_EQUAL' };
    return p.score < d.score ? { outcome: 'WIN', reason: 'FIVE_CARD_LOWER_PLAYER' } : { outcome: 'LOSS', reason: 'FIVE_CARD_LOWER_DEALER' };
  }
  if (p.kind === 'FIVE_CARD') return { outcome: 'WIN', reason: 'PLAYER_FIVE_CARD' };
  if (d.kind === 'FIVE_CARD') return { outcome: 'LOSS', reason: 'DEALER_FIVE_CARD' };
  if (d.kind === 'BUST' && p.kind === 'BUST') return { outcome: 'PUSH', reason: 'BOTH_BUST' };
  if (p.kind === 'BUST') return { outcome: 'LOSS', reason: 'PLAYER_BUST' };
  if (d.kind === 'BUST') return { outcome: 'WIN', reason: 'DEALER_BUST' };
  if (p.kind === 'UNDERAGE') return { outcome: 'LOSS', reason: 'PLAYER_UNDERAGE' };
  if (p.score === d.score) return { outcome: 'PUSH', reason: 'EQUAL_SCORE' };
  return p.score > d.score ? { outcome: 'WIN', reason: 'PLAYER_HIGHER_SCORE' } : { outcome: 'LOSS', reason: 'DEALER_HIGHER_SCORE' };
}

export function calculateDeltas(wager: number, outcome: Outcome) {
  requireRule(Number.isInteger(wager) && wager >= 1 && wager <= 10, 'INVALID_WAGER');
  requireRule(['WIN', 'LOSS', 'PUSH'].includes(outcome), 'INVALID_INPUT');
  const playerDelta = outcome === 'WIN' ? wager : outcome === 'LOSS' ? -wager : 0;
  return { playerDelta, dealerDelta: playerDelta === 0 ? 0 : -playerDelta };
}
