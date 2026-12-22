import { reduceRound, startRound } from '../src/index.ts';
import { createShuffledDeck } from '../src/random.node.ts';

// Local server-side demonstration, not a browser endpoint. Uses the production shuffle adapter.
let state = startRound({
  id: 'demo-round', now: 0, dealerUserId: 'dealer', deck: createShuffledDeck(),
  players: [
    { userId: 'dealer', seat: 0, wager: null },
    { userId: 'an', seat: 1, wager: 5 },
    { userId: 'binh', seat: 2, wager: 10 },
    { userId: 'cuong', seat: 3, wager: 7 },
  ],
});
while (state.turn) {
  const transition = reduceRound(state,{ type: 'TIMEOUT', roundId: state.id, turnId: state.turn.id },state.turn.deadlineAt);
  if (transition.error) throw new Error(transition.error);
  state = transition.state;
}
console.table(state.results.map(r => ({ player: r.playerUserId, wager: r.wager, outcome: r.outcome, delta: r.playerDelta })));
console.log(`Phase: ${state.phase}; results: ${state.results.length}; net delta: ${state.results.reduce((sum,r) => sum+r.playerDelta+r.dealerDelta,0)}`);
