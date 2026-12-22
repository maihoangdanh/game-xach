# Giai đoạn 4 — bàn trực tuyến

Đã xây điều phối một bàn 2–8 người bằng Socket.IO và PostgreSQL, tái sử dụng engine luật xi-dach-v1. Chưa có giao diện trình duyệt hoặc chức năng Admin chốt kỳ.

## Hành vi đã triển khai

- Ghế 0–7, cược nguyên 1–10, ready; đổi cược hủy ready. Chỉ nhà cái bắt đầu khi đủ người và mọi nhà con online/ready/có cược.
- Chỉ vào bàn mới khi IDLE. Đang chơi được kết nối lại ghế cũ; rời bàn được đánh dấu rời cuối ván. Mất kết nối lúc chờ giải phóng ghế; đang chơi giữ ghế đến kết thúc.
- Nhận cái khi chưa có cái; bàn giao qua yêu cầu, duyệt của cái hiện tại, rồi người nhận chấp nhận. Thay thành viên, đổi cái hoặc bắt đầu ván hủy yêu cầu đang chờ. Đổi cái hủy ready.
- HIT/STAND theo lượt; INSPECT theo quyền engine, kể cả xét sớm. Deadline 60 giây của toàn lượt được lưu; bốc bài và reconnect không gia hạn. Hết giờ tự xử lý, callback cũ không ảnh hưởng lượt mới.
- Kết thúc ván tự ghi kết quả/sổ xu, bỏ ghế đã rời/offline và hủy ready. Xử hai lá đặc biệt có thể hoàn tất ván ngay khi bắt đầu.
- Một tài khoản chỉ có một socket điều khiển. Socket mới hoặc login mới thu hồi socket cũ; disconnect cũ không xóa kết nối mới.
- Khởi động lại phục hồi ván và deadline; khóa advisory ngăn hai server cùng điều phối một schema.
- Projection chỉ trả bài kín cho chủ. Người ngoài bàn đang chơi không nhận bài/kết quả chi tiết. Bài cái tại lần xét lấy qua HTTP riêng của nhà con; không đổi khi cái bốc tiếp.

## Kết nối và lệnh

Chạy migration rồi `npm run server`. Socket.IO dùng WebSocket tại `/socket.io/`, không fallback long-polling. Origin phải đúng `APP_ORIGIN`; đăng nhập HTTP trước để có cookie HttpOnly. Frontend và API cần cấu hình cùng site phù hợp với cookie SameSite=Strict; proxy cần chuyển tiếp WebSocket upgrade.

Ví dụ cho frontend sau khi đăng nhập:

```ts
import { io } from 'socket.io-client';
const socket = io(API_ORIGIN, {
  transports: ['websocket'],
  withCredentials: true,
  autoConnect: false,
});
let current;
socket.on('TABLE_UPDATED', snapshot => { current = snapshot; });
socket.on('RESYNC_REQUIRED', () => socket.emit('RESYNC'));
socket.on('CONTROL_REVOKED', () => { /* khóa nút điều khiển */ });
socket.connect();
// Sau khi nhận snapshot đầu tiên và người dùng chọn ghế:
const command = {
  commandId: crypto.randomUUID(),
  type: 'JOIN_TABLE',
  expectedTableVersion: current.tableVersion,
  payload: { seatIndex: 0 },
};
const ack = await socket.timeout(8000).emitWithAck('COMMAND', command);
```

Không gửi token trong payload hoặc tự đặt header Origin từ browser. Actor luôn lấy từ cookie. Schema đóng từ chối actor/deck/score/xu kết quả do client truyền.

Các lệnh và payload xem [hợp đồng hành động](05-action-contracts.md). HIT/STAND thêm roundId, expectedRoundVersion, turnId; INSPECT thêm roundId, expectedRoundVersion và payload.playerUserId. START không nhận danh sách người chơi hoặc bộ bài.

ACK thành công có commandId, ok, tableVersion và roundVersion/result khi có. Khi mất ACK, gửi lại **đúng toàn bộ lệnh**, giữ commandId và version cũ; receipt trả lại kết quả đã lưu. Không tái sử dụng ID cho nội dung mới. Lỗi version cần RESYNC rồi cho người dùng thao tác mới với ID mới. TURN_EXPIRED có thể đi cùng timeout đã commit, phải cập nhật snapshot kể cả khi ok=false.

TABLE_UPDATED là snapshot đầy đủ theo người nhận, gồm eventId, tableVersion, serverTime, ghế, ownUser và round nếu có quyền. ROUND_UPDATED là projection ván; BALANCE_UPDATED là số dư tuyệt đối của chủ. Không cộng thêm xu từ event, không giả định event chỉ đến một lần. RESYNC hoặc reconnect lấy trạng thái mới nhất; outbox không phải lịch sử replay mọi event đã bỏ lỡ. Bài/kết quả/allowedActions dùng dữ liệu server.

Giới hạn hiện tại: 8 KiB mỗi message, 30 COMMAND/RESYNC mỗi 10 giây cho một kết nối, 30 handshake/IP/phút, tối đa 128 socket và hàng đợi 256 tác vụ. Lease kết nối 20 giây được gia hạn bởi server. Không gửi RESYNC liên tục khi đã nhận snapshot bình thường.

## Dữ liệu và tính nhất quán

Migration 004 thêm seats, live_connections, dealer_transfers và phiên bản thành viên bàn. Không sửa migration cũ. Lệnh khóa bàn và kiểm tra session/quyền sở hữu kết nối; bắt đầu ván lấy ghế/cược trực tiếp từ DB trong transaction. Kết quả, ledger, receipt, trạng thái và outbox cùng commit.

Outbox được đánh dấu sau khi phát projection riêng. Nếu lỗi sau commit, ACK thành công không biến thành thất bại, client nhận yêu cầu resync; lần phát sau có thể lặp event nhưng không lặp bút toán. Restart hủy lease socket cũ, giữ người tham gia ván đang chơi để reconnect.

## Kiểm thử

`npm run test:live` chạy 26 tình huống với Socket.IO client qua TCP/WebSocket và PostgreSQL thật; mỗi test dùng schema riêng. Bao phủ:

- Xác thực/Origin, ghế đủ 8 người, quyền cái, cược/ready và bàn giao.
- Cạnh tranh lấy ghế/cái, HIT/INSPECT, lệnh lặp và version cũ.
- Ván 8 người với bảy nhà con thắng 10 xu: mỗi con +10, cái −70, tổng 0.
- Xét sớm và ảnh bài cái, hai lá đặc biệt, bài quắc kín không lộ qua metadata, quyền người ngoài bàn.
- Reconnect, đổi socket/session, rời bàn, timeout muộn, callback timer thật và restart server.
- Server thứ hai bị từ chối; giả mạo payload, giới hạn gửi lệnh, outbox/resync và lỗi phát sau commit không ACK/ghi xu hai lần.

Kết quả nghiệm thu: `npm run check` đã chạy đạt build, kiểm tra kiểu và **222/222 test trong 6 file** (164 engine, 32 PostgreSQL/API, 26 Socket.IO). Cấu hình TypeScript loại thư mục dist khỏi đầu vào để tránh khai báo trùng sau build.

Kiểm thử trình duyệt, giao diện di động, proxy HTTPS và vận hành dài ngày tiếp tục ở giai đoạn 5–7. Admin chốt ngày vẫn ở giai đoạn 6.
