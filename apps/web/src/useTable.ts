import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type { LiveCommand, CommandAck } from '../../server/src/live-contracts.ts';
import { errorText } from './api.ts';
import type { Snapshot } from './api.ts';

export function useTable(userId: string | undefined, preview: Snapshot | null) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(preview);
  const [connection, setConnection] = useState<'connecting' | 'online' | 'offline' | 'revoked'>(preview ? 'online' : 'connecting');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const socket = useRef<Socket | null>(null);
  const current = useRef(snapshot);
  const pending = useRef<LiveCommand | null>(null);
  const inFlight = useRef(false);
  const offset = useRef(0);
  const lastSync = useRef(0);
  const lastClosed = useRef('');
  const sync = () => {
    if (!socket.current?.connected || Date.now() - lastSync.current < 700) return;
    lastSync.current = Date.now();
    socket.current.emit('RESYNC');
  };
  useEffect(() => {
    if (preview || !userId) return;
    const client = io({ transports: ['websocket'], withCredentials: true, autoConnect: false });
    socket.current = client;
    current.current = null; setSnapshot(null); setConnection('connecting');
    client.on('TABLE_UPDATED', (next: Snapshot) => {
      if (next.ownUser.id !== userId) return;
      if (current.current && BigInt(next.tableVersion) < BigInt(current.current.tableVersion)) return;
      current.current = next; offset.current = next.serverTime - Date.now();
      setSnapshot(next); setConnection('online');
    });
    client.on('disconnect', () => setConnection(value => value === 'revoked' ? value : 'offline'));
    client.on('connect_error', (error: Error) => {
      setConnection(error.message === 'AUTH_REQUIRED' ? 'revoked' : 'offline');
      if (error.message === 'AUTH_REQUIRED') setMessage(errorText('AUTH_REQUIRED'));
    });
    client.on('CONTROL_REVOKED', () => { setConnection('revoked'); setMessage(errorText('CONTROL_REVOKED')); });
    client.on('RESYNC_REQUIRED', sync);
    client.on('PERIOD_CLOSED', (event: { settlementId: string }) => {
      if (event.settlementId === lastClosed.current) return;
      lastClosed.current = event.settlementId;
      setMessage('Đã chốt kỳ. Số dư về 0 xu. Bạn có thể xem khoản trả hoặc nhận trong sổ xu.');
    });
    const visible = () => { if (document.visibilityState === 'visible') sync(); };
    document.addEventListener('visibilitychange', visible);
    client.connect();
    return () => { document.removeEventListener('visibilitychange', visible); client.removeAllListeners(); client.disconnect(); socket.current = null; };
  }, [userId, preview]);

  async function transmit(command: LiveCommand) {
    if (!socket.current?.connected || inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try {
      const ack = await socket.current.timeout(8000).emitWithAck('COMMAND', command) as CommandAck;
      pending.current = null; setUncertain(false);
      if (!ack.ok) setMessage(errorText(ack.error?.code ?? 'UNKNOWN'));
      // An unsuccessful action can still commit a timeout; always resync.
      sync();
    } catch {
      setUncertain(true);
      setMessage('Chưa nhận được xác nhận. Gửi lại yêu cầu cũ để kiểm tra, không tạo thao tác mới.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  function send(type: LiveCommand['type'], payload: Record<string, unknown> = {}) {
    if (preview) { setMessage('Đây là bàn minh hoạ. Đăng nhập để chơi cùng bạn bè nhé.'); return; }
    if (!current.current || connection !== 'online' || !socket.current?.connected || pending.current || inFlight.current) return;
    const view = current.current;
    const command = { commandId: crypto.randomUUID(), type, expectedTableVersion: view.tableVersion, payload,
      ...(['HIT', 'STAND', 'INSPECT'].includes(type) && view.round ? {
        roundId: view.round.id, expectedRoundVersion: view.round.version,
        ...(type !== 'INSPECT' ? { turnId: view.round.turn?.id } : {}),
      } : {}),
    } as LiveCommand;
    pending.current = command;
    void transmit(command);
  }
  return { snapshot, connection, busy, uncertain, message, setMessage, send,
    retry: () => { if (pending.current) void transmit(pending.current); },
    reconnect: () => { if (connection !== 'revoked') socket.current?.connect(); },
    serverNow: () => Date.now() + offset.current,
  };
}
