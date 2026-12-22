import { allowedActions, evaluateHand } from '@xi-dach/game-engine';
import type { RoundState, RoundResult } from '@xi-dach/game-engine';
import type { Pool } from 'pg';
import { transaction } from './database.ts';
import { authenticate } from './auth.ts';
import type { LiveTableRow } from './table-state.ts';

export async function tableSnapshot(pool:Pool,token:string,now:number) {
  return transaction(pool,async client=>{
    const table=(await client.query<LiveTableRow>('SELECT * FROM game_table WHERE id=1 FOR SHARE')).rows[0]!;
    const actor=await authenticate(client,token,now,true);
    const seats=(await client.query<{user_id:string;seat_index:number;wager:number|null;ready:boolean;leave_after_round:boolean;username:string;display_name:string;online:boolean}>(`SELECT s.*,u.username,u.display_name,EXISTS(
      SELECT 1 FROM live_connections c JOIN sessions sess ON sess.id=c.session_id WHERE c.user_id=s.user_id AND c.lease_until>$1 AND sess.revoked_at IS NULL AND sess.expires_at>$1) AS online
      FROM seats s JOIN users u ON u.id=s.user_id ORDER BY seat_index`,[new Date(now)])).rows;
    const mine=seats.find(s=>s.user_id===actor.id);
    const roundId=table.active_round_id??table.last_round_id;
    const membership=roundId?(await client.query('SELECT 1 FROM round_participants WHERE round_id=$1 AND user_id=$2',[roundId,actor.id])).rowCount:0;
    const base={tableVersion:table.version,state:table.state,serverTime:now,seatCount:seats.length,maxPlayers:8,canJoin:table.state==='IDLE' && seats.length<8 && !mine,ownUser:{id:actor.id,username:actor.username,displayName:actor.displayName,balance:actor.balance}};
    // A waiting account gets no live participants, cards, wagers, turn or results.
    if(table.state!=='IDLE' && !membership)return {...base,seats:[],round:null,dealerUserId:null,canStart:false,transfers:[]};
    let round=null;
    if(roundId && membership) {
      const row=(await client.query<{id:string;phase:string;version:number;state_private:RoundState}>('SELECT id,phase,version,state_private FROM rounds WHERE id=$1',[roundId])).rows[0]!;
      const state=row.state_private;
      const results=(await client.query<{id:string;private_snapshot:RoundResult}>('SELECT id,private_snapshot FROM round_results WHERE round_id=$1 ORDER BY settled_at,id',[roundId])).rows;
      const dealer=row.phase==='ABORTED'?undefined:state.players.find(p=>p.userId===state.dealerUserId);
      round={id:row.id,phase:row.phase,version:row.version,
        dealerUserId:row.phase==='ABORTED'?null:state.dealerUserId,
        turn:row.phase==='ABORTED'?null:state.turn,
        players:row.phase==='ABORTED'?[]:state.players.map(p=>({userId:p.userId,seat:p.seat,role:p.role,wager:p.wager,cardCount:p.cards.length,
          cards:p.revealed || p.userId===actor.id?p.cards:null,
          hand:p.revealed || p.userId===actor.id?evaluateHand(p.cards):null,
          status:state.results.some(r=>r.playerUserId===p.userId)?'SETTLED':p.turnStatus})),
        results:results.map(({id,private_snapshot:r})=>({id,playerUserId:r.playerUserId,outcome:r.outcome,wager:r.wager,playerDelta:row.phase==='ABORTED'?0:r.playerDelta,voided:row.phase==='ABORTED',
          ...(row.phase!=='ABORTED' && (actor.id===state.dealerUserId || dealer?.revealed)?{reason:r.reason}:{})})),
        allowedActions:row.phase==='ABORTED' || mine?.leave_after_round?{hit:false,stand:false,inspectPlayerIds:[]}:allowedActions(state,actor.id,now),
      };
    }
    const transfers=mine && table.state==='IDLE'?(await client.query('SELECT id,from_user_id,to_user_id,status FROM dealer_transfers WHERE status IN (\'REQUESTED\',\'APPROVED\') ORDER BY created_at,id')).rows:[];
    return {...base,periodId:table.current_period_id,dealerUserId:table.dealer_user_id,
      seats:seats.map(s=>({userId:s.user_id,seatIndex:s.seat_index,username:s.username,displayName:s.display_name,wager:s.user_id===table.dealer_user_id?null:s.wager,ready:s.ready,online:s.online,leaveAfterRound:s.leave_after_round})),
      canStart:table.state==='IDLE' && table.dealer_user_id===actor.id && seats.length>=2 && seats.every(s=>s.online && (s.user_id===actor.id || (s.ready && s.wager!==null))),
      round,transfers};
  });
}
