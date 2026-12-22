import type { Pool } from 'pg';
import type { RoundResult, RoundState } from '@xi-dach/game-engine';
import { authenticate } from './auth.ts';
import { ensure } from './errors.ts';

export class HistoryService {
  readonly pool: Pool;
  readonly clock: () => number;
  constructor(pool: Pool, clock: () => number = Date.now) { this.pool=pool; this.clock=clock; }
  async list(token: string, cursor?: string) {
    const user = await authenticate(this.pool,token,this.clock());
    if (cursor) ensure(/^[a-zA-Z0-9-]{1,100}$/.test(cursor),'INVALID_INPUT',400);
    const rows = await this.pool.query(`SELECT r.id,r.phase,r.started_at,r.ended_at,p.role,p.wager
      FROM rounds r JOIN round_participants p ON p.round_id=r.id
      WHERE p.user_id=$1 AND ($2::text IS NULL OR (r.started_at,r.id)<(
        SELECT anchor.started_at,anchor.id FROM rounds anchor JOIN round_participants ap ON ap.round_id=anchor.id WHERE anchor.id=$2 AND ap.user_id=$1))
      ORDER BY r.started_at DESC,r.id DESC LIMIT 26`,[user.id,cursor ?? null]);
    const page=rows.rows.slice(0,25);
    return {items:page,nextCursor:rows.rows.length>25 ? page.at(-1)!.id as string : null};
  }
  async detail(token: string, id: string) {
    const user = await authenticate(this.pool,token,this.clock());
    const found = await this.pool.query<{phase:string;state_private:RoundState;started_at:Date;ended_at:Date|null}>('SELECT phase,state_private,started_at,ended_at FROM rounds WHERE id=$1 AND EXISTS(SELECT 1 FROM round_participants WHERE round_id=$1 AND user_id=$2)',[id,user.id]);
    const row=found.rows[0]; ensure(row,'ROUND_NOT_FOUND',404);
    const members = await this.pool.query<{user_id:string;seat:number;role:string;wager:number|null;name_snapshot:unknown}>('SELECT user_id,seat,role,wager,name_snapshot FROM round_participants WHERE round_id=$1 ORDER BY seat',[id]);
    const results = await this.pool.query<{id:string;player_user_id:string;outcome:string;wager:number;private_snapshot:RoundResult}>('SELECT id,player_user_id,outcome,wager,private_snapshot FROM round_results WHERE round_id=$1',[id]);
    return {
      id,phase:row.phase,startedAt:row.started_at,endedAt:row.ended_at,
      players:members.rows.map(p=>{
        const cards = row.phase === 'ABORTED' ? null : row.state_private.players.find(s=>s.userId===p.user_id);
        return {userId:p.user_id,seat:p.seat,role:p.role,wager:p.wager,name:p.name_snapshot,
          cardCount:cards?.cards.length ?? null,cards:cards && (cards.revealed || user.id===p.user_id) ? cards.cards : null};
      }),
      results:results.rows.map(r=>({id:r.id,playerUserId:r.player_user_id,outcome:r.outcome,wager:r.wager,voided:row.phase==='ABORTED',playerDelta:row.phase==='ABORTED'?0:r.private_snapshot.playerDelta})),
    };
  }
  async dealerSnapshot(token: string, resultId: string) {
    ensure(/^[0-9a-f-]{36}$/i.test(resultId),'INVALID_INPUT',400);
    const user=await authenticate(this.pool,token,this.clock());
    const row=(await this.pool.query<{private_snapshot:RoundResult;phase:string}>(`SELECT rr.private_snapshot,r.phase FROM round_results rr JOIN rounds r ON r.id=rr.round_id WHERE rr.id=$1 AND rr.player_user_id=$2`,[resultId,user.id])).rows[0];
    ensure(row,'FORBIDDEN',403);
    return {cards:row.private_snapshot.dealerCards,hand:row.private_snapshot.dealerHand,reason:row.private_snapshot.reason,voided:row.phase==='ABORTED'};
  }
}
