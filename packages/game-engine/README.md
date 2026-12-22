# @xi-dach/game-engine

Bộ xử lý luật `xi-dach-v1`, chạy trên server, độc lập giao diện, socket và cơ sở dữ liệu. Engine không đọc đồng hồ hoặc gọi ngẫu nhiên ngầm. Mỗi transition nhận thời gian từ server và giữ nguyên state đầu vào.

## Chạy từ thư mục gốc

Yêu cầu Node.js 24 trở lên, npm. Phiên bản dependency được khóa trong package-lock.json.

```sh
npm ci
npm run check
npm run demo
```

`check` chạy TypeScript, Vitest rồi build JavaScript/declaration. `demo` mô phỏng một ván bốn người bằng cơ chế hết giờ và xáo bài mật mã; không cần database. `npm run test:watch` phục vụ phát triển.

## API

| Hàm | Mục đích |
|---|---|
| createDeck | Bộ 52 lá có rank/suit |
| shuffleDeck | Fisher–Yates với nguồn số nguyên được truyền vào |
| createShuffledDeck (export /node) | Adapter server dùng node:crypto.randomInt |
| evaluateHand | Điểm tối ưu của Át và UNDERAGE/REGULAR/BUST/FIVE_CARD |
| initialKind | XI_BAN/XI_DACH/REGULAR; chỉ 2 lá mới có bài đặc biệt |
| compareInitial | Kết quả hai lá; null nếu cặp đi tiếp giai đoạn 2 |
| compareDraw | So bài giai đoạn 2, chặn trạng thái không hợp lệ |
| calculateDeltas | Xu đối ứng theo mức đặt 1–10 và WIN/LOSS/PUSH |
| startRound | Kiểm tra 2–8 người/bộ bài, chia, tự xét giai đoạn 1 và mở lượt |
| reduceRound | HIT/STAND/INSPECT/TIMEOUT → state mới hoặc lỗi |
| allowedActions | Quyền hiện tại của một người để tạo projection giao diện |

Các hàm so bài nhận bài cái trước, bài con sau; kết quả và lý do luôn theo góc nhìn nhà con. Hai bên không được chứa cùng lá vật lý. Bộ bài truyền vào startRound phải đủ 52 lá duy nhất, thứ tự là thứ tự rút. Chia một lá mỗi người qua hai vòng, bắt đầu từ ghế con bên phải cái, cái nhận sau cùng mỗi vòng.

## Tích hợp server

```ts
import { startRound, reduceRound } from '@xi-dach/game-engine';
import { createShuffledDeck } from '@xi-dach/game-engine/node';

const state = startRound({
  id: 'round-123', dealerUserId: 'dealer', now: Date.now(),
  deck: createShuffledDeck(),
  players: [
    { userId: 'dealer', seat: 0, wager: null },
    { userId: 'player', seat: 1, wager: 7 },
  ],
});

// Chỉ gọi khi phase chưa COMPLETED và actor có lượt hợp lệ.
if (state.turn) {
  const transition = reduceRound(state, {
    type: 'HIT', roundId: state.id, expectedVersion: state.version,
    actorUserId: state.turn.userId, turnId: state.turn.id,
  }, Date.now());
  // Trong transaction: lưu transition.state nếu changed=true,
  // cùng kết quả mới, delta, log, outbox và command receipt.
}
```

### Quy tắc quan trọng của transition

- `changed=false`: state gốc, không được ghi thêm kết quả hoặc tiêu thụ bài.
- `changed=true`: lưu state mới cùng kết quả và log mới một cách nguyên tử.
- **`error=TURN_EXPIRED` có thể đi cùng `changed=true`**: server đã xử lý timeout trước yêu cầu tới muộn. Phải commit state timeout dù trả lỗi cho thao tác người dùng.
- Mỗi transition đổi version một lần; sequence log tăng theo từng sự kiện nội bộ. Timeout có thể rút nhiều lá nhưng vẫn là một transition.
- Callback TIMEOUT mang roundId/turnId. Timer cũ hoặc timer đến sớm là no-op. TIMEOUT là lệnh nội bộ, không cho client gửi trực tiếp.
- `now` là số nguyên milliseconds không âm, không lùi so với updatedAt. Khi phục hồi dùng deadline đã lưu; nếu quá hạn, timeout mở lượt kế tiếp tại thời điểm thực sự xử lý.
- Result có bản sao bài/điểm tại lần xét. Cái bốc sau không sửa result trước.
- State JSON-serializable; không chứa timer handle, Map/Set hoặc callback.
- State đầu vào phải do engine tạo hoặc khôi phục từ nguồn server đáng tin cậy. Không truyền state, deck, actor chưa xác thực hay đồng hồ do client cung cấp.

### Phạm vi riêng tư

RoundState, log và result chứa **toàn bộ bài cùng phần deck còn lại**. Không gửi trực tiếp qua API/socket, không ghi vào log công khai. Module projection theo session và lịch sử có kiểm tra quyền sẽ được triển khai ở giai đoạn server. `allowedActions` chỉ gửi cho chính người được hỏi.

### Phần thuộc giai đoạn sau

Engine trả delta từng cặp, không cập nhật số dư tài khoản. Session, ghế chờ/ready/chuyển cái, commandId/idempotency, khóa DB, ledger, outbox, hoàn tác ván hỏng, chốt ngày, HTTP/socket và bộ lọc bài thuộc các giai đoạn 3–6. Engine có version/turnId để từ chối yêu cầu cũ; không thay thế command receipt bền vững.

## Kiểm thử và ánh xạ đặc tả

| File test | Tình huống |
|---|---|
| rules.test.ts | R01–R18, C01–C17; delta L01–L04 và cược A10 |
| initial.test.ts | G01–G11; tự xử bài đặc biệt, không cần bấm trình |
| round.test.ts | T01–T26; thêm bất biến state, từ chối lệnh cũ, snapshot và serialize |
| invariants.test.ts | 1.400 ván 2–8 người; bộ bài, dữ liệu đầu vào, L05; tất cả tổ hợp rank hợp lệ 2–5 lá đối chiếu công thức Át độc lập |

Fixture ván dùng đủ bộ bài, không trùng lá vật lý. Nguồn số giả ngẫu nhiên có seed chỉ nằm trong test. Mô phỏng không thay thế kiểm thử cạnh tranh DB/socket ở các giai đoạn sau.

Tài liệu công cụ đã tham khảo khi thiết lập: [Vitest](https://vitest.dev/guide/), [TypeScript](https://www.typescriptlang.org/download/).
