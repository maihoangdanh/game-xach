# Hợp đồng hành động và giao tiếp v1

Thiết kế trước triển khai, sử dụng JSON, HTTP cho tài khoản/lịch sử/quyết toán và Socket.IO cho bàn. Actor luôn lấy từ session server, không lấy userId do client khai. ID là chuỗi opaque.

HTTP tài khoản, lịch sử, snapshot bàn và Socket.IO được triển khai ở giai đoạn 3–4. Các route quyết toán đã có ở [giai đoạn 6](15-phase-6-settlement.md). Ví dụ client theo [biên bản giai đoạn 4](11-phase-4-review.md). Schema lệnh bàn ở `apps/server/src/live-contracts.ts`.

## 1. Envelope socket

```json
{
  "commandId": "unique-client-command-id",
  "type": "HIT",
  "expectedTableVersion": 42,
  "roundId": "round-id",
  "expectedRoundVersion": 9,
  "turnId": "turn-id",
  "payload": {}
}
```

roundId/version bắt buộc cho thao tác trong ván; turnId bắt buộc HIT/STAND. INSPECT dùng round version nhưng không buộc turnId của cái vì cái được xét trong lượt con. Mọi mutation có commandId; retry giữ nguyên ID/payload. Dữ liệu rank, deck, score, outcome, delta và actor không nhận từ client.

Phản hồi thành công: `{commandId, ok:true, tableVersion, roundVersion?, result?}`. Thất bại: `{commandId, ok:false, error:{code}, tableVersion?, roundVersion?}`. Không đưa bài kín vào error hoặc log. `tableVersion` trả về dạng chuỗi; client nên gửi nguyên chuỗi nhận được.

## 2. Hành động bàn

| Type | Payload | Điều kiện |
|---|---|---|
| JOIN_TABLE | seatIndex | IDLE, còn ghế, chưa có ghế |
| LEAVE_TABLE | {} | IDLE rời ngay; PLAYING đánh dấu rời cuối ván |
| SET_WAGER | amount integer 1–10 | IDLE, nhà con; hủy ready |
| SET_READY | ready boolean | IDLE, nhà con, wager hợp lệ |
| CLAIM_DEALER | {} | IDLE, đang ngồi, chưa có cái |
| REQUEST_DEALER | {} | IDLE, nhà con; tạo transfer |
| APPROVE_DEALER_TRANSFER | transferId | IDLE, cái hiện tại |
| ACCEPT_DEALER_TRANSFER | transferId | IDLE, đúng người nhận, đã approved |
| CANCEL_DEALER_TRANSFER | transferId | IDLE, một bên liên quan |
| START_ROUND | {} | IDLE, cái, 2–8 người, mọi con online/ready |

## 3. Hành động trong ván

| Type | Payload | Điều kiện |
|---|---|---|
| HIT | {} | ACTIVE, dưới 5 lá, chưa quắc/chốt, trước deadline |
| STAND | {} | ACTIVE, 16–21, trước deadline |
| INSPECT | playerUserId | Cái, giai đoạn 2, đủ tuổi hoặc Ngũ linh, con PENDING |
| REQUEST_DEALER_SNAPSHOT | resultId | Đúng con của result, result thuộc ván đã xét; chỉ đọc |

REQUEST_DEALER_SNAPSHOT có thể thực hiện qua HTTP lịch sử; không đổi version. TIMEOUT, DEAL, RESOLVE_INITIAL, FINISH_ROUND, ABORT_ROUND là hành động nội bộ, không được gọi bằng socket người dùng.

## 4. HTTP

| Method/path | Nội dung |
|---|---|
| POST /api/auth/register | username, displayName, password; tạo USER và balance 0 |
| POST /api/auth/login | username, password; session + quyền điều khiển mới |
| POST /api/auth/logout | Thu hồi session |
| GET /api/me | ID, tên, role, balance dạng chuỗi |
| GET /api/table | Snapshot đã lọc theo session |
| GET /api/me/rounds?cursor=... | Lịch sử riêng, phân trang |
| GET /api/rounds/:id | Chi tiết có kiểm tra quyền và lọc bài |
| GET /api/results/:id/dealer-snapshot | Chỉ con của result, trả ảnh bài tại lần xét |
| GET /api/me/settlements?cursor=... | Dòng quyết toán riêng và khoản trả/nhận liên quan |
| POST /api/admin/settlement-previews | Xem trước kỳ mở, không khóa lâu dài |
| POST /api/admin/settlements | commandId, previewId; chốt nguyên tử |
| GET /api/admin/settlements?cursor=... | Danh sách chốt |
| GET /api/admin/settlements/:id | Bảng quyết toán toàn bộ và phương án trả |

Không có API nhận amount reset, danh sách con nợ hoặc kết quả từ client. Mọi route Admin kiểm tra role trên server.

## 5. Snapshot và sự kiện

Snapshot gồm tableVersion, periodId, phase, ghế/tên/cái, trạng thái công khai, cược, bài công khai, activeUserId, turnId, deadlineAt, serverTime, ownHand, ownBalance, allowedActions. ownHand chỉ dành cho chủ; người chờ không nhận dữ liệu ván chi tiết.

Public participant không có điểm/kind khi bài còn kín. Với kết quả, public payload chỉ có outcome và delta; reasonCode có thể tiết lộ bài cái nên chỉ trả diễn giải đầy đủ nếu người nhận có quyền xem các bài liên quan. Khi cả hai bài công khai mới công khai giải thích đầy đủ.

| Sự kiện | Nội dung |
|---|---|
| TABLE_UPDATED | Thay đổi ghế/ready/cái/trạng thái |
| ROUND_UPDATED | Projection ván mới, không raw state |
| HAND_UPDATED | Chỉ bài riêng người nhận |
| HAND_REVEALED | Các lá được phép công khai |
| RESULT_SETTLED | Kết quả con, delta; không ảnh bài cái kín |
| BALANCE_UPDATED | Số dư mới cho chủ tài khoản |
| PERIOD_CLOSED | eventId, settlementId, periodId, nextPeriodId. Dòng quyết toán đọc riêng qua HTTP theo quyền. |
| CONTROL_REVOKED | Session/kết nối cũ mất quyền thao tác |
| RESYNC_REQUIRED | Client cần lấy snapshot |

Server phát `TABLE_UPDATED` chứa snapshot theo người nhận, cùng `ROUND_UPDATED`, `BALANCE_UPDATED`, `CONTROL_REVOKED` và `RESYNC_REQUIRED`. Lá bài đã lật và kết quả nằm trong snapshot. Khi chốt, server phát `PERIOD_CLOSED` sau commit. TABLE/ROUND có version, BALANCE có eventId và số dư tuyệt đối. Giao diện dùng snapshot TABLE làm nguồn trạng thái.

Sự kiện có eventId và version. Client không tự suy ra xu từ event cộng dồn; dùng số dư server để tránh cộng hai lần. Đứt kết nối/resync nhận snapshot mới. Projection được tạo theo người nhận trước khi phát, không broadcast raw outbox.

## 6. Mã lý do kết quả (góc nhìn nhà con)

| reasonCode | Ý nghĩa |
|---|---|
| INITIAL_EQUAL_SPECIAL | Cùng Xì bàn hoặc cùng Xì dách, hòa |
| INITIAL_PLAYER_HIGHER_SPECIAL | Con Xì bàn hơn cái Xì dách |
| INITIAL_DEALER_HIGHER_SPECIAL | Cái Xì bàn hơn bài con / cái Xì dách hơn bài thường |
| INITIAL_PLAYER_SPECIAL | Cái thường, con Xì bàn/Xì dách |
| FIVE_CARD_LOWER_PLAYER | Cả hai Ngũ linh, con ít điểm hơn |
| FIVE_CARD_LOWER_DEALER | Cả hai Ngũ linh, cái ít điểm hơn |
| FIVE_CARD_EQUAL | Hai Ngũ linh bằng điểm |
| PLAYER_FIVE_CARD | Chỉ con Ngũ linh |
| DEALER_FIVE_CARD | Chỉ cái Ngũ linh |
| BOTH_BUST | Cả hai quắc, hòa |
| PLAYER_BUST | Chỉ con quắc |
| DEALER_BUST | Chỉ cái quắc |
| PLAYER_UNDERAGE | Con non bị cái đủ tuổi xét |
| PLAYER_HIGHER_SCORE | Con cao điểm hơn |
| DEALER_HIGHER_SCORE | Cái cao điểm hơn |
| EQUAL_SCORE | Điểm thường bằng nhau |

ABORTED là trạng thái ván, không phải một kết quả thua/hòa mới.

## 7. Mã lỗi

AUTH_REQUIRED, FORBIDDEN, INVALID_INPUT, USERNAME_TAKEN, CONTROL_REVOKED, TABLE_FULL, ROUND_IN_PROGRESS, TABLE_RECOVERING, ALREADY_SEATED, NOT_SEATED, DEALER_REQUIRED, INVALID_TRANSFER, NOT_READY, INVALID_WAGER, STALE_STATE, ROUND_MISMATCH, NOT_YOUR_TURN, TURN_EXPIRED, HAND_ALREADY_SETTLED, HAND_BUST, MAX_CARDS, UNDERAGE_CANNOT_STAND, DEALER_CANNOT_INSPECT, INVALID_COMPARISON_STATE, IDEMPOTENCY_CONFLICT, PREVIEW_STALE, EMPTY_PERIOD, PERIOD_ALREADY_CLOSED, LEDGER_IMBALANCE, BALANCE_MISMATCH, RATE_LIMITED, INTERNAL_ERROR.

HTTP tương ứng: 401 xác thực; 403 quyền; 400 dữ liệu; 409 xung đột trạng thái/preview; 429 giới hạn; 500 lỗi nội bộ. Message tiếng Việt hướng dẫn thao tác tiếp theo, không lộ thông tin nhạy cảm.
