import type { Snapshot } from './api.ts';
export function previewTable(full = false): Snapshot {
  const names = ['Minh Anh', 'Tuấn', 'Linh', 'Hoàng', 'Mai', 'Bạn', ...(full ? ['An', 'Phúc'] : [])];
  return {
    tableVersion: '1', periodId: 'preview-period', state: 'PLAYING', serverTime: Date.now(), seatCount: names.length, maxPlayers: 8, canJoin: false,
    ownUser: { id: 'p5', username: 'ban', displayName: 'Bạn', balance: '12' },
    dealerUserId: 'p0', canStart: false, transfers: [],
    seats: names.map((name, index) => ({ userId: `p${index}`, username: `user${index}`, displayName: name,
      seatIndex: index, wager: index === 0 ? null : 5, ready: false, online: true, leaveAfterRound: false })),
    round: { id: 'preview', phase: 'PLAYER_TURNS', version: 1, dealerUserId: 'p0',
      turn: { id: 'preview-turn', userId: full ? 'p0' : 'p5', openedAt: Date.now(), deadlineAt: Date.now() + 60000 },
      players: names.map((_, index) => ({ userId: `p${index}`, seat: index, role: index === 0 ? 'DEALER' : 'PLAYER', wager: index === 0 ? null : 5,
        cardCount: index === 5 && full ? 5 : 2, cards: index === 5 ? (full ? [{ rank: 'A', suit: 'spades' }, { rank: '2', suit: 'hearts' }, { rank: '3', suit: 'clubs' }, { rank: '4', suit: 'diamonds' }, { rank: 'K', suit: 'hearts' }] : [{ rank: 'A', suit: 'spades' }, { rank: '7', suit: 'hearts' }]) : null,
        hand: index === 5 ? { score: full ? 20 : 18, kind: full ? 'FIVE_CARD' : 'REGULAR' } : null, status: index === 5 ? full ? 'CLOSED' : 'ACTIVE' : index < 3 ? 'CLOSED' : 'WAITING' })),
      results: [], allowedActions: { hit: !full, stand: !full, inspectPlayerIds: [] },
    },
  };
}
