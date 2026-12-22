import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode, CSSProperties } from 'react';
import type { Card as CardData } from '@xi-dach/game-engine';
import { api, ApiError, coins } from './api.ts';
import type { User, Snapshot, HistoryPage, HistoryDetail, DealerView } from './api.ts';
import { useTable } from './useTable.ts';
import { previewTable } from './preview.ts';
import { Settlements } from './Settlements.tsx';

const suitIcons = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const suits = { spades: 'bích', hearts: 'cơ', diamonds: 'rô', clubs: 'chuồn' };
function Card({ card, small = false }: { card?: CardData; small?: boolean }) {
  return <div className={`card ${small ? 'small' : ''} ${card ? '' : 'back'} ${card && ['hearts', 'diamonds'].includes(card.suit) ? 'red' : ''}`}
    aria-label={card ? `${card.rank} ${suits[card.suit]}` : 'Bài úp'} role="img">
    {card ? <><span className="card-corner">{card.rank}<i>{suitIcons[card.suit]}</i></span><b>{suitIcons[card.suit]}</b><span className="card-corner bottom">{card.rank}<i>{suitIcons[card.suit]}</i></span></> : <span>♠</span>}
  </div>;
}
function Icon({ name }: { name: 'table' | 'history' | 'book' | 'arrow' | 'exit' | 'people' }) {
  const paths = { table: 'M4 7h16v10H4z M8 7V4m8 3V4M8 17v3m8-3v3', history: 'M3 11a9 9 0 1 1 3 8 M3 4v7h7 M12 7v5l3 2', book: 'M12 5v15M12 5C9 3 5 3 3 4v14c3-1 6-1 9 2 3-3 6-3 9-2V4c-2-1-6-1-9 1Z', arrow: 'M5 12h14m-6-6 6 6-6 6', exit: 'M9 4H4v16h5m5-13 5 5-5 5m-6-5h11', people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m17 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8' };
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
function Brand() { return <a href="/" className="brand" aria-label="Xì Dách, trang chủ"><span className="brand-mark">♠</span><span>Xì Dách<i>HỘI BẠN LÊN BÀN</i></span></a>; }
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close(); }, []);
  return <dialog ref={dialog} onCancel={close} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Đóng">×</button></div>{children}
  </dialog>;
}
function Rules() {
  return <div className="rules"><p className="muted">Luật bàn chung · xi-dach-v1</p><div className="rule-highlight"><strong>16 — 21</strong><span>Đủ 16 điểm mới dằn. Cố gắng không quá 21.</span></div>
    <h3>Hai lá đầu tiên</h3><p>AA là xì bàn. A cùng 10, J, Q hoặc K là xì dách. Bài đặc biệt được xử trước khi bốc thêm.</p>
    <h3>Bốc hay dằn?</h3><p>Lần lượt từng người, nhà cái sau cùng. Mỗi lượt có 60 giây; bốc thêm không đặt lại đồng hồ. Điểm Át được server tự tính là 1, 10 hoặc 11 để có tổng tốt nhất không quá 21.</p>
    <h3>Ngũ linh & xét bài</h3><p>5 lá có tổng dưới 21 là ngũ linh, kể cả dưới 16. Hai ngũ linh thì ít điểm hơn thắng. Đủ 5 lá phải ngửa bài. Nhà cái đủ tuổi có thể xét sớm; kết quả giữ nguyên theo bài cái lúc xét.</p>
    <h3>Xu và chỗ ngồi</h3><p>Cược 1–10 xu, thắng cộng và thua trừ đúng mức cược; hòa không đổi xu. Số dư có thể âm. Chỉ vào mới và chuyển cái khi bàn nghỉ. Mất mạng trong ván vẫn giữ ghế; hết giờ server tự xử lý lượt.</p>
  </div>;
}
function AuthScreen({ signedIn }: { signedIn: (user: User) => void }) {
  const [register, setRegister] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [rules, setRules] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    const credentials = { username: String(form.get('username')), password: String(form.get('password')) };
    try {
      if (register) await api('/api/auth/register', { ...credentials, displayName: String(form.get('displayName')) });
      signedIn(await api<User>('/api/auth/login', credentials));
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Chưa kết nối được bàn chơi. Kiểm tra server rồi thử lại nhé.'); }
    finally { setBusy(false); }
  }
  return <div className="landing"><header className="topbar"><Brand/><button className="text-button" onClick={() => setRules(true)}>Luật chơi <Icon name="arrow"/></button></header>
    <main className="welcome"><section className="welcome-story"><span className="eyebrow">MỘT BÀN CHUNG. NHIỀU NIỀM VUI.</span><h1>Hội bạn đủ mặt.<br/><em>Lên bàn thôi.</em></h1><p>Một ván xì dách, một chút hồi hộp.<br/>Chơi cùng nhau, ghi điểm rõ ràng.</p>
      <div className="welcome-art" aria-label="Minh hoạ bài xì dách"><div className="art-ring"/><div className="art-cards"><Card card={{ rank: 'A', suit: 'spades' }}/><Card card={{ rank: 'K', suit: 'hearts' }}/></div><span className="art-chip">10</span><span className="art-caption">CHÚT MAY MẮN CHO HÔM NAY ♣</span></div>
      <div className="welcome-facts"><span><b>02–08</b> người cùng bàn</span><span><b>10 xu</b> cược tối đa</span><span><b>60 giây</b> mỗi lượt</span></div>
    </section><section className="auth-panel"><span className="eyebrow">CHÀO BẠN TRỞ LẠI</span><h2>{register ? 'Làm quen nhé.' : 'Ghế đang chờ bạn.'}</h2><p className="muted">{register ? 'Tạo tài khoản để bắt đầu với 0 xu.' : 'Đăng nhập để vào bàn cùng hội bạn.'}</p>
      <div className="auth-tabs"><button className={!register ? 'selected' : ''} onClick={() => { setRegister(false); setError(''); }}>Đăng nhập</button><button className={register ? 'selected' : ''} onClick={() => { setRegister(true); setError(''); }}>Tạo tài khoản</button></div>
      <form onSubmit={event => void submit(event)}>
        {register && <label>Tên trên bàn<input name="displayName" placeholder="Bạn muốn mọi người gọi là gì?" autoComplete="nickname" maxLength={40} required/></label>}
        <label>Tên đăng nhập<input name="username" placeholder="Ví dụ: minhanh" autoComplete="username" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_]+"/></label>
        <label>Mật khẩu<input name="password" type="password" placeholder={register ? 'Ít nhất 10 ký tự' : 'Nhập mật khẩu của bạn'} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 10 : 1} maxLength={128}/></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary full" disabled={busy}>{busy ? 'Đang kết nối…' : register ? 'Tạo tài khoản & vào bàn' : 'Vào bàn thôi'}<Icon name="arrow"/></button>
      </form><div className="auth-divider"><span>hoặc xem trước</span></div><a className="secondary full" href="/?demo=1">Khám phá giao diện <span>↗</span></a><p className="auth-note">Mỗi tài khoản là một người chơi.<br/>Bài của bạn, chỉ bạn được xem.</p>
    </section></main><footer className="landing-footer"><span>♠ Một bàn bài. Một hội bạn.</span><span>Chơi vui · Tính điểm minh bạch</span></footer>{rules && <Modal title="Luật chơi bàn mình" close={() => setRules(false)}><Rules/></Modal>}
  </div>;
}

function History({ userId }: { userId: string }) {
  const [page, setPage] = useState<HistoryPage | null>(null), [detail, setDetail] = useState<HistoryDetail | null>(null);
  const [dealer, setDealer] = useState<DealerView | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  async function load(cursor?: string) {
    setLoading(true); setError('');
    try { const next = await api<HistoryPage>(`/api/me/rounds${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`); setPage(old => ({ ...next, items: cursor ? [...old?.items ?? [], ...next.items] : next.items })); }
    catch { setError('Chưa tải được lịch sử. Thử lại nhé.'); } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  async function show(id: string) {
    setError(''); setDealer(null);
    try { setDetail(await api<HistoryDetail>(`/api/rounds/${encodeURIComponent(id)}`)); } catch { setError('Không tải được chi tiết ván.'); }
  }
  async function showDealer(id: string) {
    try { setDealer(await api<DealerView>(`/api/results/${encodeURIComponent(id)}/dealer-snapshot`)); } catch { setError('Không xem được bài cái của kết quả này.'); }
  }
  return <div className="history">
    {error && <p className="error" role="alert">{error}<button className="text-button" onClick={() => void load()}>Thử lại</button></p>}
    {detail ? <><button className="text-button" onClick={() => { setDetail(null); setDealer(null); }}>← Danh sách ván</button><h3>{detail.phase === 'ABORTED' ? 'Ván đã hủy · xu đã hoàn' : detail.phase === 'COMPLETED' ? 'Ván đã kết thúc' : 'Ván đang chơi'}</h3>
      {detail.players.map(player => <div className="history-player" key={player.userId}><strong>{(player.name as { displayName: string }).displayName}{player.role === 'DEALER' && ' · Cái'}</strong><div className="mini-hand">{player.cards ? player.cards.map((card, i) => <Card key={i} card={card} small/>) : <span className="muted">Bài kín</span>}</div>
        {detail.results.filter(result => result.playerUserId === player.userId).map(result => <span key={result.id}>{result.voided ? 'Đã hoàn xu' : `${coins(result.playerDelta)} xu`}{result.playerUserId === userId && <button className="text-button" onClick={() => void showDealer(result.id)}>Xem bài cái lúc xét</button>}</span>)}
      </div>)}{dealer && <div className="dealer-snapshot"><h3>Bài cái tại lần xét của bạn</h3><div className="mini-hand">{dealer.cards.map((card, i) => <Card key={i} card={card} small/>)}</div><p>{dealer.hand.score} điểm {dealer.voided ? '· Kết quả đã hủy' : ''}</p></div>}</> : <>
      {!page?.items.length && !loading && !error && <div className="empty-state"><Icon name="history"/><h3>Ván đầu đang chờ.</h3><p>Lịch sử sẽ xuất hiện khi bạn tham gia chơi.</p></div>}
      {page?.items.map((round: { id: string; started_at: string; role: string; phase: string; wager: number | null }) => <button className="history-row" key={round.id} onClick={() => void show(round.id)}><span><strong>{new Date(round.started_at).toLocaleString('vi-VN')}</strong><small>{round.role === 'DEALER' ? 'Nhà cái' : `Cược ${round.wager} xu`} · {round.phase === 'COMPLETED' ? 'Đã kết thúc' : round.phase === 'ABORTED' ? 'Đã hủy' : 'Đang chơi'}</small></span><Icon name="arrow"/></button>)}
      {loading && <p role="status">Đang tải lịch sử…</p>}{page?.nextCursor && <button className="secondary full" disabled={loading} onClick={() => void load(page.nextCursor!)}>Xem thêm</button>}
    </>}
  </div>;
}

function Game({ user, preview, logout }: { user: User; preview: Snapshot | null; logout: () => void }) {
  const table = useTable(user.id, preview), view = table.snapshot;
  const [modal, setModal] = useState<'rules' | 'history' | 'leave' | null>(null);
  const [settlementPanel, setSettlementPanel] = useState<'admin' | 'personal' | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [dealerView, setDealerView] = useState<DealerView | null>(null);
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 500); return () => clearInterval(timer); }, []);
  const mine = view?.seats.find(seat => seat.userId === user.id);
  const round = view?.round;
  const playing = view?.state === 'PLAYING';
  const me = round?.players.find(player => player.userId === user.id);
  const isDealer = view?.dealerUserId === user.id;
  const ownTurn = round?.turn?.userId === user.id;
  const seconds = Math.max(0, Math.ceil(((round?.turn?.deadlineAt ?? 0) - (preview ? clock : table.serverNow())) / 1000));
  const disabled = table.connection !== 'online' || table.busy || table.uncertain || !!mine?.leaveAfterRound;
  const selectedWager = mine?.wager ?? 0;
  const activeName = view?.seats.find(seat => seat.userId === round?.turn?.userId)?.displayName ?? 'người chơi';
  const status = !view ? 'Đang kết nối bàn…' : playing ? (ownTurn ? 'Đến lượt của bạn' : `Lượt của ${activeName}`) : 'Sẵn sàng cho ván mới';
  const delta = round?.results.reduce((sum, result) => sum + (result.playerUserId === user.id ? result.playerDelta : round.dealerUserId === user.id ? -result.playerDelta : 0), 0) ?? 0;
  const name = (id: string) => view?.seats.find(seat => seat.userId === id)?.displayName ?? 'Người chơi';
  function leave() { if (playing) setModal('leave'); else table.send('LEAVE_TABLE'); }
  async function dealerSnapshot(id: string) {
    try { setDealerView(await api<DealerView>(`/api/results/${id}/dealer-snapshot`)); } catch { table.setMessage('Chưa tải được bài cái tại lần xét.'); }
  }
  return <div className="app-shell"><header className="topbar"><Brand/><div className="header-right"><span className={`connection ${table.connection}`}><i/>{preview ? 'Bàn minh hoạ' : table.connection === 'online' ? 'Đã kết nối' : table.connection === 'revoked' ? 'Mất quyền điều khiển' : 'Đang kết nối lại'}</span><div className="profile"><span className="avatar">{user.displayName.slice(0, 1).toUpperCase()}</span><div><b>{user.displayName}</b><small>Hôm nay chơi vui nhé</small></div></div></div></header>
    {preview && <div className="preview-bar">Đang xem giao diện minh hoạ · không phải ván thật<a href="/">Đăng nhập để chơi <span>↗</span></a></div>}
    <div className="workspace"><nav className="rail" aria-label="Điều hướng"><button className="nav-item active" aria-label="Bàn chơi" onClick={() => setModal(null)}><Icon name="table"/><span>Bàn chơi</span></button><button className="nav-item" onClick={() => setModal('history')}><Icon name="history"/><span>Lịch sử</span></button><button className="nav-item" onClick={() => setModal('rules')}><Icon name="book"/><span>Luật chơi</span></button><button className="nav-item exit" onClick={logout}><Icon name="exit"/><span>{preview ? 'Về đăng nhập' : 'Đăng xuất'}</span></button><span className="rail-suit">♣</span></nav>
    <main className="game-main" data-table-version={view?.tableVersion}><div className="page-heading"><div><span className="eyebrow">CHỖ QUEN CỦA HỘI BẠN</span><h1>Bàn mình.</h1></div><div className="room-pill"><Icon name="people"/><b>{view?.seatCount ?? 0}<span> / 8</span></b><i className="dot"/>{playing ? 'Đang chơi' : 'Đang chờ'}</div></div>
      {(table.message || table.connection === 'offline' || table.connection === 'revoked') && <div className="notice" role="alert"><span>{table.message || 'Mất kết nối. Đang thử nối lại; ghế trong ván vẫn được giữ.'}</span>{table.uncertain && <button disabled={table.busy || table.connection !== 'online'} onClick={table.retry}>Gửi lại yêu cầu cũ</button>}{table.connection === 'offline' && <button onClick={table.reconnect}>Kết nối lại</button>}{table.connection === 'revoked' && <button onClick={logout}>Về đăng nhập</button>}</div>}
      <section className={`table-room ${ownTurn ? 'your-turn' : ''}`} aria-label="Bàn chơi 8 ghế"><div className="room-meta"><span>♠ BÀN CHUNG <b>01</b></span><span>Cược tối đa <b>10 xu</b></span></div><div className="table-stage"><div className="felt"><div className="felt-line"/><div className="table-wordmark"><span className="table-suits">♠ ♥ ♣ ♦</span><strong>Xì Dách</strong><span>MỘT BÀN · ĐỦ CHUYỆN VUI</span></div><div className="center-status"><i className="dot"/>{playing ? 'Ván đang diễn ra' : 'Chọn ghế để nhập hội'}</div></div>
        {Array.from({ length: 8 }, (_, index) => {
          const seat = view?.seats.find(item => item.seatIndex === index);
          const player = round?.players.find(item => item.seat === index);
          const slot = mine ? (index - mine.seatIndex + 6 + 8) % 8 : index;
          const own = seat?.userId === user.id, active = playing && round?.turn?.userId === seat?.userId;
          return <div className={`seat slot-${slot} ${own ? 'own' : ''} ${active ? 'active' : ''} ${seat ? 'occupied' : 'empty'}`} key={index} style={{ '--seat-color': ['#b66a4e', '#647a98', '#8b75a4', '#b99a62', '#71917c', '#a97786', '#628a90', '#948367'][index] } as CSSProperties}>
            {seat ? <><div className="seat-avatar">{seat.displayName.slice(0, 1).toUpperCase()}{view?.dealerUserId === seat.userId && <span className="dealer-badge">CÁI</span>}{!seat.online && <span className="offline-mark" title="Mất kết nối">!</span>}</div><strong className="seat-name">{own && seat.displayName !== 'Bạn' ? `${seat.displayName} · Bạn` : seat.displayName}</strong><small>{seat.leaveAfterRound ? 'Rời sau ván' : !seat.online ? 'Mất kết nối' : active ? 'Đang suy nghĩ…' : playing ? (player?.status === 'CLOSED' ? 'Đã dằn / chờ xét' : player?.status === 'SETTLED' ? 'Đã xét' : 'Đang chờ') : seat.ready ? '✓ Sẵn sàng' : 'Chưa sẵn sàng'}</small>
              {playing && !own && player && <div className="seat-cards">{Array.from({ length: player.cardCount }, (_, i) => <Card key={i} {...(player.cards?.[i] ? { card: player.cards[i]! } : {})} small/>)}</div>}{seat.wager !== null && <span className="seat-wager"><i/> {seat.wager}</span>}
            </> : <button className="empty-seat" aria-label={`Ngồi ghế ${index + 1}`} disabled={disabled || !view?.canJoin} onClick={() => table.send('JOIN_TABLE', { seatIndex: index })}><span>+</span><small>{playing ? 'Chờ hết ván' : 'Ngồi đây'}</small></button>}
          </div>;
        })}
      </div><div className="room-footer"><span>♧ Bài kín, chỉ chủ bài được xem</span>{mine && <button className="text-button" disabled={disabled} onClick={leave}>Rời bàn <Icon name="exit"/></button>}</div></section>
      <section className="action-dock" aria-label="Bài và hành động của bạn"><div className="hand-section"><div className="dock-label"><span className="eyebrow">{playing ? 'BÀI CỦA BẠN' : 'CHUẨN BỊ VÀO VÁN'}</span>{playing && me?.hand && <span className="score">{me.hand.score} điểm</span>}</div>{playing && me ? <div className="your-cards">{me.cards?.map((card, i) => <Card key={i} card={card}/>)}</div> : <div className="idle-hand"><span>♠</span><p>{mine ? 'Bài mới, vận may mới.' : 'Còn ghế, còn vui.'}<small>{mine ? 'Chọn mức cược và báo sẵn sàng nhé.' : playing ? 'Ván đang chơi. Hết ván bạn có thể vào bàn.' : 'Chạm vào một ghế trống để bắt đầu.'}</small></p></div>}</div>
      <div className="controls"><div className="turn-heading"><div><span className="eyebrow">{playing ? 'MỖI LƯỢT 60 GIÂY' : 'KHÔNG VỘI, CHỜ ĐỦ BẠN'}</span><h2>{status}</h2></div>{playing && round?.turn && <span className={`timer ${seconds <= 10 ? 'urgent' : ''}`} aria-label={`Còn ${seconds} giây`}>{seconds}<small>giây</small></span>}</div>
        {playing ? <><div className="action-buttons"><button className="primary" disabled={disabled || !round?.allowedActions.hit} onClick={() => table.send('HIT')}><span>＋</span> Bốc thêm</button><button className="secondary" disabled={disabled || !round?.allowedActions.stand} onClick={() => table.send('STAND')}>Dằn bài <span>✓</span></button></div><p className="action-hint">{mine?.leaveAfterRound ? 'Bạn sẽ rời bàn khi kết thúc ván.' : !me ? 'Chờ ván kết thúc để ngồi vào bàn.' : ownTurn ? me.hand?.kind === 'UNDERAGE' ? 'Chưa đủ 16 điểm. Bạn cần bốc thêm.' : 'Bạn đã đủ tuổi. Bốc thêm hay dừng lại?' : me.status === 'SETTLED' ? 'Bạn đã được xét. Chờ hết ván nhé.' : me.status === 'CLOSED' ? 'Bạn đã dừng bốc. Chờ nhà cái xét bài.' : 'Ngồi thư giãn một chút, sắp đến lượt bạn.'}</p>{!!round?.allowedActions.inspectPlayerIds.length && <div className="inspect-actions"><span>Xét bài:</span>{round.allowedActions.inspectPlayerIds.map(id => <button className="chip-button" disabled={disabled} key={id} onClick={() => table.send('INSPECT', { playerUserId: id })}>{name(id)}</button>)}</div>}</> : mine ? isDealer ? <><button className="primary full" disabled={disabled || !view?.canStart} onClick={() => table.send('START_ROUND')}>Chia bài <Icon name="arrow"/></button><p className="action-hint">Bạn là nhà cái. Chờ tất cả nhà con sẵn sàng.</p></> : <><div className="wager-controls"><span>Đặt cược</span>{[1, 2, 5, 10].map(amount => <button key={amount} aria-pressed={selectedWager === amount} className={`wager-chip ${selectedWager === amount ? 'selected' : ''}`} disabled={disabled} onClick={() => table.send('SET_WAGER', { amount })}>{amount}</button>)}<label className="custom-wager"><span className="sr-only">Số xu khác</span><select aria-label="Số xu khác" value={selectedWager} disabled={disabled} onChange={event => table.send('SET_WAGER', { amount: Number(event.target.value) })}><option value={0} disabled>Khác</option>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1} xu</option>)}</select></label></div><button className={mine.ready ? 'secondary full' : 'primary full'} disabled={disabled || !selectedWager} onClick={() => table.send('SET_READY', { ready: !mine.ready })}>{mine.ready ? '✓ Đã sẵn sàng · Hủy' : 'Tôi sẵn sàng'}<Icon name="arrow"/></button></> : <p className="action-hint">{view?.seatCount === 8 ? 'Bàn đang đủ người. Chờ một ghế trống nhé.' : 'Chọn một ghế trên bàn. Tài khoản mới bắt đầu với 0 xu.'}</p>}
      </div></section><footer className="game-footer"><span>Chơi vui thôi. Điểm số để nhớ, hội bạn để thương.</span><span>♠ ♥ ♣ ♦</span></footer>
    </main><aside className="side-panel"><section className="balance-card"><span className="eyebrow">SỔ XU CỦA BẠN</span><div className="balance-value">{coins(view?.ownUser.balance ?? user.balance)}<span>xu</span></div><p>Thắng cộng. Thua trừ. Rõ ràng.</p><div className="balance-bottom"><span>Vốn khởi đầu</span><b>0 xu</b></div>
      {!preview && <div className="settlement-links">
        <button className="text-button" onClick={() => setSettlementPanel('personal')}>Khoản trả / nhận</button>
        {user.role === 'ADMIN' && <button className="text-button" onClick={() => setSettlementPanel('admin')}>Chốt ngày</button>}
      </div>}
    </section>
      <section className="side-section"><div className="section-heading"><h2>Trên bàn lúc này</h2><span>{view?.seatCount ?? 0} người</span></div>{view?.seats.length ? view.seats.map(seat => <div className="player-row" key={seat.userId}><span className="mini-avatar">{seat.displayName.slice(0, 1).toUpperCase()}</span><div><b>{seat.displayName}{seat.userId === user.id && ' (bạn)'}</b><small>{seat.userId === view.dealerUserId ? 'Nhà cái' : seat.online ? seat.ready ? 'Đã sẵn sàng' : 'Nhà con' : 'Mất kết nối'}</small></div><span>{seat.wager === null ? '♛' : `${seat.wager} xu`}</span></div>) : <p className="muted">{playing ? 'Bạn có thể vào bàn sau khi ván kết thúc.' : 'Hội bạn chưa vào bàn. Bạn có thể là người đầu tiên.'}</p>}
        {mine && !playing && <div className="dealer-controls">{!view?.dealerUserId ? <button className="secondary full" disabled={disabled} onClick={() => table.send('CLAIM_DEALER')}>Tôi làm cái</button> : !isDealer && <button className="text-button" disabled={disabled || !!view.transfers.find(t => t.to_user_id === user.id)} onClick={() => table.send('REQUEST_DEALER')}>♛ Xin làm cái ván sau</button>}
          {view?.transfers.filter(t => t.from_user_id === user.id || t.to_user_id === user.id).map(t => <div className="transfer" key={t.id}><p>{name(t.to_user_id)} muốn làm cái {t.status === 'APPROVED' ? '· đã được duyệt' : ''}</p><div>{t.from_user_id === user.id && t.status === 'REQUESTED' && <button disabled={disabled} onClick={() => table.send('APPROVE_DEALER_TRANSFER', { transferId: t.id })}>Đồng ý</button>}{t.to_user_id === user.id && t.status === 'APPROVED' && <button disabled={disabled} onClick={() => table.send('ACCEPT_DEALER_TRANSFER', { transferId: t.id })}>Nhận cái</button>}<button disabled={disabled} onClick={() => table.send('CANCEL_DEALER_TRANSFER', { transferId: t.id })}>Hủy đề nghị</button></div></div>)}
        </div>}
      </section>
      {round && !playing && <section className="side-section result-box" aria-live="polite"><span className="eyebrow">KẾT QUẢ VÁN VỪA RỒI</span><strong>{round.phase === 'ABORTED' ? 'Ván đã hủy' : `${coins(delta)} xu`}</strong><p>{round.phase === 'ABORTED' ? 'Xu đã được hoàn lại.' : delta > 0 ? 'Một ván đẹp. Chơi tiếp nhé?' : delta < 0 ? 'Ván sau, vận may mới.' : 'Hòa nhé. Vui là chính.'}</p>{round.results.filter(result => result.playerUserId === user.id).map(result => <button className="text-button" key={result.id} onClick={() => void dealerSnapshot(result.id)}>Xem bài cái lúc xét ↗</button>)}</section>}
      <section className="table-note"><span>♧</span><h3>Chút luật, thêm vui.</h3><p>Đủ 16 mới dằn.<br/>5 lá dưới 21 là ngũ linh.<br/>Cược tối đa 10 xu mỗi ván.</p><button className="text-button" onClick={() => setModal('rules')}>Xem luật đầy đủ <Icon name="arrow"/></button></section>
    </aside></div>
    {modal && <Modal title={modal === 'rules' ? 'Luật chơi bàn mình' : modal === 'history' ? 'Những ván đã chơi' : 'Rời bàn sau ván này?'} close={() => setModal(null)}>{modal === 'rules' ? <Rules/> : modal === 'history' ? preview ? <div className="empty-state"><h3>Đây là bàn minh hoạ.</h3><p>Đăng nhập để xem lịch sử của bạn.</p><a href="/" className="primary">Đăng nhập</a></div> : <History userId={user.id}/> : <div className="leave-confirm"><p>Ghế và cược được giữ đến hết ván. Server sẽ tự xử lý lượt còn lại của bạn.</p><button className="primary" onClick={() => { table.send('LEAVE_TABLE'); setModal(null); }}>Rời sau ván này</button><button className="text-button" onClick={() => setModal(null)}>Ở lại chơi tiếp</button></div>}</Modal>}
    {dealerView && <Modal title="Bài cái tại lần xét của bạn" close={() => setDealerView(null)}><div className="your-cards">{dealerView.cards.map((card, i) => <Card key={i} card={card}/>)}</div><p>{dealerView.hand.score} điểm{dealerView.voided && ' · Kết quả đã hủy'}</p><p className="muted">Đây là bài cái lúc xét bạn, không phải bài cái hiện tại.</p></Modal>}
    {settlementPanel && <Modal title={settlementPanel === 'admin' ? 'Chốt ngày' : 'Khoản trả và nhận của bạn'} close={() => setSettlementPanel(null)}>
      <Settlements admin={settlementPanel === 'admin'} canPreview={view?.state === 'IDLE'} userId={user.id}/>
    </Modal>}
  </div>;
}

export default function App() {
  const [preview] = useState(() => new URLSearchParams(location.search).get('demo') === '1' ? previewTable(new URLSearchParams(location.search).get('full') === '1') : null);
  const [user, setUser] = useState<User | null>(preview ? { ...preview.ownUser, role: 'USER' } : null);
  const [loading, setLoading] = useState(!preview), [error, setError] = useState('');
  useEffect(() => { if (preview) return; let active = true; void api<User>('/api/me').then(value => { if (active) setUser(value); }).catch(() => {}).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [preview]);
  async function logout() {
    if (preview) { location.href = '/'; return; }
    try { await api('/api/auth/logout', {}); setUser(null); }
    catch (cause) { if (cause instanceof ApiError && cause.code === 'AUTH_REQUIRED') setUser(null); else setError('Chưa đăng xuất được. Vui lòng thử lại.'); }
  }
  if (loading) return <div className="loading-screen"><Brand/><p>Đang chuẩn bị bàn…</p></div>;
  return <>{error && <div className="notice" role="alert">{error}<button onClick={() => setError('')}>Đóng</button></div>}{user ? <Game key={user.id} user={user} preview={preview} logout={() => void logout()}/> : <AuthScreen signedIn={setUser}/>}</>;
}
