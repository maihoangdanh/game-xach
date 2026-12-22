import { z } from 'zod';
import { ServiceError } from './errors.ts';

const id=z.string().min(1).max(128).regex(/^[a-zA-Z0-9:_-]+$/);
const version=z.union([z.string().regex(/^(0|[1-9][0-9]{0,18})$/),z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)]).transform(String);
const base={commandId:id,expectedTableVersion:version};
const empty=z.strictObject({});
const basic=(type:string,payload:z.ZodType)=>z.strictObject({...base,type:z.literal(type),payload});
export const commandSchema=z.discriminatedUnion('type',[
  basic('JOIN_TABLE',z.strictObject({seatIndex:z.number().int().min(0).max(7)})),
  basic('LEAVE_TABLE',empty),basic('SET_WAGER',z.strictObject({amount:z.number().int().min(1).max(10)})),
  basic('SET_READY',z.strictObject({ready:z.boolean()})),basic('CLAIM_DEALER',empty),
  basic('REQUEST_DEALER',empty),basic('START_ROUND',empty),
  basic('APPROVE_DEALER_TRANSFER',z.strictObject({transferId:z.uuid()})),
  basic('ACCEPT_DEALER_TRANSFER',z.strictObject({transferId:z.uuid()})),
  basic('CANCEL_DEALER_TRANSFER',z.strictObject({transferId:z.uuid()})),
  z.strictObject({...base,type:z.literal('HIT'),roundId:id,expectedRoundVersion:z.number().int().positive(),turnId:id,payload:empty}),
  z.strictObject({...base,type:z.literal('STAND'),roundId:id,expectedRoundVersion:z.number().int().positive(),turnId:id,payload:empty}),
  z.strictObject({...base,type:z.literal('INSPECT'),roundId:id,expectedRoundVersion:z.number().int().positive(),payload:z.strictObject({playerUserId:z.uuid()})}),
]);
// Preserve discriminated payload types (the generic helper above is used only for validation).
export type LiveCommand={commandId:string;expectedTableVersion:string}&(
  |{type:'JOIN_TABLE';payload:{seatIndex:number}}
  |{type:'SET_WAGER';payload:{amount:number}}
  |{type:'SET_READY';payload:{ready:boolean}}
  |{type:'LEAVE_TABLE'|'CLAIM_DEALER'|'REQUEST_DEALER'|'START_ROUND';payload:Record<string,never>}
  |{type:'APPROVE_DEALER_TRANSFER'|'ACCEPT_DEALER_TRANSFER'|'CANCEL_DEALER_TRANSFER';payload:{transferId:string}}
  |{type:'HIT'|'STAND';roundId:string;expectedRoundVersion:number;turnId:string;payload:Record<string,never>}
  |{type:'INSPECT';roundId:string;expectedRoundVersion:number;payload:{playerUserId:string}}
);
export function parseCommand(value:unknown):LiveCommand {
  const parsed=commandSchema.safeParse(value);
  if(!parsed.success)throw new ServiceError('INVALID_INPUT',400);
  return parsed.data as LiveCommand;
}
export interface CommandAck {
  commandId:string;ok:boolean;tableVersion?:string;roundVersion?:number;
  result?:unknown;error?:{code:string};
}
