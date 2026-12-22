import type { UserView } from '../../server/src/auth.ts';
import type { tableSnapshot } from '../../server/src/projection.ts';
import type { HistoryService } from '../../server/src/history.ts';
export type User = UserView;
export type Snapshot = Awaited<ReturnType<typeof tableSnapshot>>;
export type Round = NonNullable<Snapshot['round']>;
export type HistoryPage = Awaited<ReturnType<HistoryService['list']>>;
export type HistoryDetail = Awaited<ReturnType<HistoryService['detail']>>;
export type DealerView = Awaited<ReturnType<HistoryService['dealerSnapshot']>>;

const errors: Record<string, string> = {
  AUTH_REQUIRED: 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.',
  INVALID_CREDENTIALS: 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  USERNAME_TAKEN: 'Tên đăng nhập này đã có người sử dụng.',
  INVALID_INPUT: 'Thông tin chưa hợp lệ. Kiểm tra lại giúp nhé.',
  RATE_LIMITED: 'Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.',
  STALE_STATE: 'Bàn vừa thay đổi. Đã yêu cầu cập nhật, hãy thao tác lại.',
  TURN_EXPIRED: 'Lượt đã hết giờ. Bàn sẽ cập nhật kết quả tự động.',
  NOT_YOUR_TURN: 'Chưa đến lượt của bạn.',
  ROUND_IN_PROGRESS: 'Bàn đang chơi. Chờ hết ván để thực hiện thao tác này.',
  TABLE_FULL: 'Bàn đã đủ 8 người.', SEAT_TAKEN: 'Ghế vừa có người ngồi. Chọn ghế khác nhé.',
  NOT_READY: 'Cần tất cả nhà con kết nối, đặt cược và sẵn sàng.',
  NOT_ENOUGH_PLAYERS: 'Cần ít nhất 2 người để bắt đầu.',
  CONTROL_REVOKED: 'Tài khoản đang được điều khiển ở cửa sổ khác.',
  INVALID_TRANSFER: 'Đề nghị chuyển cái không còn hiệu lực.',
  TRANSFER_PENDING: 'Bạn đã gửi đề nghị làm cái.',
  UNDERAGE_CANNOT_STAND: 'Cần đủ 16 điểm mới được dằn.',
  LEFT_ROUND: 'Bạn đã chọn rời bàn sau ván này.',
  SERVER_BUSY: 'Bàn đang bận. Thử lại sau một chút nhé.',
  FORBIDDEN: 'Bạn không có quyền xem thông tin này.',
  EMPTY_PERIOD: 'Kỳ này chưa có ván hoàn tất để chốt.',
  PREVIEW_STALE: 'Bàn hoặc sổ xu đã thay đổi. Hãy mở bản xem trước mới.',
  BALANCE_MISMATCH: 'Số dư và sổ xu đang lệch. Chưa thể chốt kỳ.',
  LEDGER_IMBALANCE: 'Tổng xu phải trả và được nhận đang lệch.',
};
export function errorText(code: string) { return errors[code] ?? 'Chưa thực hiện được. Vui lòng thử lại.'; }
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string) { super(errorText(code)); this.code = code; }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin', cache: 'no-store',
    ...(body !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: { code?: string } };
    throw new ApiError(data.error?.code ?? 'UNAVAILABLE');
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}
export function coins(value: string | number) {
  const n = BigInt(value);
  return `${n > 0n ? '+' : ''}${n.toLocaleString('vi-VN')}`;
}
