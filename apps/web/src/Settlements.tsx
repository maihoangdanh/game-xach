import { useEffect, useState } from 'react';
import type { PersonalSettlement, Settlement, SettlementHeader, SettlementPreview } from '../../server/src/settlement.ts';
import { api, ApiError, coins } from './api.ts';

type Page<T> = { items: T[]; nextCursor: string | null };
const date = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
});

function Breakdown({ value }: { value: Settlement | SettlementPreview }) {
  const names = new Map(value.lines.map(line => [line.userId, line.displayName]));
  const end = 'closedAt' in value ? value.closedAt : value.previewedAt;
  return <div className="settlement-breakdown">
    <p>{date.format(new Date(value.openedAt))} – {date.format(new Date(end))} (giờ Việt Nam)</p>
    <p>{value.completedRoundCount} ván hoàn tất · {value.abortedRoundCount} ván hủy</p>
    <p>Tổng được nhận <strong>{value.totalReceivable} xu</strong> · Tổng phải trả <strong>{value.totalPayable} xu</strong></p>
    <div className="settlement-scroll">
      <table>
        <thead><tr><th>Người chơi</th><th>Thắng</th><th>Thua</th><th>Xu trước reset</th></tr></thead>
        <tbody>{value.lines.map(line => <tr key={line.userId}>
          <th scope="row">{line.displayName} <small>@{line.username}</small></th>
          <td>{line.grossWins}</td><td>{line.grossLosses}</td><td>{coins(line.net)} xu</td>
        </tr>)}</tbody>
      </table>
    </div>
    <h3>Ai trả ai</h3>
    {value.transfers.length ? <ul>{value.transfers.map(transfer => <li key={`${transfer.payerUserId}:${transfer.receiverUserId}`}>
      {names.get(transfer.payerUserId)} trả {names.get(transfer.receiverUserId)} <strong>{transfer.amount} xu</strong>
    </li>)}</ul> : <p>Không có khoản phải trả.</p>}
  </div>;
}

export function Settlements({ admin, canPreview, userId }: { admin: boolean; canPreview: boolean; userId: string }) {
  const [page, setPage] = useState<Page<SettlementHeader | PersonalSettlement> | null>(null);
  const [preview, setPreview] = useState<SettlementPreview | null>(null);
  const [record, setRecord] = useState<Settlement | null>(null);
  const [commandId, setCommandId] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = admin ? '/api/admin/settlements' : '/api/me/settlements';

  async function load(cursor?: string) {
    setBusy(true);
    setError('');
    try {
      const next = await api<Page<SettlementHeader | PersonalSettlement>>(endpoint +
        (cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''));
      setPage(previous => ({ ...next, items: [...(cursor ? previous?.items ?? [] : []), ...next.items] }));
    } catch {
      setError('Chưa tải được lịch sử chốt ngày.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [endpoint]);

  async function showPreview() {
    setError('');
    setBusy(true);
    try {
      const result = await api<SettlementPreview>('/api/admin/settlement-previews', {});
      setRecord(null);
      setPreview(result);
      setCommandId(crypto.randomUUID());
      setConfirmed(false);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Chưa tải được bản xem trước.');
    } finally {
      setBusy(false);
    }
  }
  async function closePeriod() {
    if (!preview || !commandId || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Settlement>(endpoint, { previewId: preview.previewId, commandId });
      setPreview(null);
      setUncertain(false);
      setConfirmed(true);
      setRecord(result);
    } catch (cause) {
      if (cause instanceof ApiError && ['PREVIEW_STALE', 'ROUND_IN_PROGRESS', 'IDEMPOTENCY_CONFLICT'].includes(cause.code)) {
        setPreview(null);
        setUncertain(false);
        setError(cause.message);
      } else {
        setUncertain(true);
        setError('Chưa xác nhận được kết quả. Gửi lại yêu cầu cũ để kiểm tra.');
      }
    } finally {
      setBusy(false);
    }
  }
  async function showRecord(id: string) {
    setBusy(true);
    setError('');
    try {
      setRecord(await api<Settlement>(`${endpoint}/${id}`));
      setConfirmed(false);
    } catch {
      setError('Chưa tải được chi tiết bản chốt.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="settlements">
    {error && <p className="error" role="alert">{error}</p>}
    {preview ? <>
      <h3>Xem trước kỳ hiện tại</h3>
      <Breakdown value={preview}/>
      <p>Sau khi xác nhận, hệ thống lưu các khoản trên và đưa số dư của mọi tài khoản về 0 xu.</p>
      <button className="primary full" disabled={busy || (!canPreview && !uncertain)} onClick={() => void closePeriod()}>
        {uncertain ? 'Gửi lại yêu cầu cũ' : 'Xác nhận chốt và reset xu'}
      </button>
      {!canPreview && !uncertain && <p>Chờ ván hiện tại kết thúc.</p>}
      <button className="text-button" disabled={busy} onClick={() => {
        setPreview(null);
        setUncertain(false);
        void load();
      }}>Về lịch sử chốt ngày</button>
    </> : record ? <>
      {confirmed && <p role="status">Đã chốt kỳ. Số dư hiện tại đã được đặt về 0 xu.</p>}
      <h3>{record.localDate} · Kỳ {record.dailySequence}</h3>
      <Breakdown value={record}/>
      <button className="text-button" onClick={() => { setRecord(null); void load(); }}>Về lịch sử chốt ngày</button>
    </> : <>
      {admin && <>
        <button className="primary full" disabled={busy || !canPreview} onClick={() => void showPreview()}>Xem trước khi chốt</button>
        {!canPreview && <p>Chờ ván hiện tại kết thúc.</p>}
      </>}
      {busy && <p role="status">Đang tải…</p>}
      {page?.items.length === 0 && <p>Chưa có kỳ đã chốt.</p>}
      {page?.items.map(item => 'period' in item ? <section key={item.period.id} className="personal-settlement">
        <h3>{item.period.localDate} · Kỳ {item.period.dailySequence}</h3>
        <p>Xu trước reset <strong>{coins(item.line.net)} xu</strong></p>
        {item.transfers.length ? <ul>{item.transfers.map(transfer =>
          <li key={`${transfer.payerUserId}:${transfer.receiverUserId}`}>
            {transfer.payerUserId === userId ? 'Trả cho' : 'Nhận từ'} {transfer.counterpartyName} <strong>{transfer.amount} xu</strong>
          </li>)}</ul> : <p>Không có khoản phải trả hoặc nhận.</p>}
      </section> : <button className="history-row" key={item.id} disabled={busy} onClick={() => void showRecord(item.id)}>
        <span>{item.localDate} · Kỳ {item.dailySequence}</span><span>{item.totalPayable} xu ↗</span>
      </button>)}
      {page?.nextCursor && <button className="secondary full" disabled={busy} onClick={() => void load(page.nextCursor!)}>Xem thêm</button>}
      {!page && error && <button className="text-button" onClick={() => void load()}>Thử tải lại</button>}
    </>}
  </div>;
}
