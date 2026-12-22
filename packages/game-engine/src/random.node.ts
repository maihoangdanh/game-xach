import { randomInt } from 'node:crypto';
import { createDeck, shuffleDeck } from './cards.ts';

/** Server-only adapter. The pure engine has no ambient randomness or clock. */
export function createShuffledDeck() {
  return shuffleDeck(createDeck(), maxExclusive => randomInt(maxExclusive));
}
