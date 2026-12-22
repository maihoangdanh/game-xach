# Bàn giao giai đoạn 2 — engine và kiểm thử

Ngày: 18/12/2026. Phiên bản luật: `xi-dach-v1`.

## Đã thực hiện

- Workspace npm/TypeScript, dependency khóa phiên bản, Vitest và build JavaScript kèm declaration.
- Bộ 52 lá; xáo Fisher–Yates với adapter server `node:crypto.randomInt`, tách khỏi core luật.
- Tính Át 1/10/11, nhận diện bài thường/non/quắc/Ngũ linh và bài đặc biệt hai lá.
- So bài đúng hai giai đoạn, mã lý do theo nhà con, thanh toán 1:1.
- Khởi tạo ván 2–8 người, cố định ghế/cược/cái và thứ tự rút bài.
- Reducer HIT/STAND/INSPECT/TIMEOUT; xét sớm và lưu bản sao bài tại xét.
- Lượt 60 giây, tự bốc/dằn/xét khi hết giờ; callback cũ không tác động lượt mới.
- Chặn sai lượt, sai ván, version cũ, bốc khi quắc hoặc đủ 5, dằn non, xét trái quyền.
- Quyền thao tác theo state; log từng hành động/lá; state JSON-serializable và không thay đổi đầu vào.
- Demo ván bốn người không cần database, chỉ xuất kết quả và tổng delta.

## Kết quả xác minh

| Kiểm tra | Kết quả |
|---|---|
| `npm run typecheck` | Đạt |
| `npm test` | 164 test đạt, 4 file test |
| `npm run build` | Đạt, sinh dist và declaration |
| `npm run demo` | Ván COMPLETED, đủ kết quả, tổng delta 0 |
| Import package đã build qua hai export `.` và `/node` | Đạt, chơi hoàn tất ván |

Các test bao gồm:

- 72 ID nghiệm thu R01–R18, G01–G11, C01–C17, T01–T26. Một số ID cùng test; trường hợp tham số hóa có nhiều test trên một ID.
- 1.400 ván xác định bằng seed trong **test**, 200 ván cho mỗi mức 2–8 người. Mỗi bước kiểm tra bài không trùng, không hơn 5 lá, một lượt ACTIVE, kết quả cũ bất biến, không thanh toán hai lần, tổng delta 0 và kết thúc hữu hạn.
- 8.541 tổ hợp rank hợp lệ từ 2–5 lá, đối chiếu điểm Át với một công thức độc lập theo số Át tính 1/10/11.
- Cược/delta thuần A10, L01–L05; chặn xét lại trong engine và state không đổi khi lệnh sai. Không coi đây là hoàn thành các test DB/idempotency tương ứng.
- Snapshot bài tại xét, deep-freeze state đầu vào, lặp cùng state/action/time cho cùng kết quả, serialize rồi xử lý timeout.

Ánh xạ file:

| File | Phạm vi |
|---|---|
| `packages/game-engine/test/rules.test.ts` | R, C, cược và delta |
| `packages/game-engine/test/initial.test.ts` | G |
| `packages/game-engine/test/round.test.ts` | T, ranh giới reducer và snapshot |
| `packages/game-engine/test/invariants.test.ts` | Ván sinh dữ liệu, bộ bài, oracle tính Át và 7 con thắng |

## Chi tiết tích hợp cần giữ

- State/log/result là dữ liệu **server-private**, có deck và bài kín; chưa có projection API. Không gửi thẳng xuống client.
- Xác thực actor và schema request là trách nhiệm lớp server. Core nhận kiểu dữ liệu nội bộ, không thay thế xác thực HTTP/socket.
- `reduceRound` trả `{state, changed, error}`. Nếu yêu cầu tới đúng/sau deadline, timeout được thực hiện và trả `changed=true, error=TURN_EXPIRED`; server phải commit state đó dù từ chối lệnh tới muộn.
- Mỗi transition được lưu nguyên tử cùng result mới, delta, action log và command receipt. Không cộng lại toàn bộ results của state sau mỗi lệnh.
- Core không dùng thời gian thực hoặc RNG ngầm; server truyền thời gian tin cậy và adapter xáo mật mã.
- Chia/xét hai lá chạy nguyên tử trong `startRound`, nên state công khai của engine chỉ có PLAYER_TURNS, DEALER_TURN, COMPLETED. DEALING/INITIAL_RESOLUTION là bước nội bộ; ABORTED và bút toán bù do lớp persistence giai đoạn 3 đảm nhiệm.
- Không thay đổi luật đã chốt trong giai đoạn này.

## Chưa thuộc giai đoạn 2

Đăng ký/login, điều khiển một phiên, ghế chờ/ready/chuyển cái, số dư tài khoản bền vững, commandId receipt, khóa DB, recovery/hoàn tác, chốt ngày, HTTP/socket, bộ lọc bài và giao diện. Các phần này theo kế hoạch giai đoạn 3–6.

## Bước tiếp theo

Giai đoạn 3: PostgreSQL migrations, tài khoản/session, ledger giao dịch và persistence ván; chuyển các bất biến engine thành ràng buộc/giao dịch DB, thêm kiểm thử rollback và yêu cầu lặp.
