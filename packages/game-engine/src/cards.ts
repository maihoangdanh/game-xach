import { RANKS, SUITS, requireRule } from './types.ts';
import type { Card } from './types.ts';

export function createDeck(): Card[] {
  return SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
}

export function validateCards(cards: readonly Card[], min: number, max: number): void {
  requireRule(Array.isArray(cards) && cards.length >= min && cards.length <= max, 'INVALID_HAND');
  const seen = new Set<string>();
  for (const card of cards) {
    requireRule(card && RANKS.includes(card.rank) && SUITS.includes(card.suit), 'INVALID_HAND');
    const key = `${card.rank}:${card.suit}`;
    requireRule(!seen.has(key), 'INVALID_HAND');
    seen.add(key);
  }
}

export function validateDeck(deck: readonly Card[]): void {
  try { validateCards(deck, 52, 52); }
  catch { requireRule(false, 'INVALID_DECK'); }
}

/** Pure Fisher–Yates with injected, exclusive-upper-bound random integer source. */
export function shuffleDeck(deck: readonly Card[], randomInt: (maxExclusive: number) => number): Card[] {
  validateDeck(deck);
  const shuffled = deck.map(card => ({ ...card }));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    requireRule(Number.isInteger(j) && j >= 0 && j <= i, 'INVALID_INPUT');
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled;
}
