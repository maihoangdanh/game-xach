# Server — tài khoản, PostgreSQL và sổ xu

Giai đoạn 3–4 đã có API tài khoản, lịch sử, persistence và bàn Socket.IO với ghế/ready/chuyển cái, scheduler lượt và kết nối lại. Giao diện thuộc giai đoạn 5; chốt ngày thuộc giai đoạn 6. Xem [giao thức bàn trực tuyến](../../docs/11-phase-4-review.md).

## Chạy kiểm thử

Từ thư mục gốc, Node.js 24 trở lên:

```sh
npm ci
npm run test:server
npm run test:live
npm run check
```

Test tự chạy **PostgreSQL 19 thật**, dùng binary từ dependency `embedded-postgres`, một cổng ngẫu nhiên chỉ trên `127.0.0.1`, mật khẩu ngẫu nhiên và thư mục `.test-data/pg-*` riêng. Không dùng `DATABASE_URL` hoặc database đang vận hành. Mỗi test có schema riêng; cuối lượt test schema và cluster được dọn sau khi PostgreSQL dừng.

Windows sandbox có thể không hỗ trợ restricted token mà PostgreSQL cần khi khởi động. Khi đó chạy lệnh test từ terminal cục bộ thông thường hoặc cơ chế được phép chạy ngoài sandbox. Test không đổi user Windows, không cài Windows service và không cần Docker. Nếu bị dừng cưỡng bức, thư mục test có thể còn lại; phải dừng đúng cluster bằng `pg_ctl -D <đường dẫn data của test> -m fast -w stop` trước khi xóa thư mục đó.

## Chạy API với database riêng

1. Chuẩn bị database PostgreSQL và tài khoản sở hữu schema cho ứng dụng.
2. Sao chép `.env.example` thành `.env`; điền `DATABASE_URL`, `APP_ORIGIN`, cổng và cấu hình cookie. Không commit `.env`.
3. Chạy:

```sh
npm run build
npm run db:migrate
npm run server
```

Migration có transaction, advisory lock, checksum và có thể chạy lại. Không tự xóa dữ liệu. File migration đã áp dụng không được sửa; thay đổi schema bằng migration mới.

`COOKIE_SECURE=false` chỉ dành cho HTTP ở localhost. Triển khai dùng HTTPS, `COOKIE_SECURE=true` và origin chính xác. Server không tin `X-Forwarded-For` mặc định. Nếu đặt sau proxy, cần cấu hình danh sách proxy tin cậy ở giai đoạn triển khai thay vì tin mọi header từ client.

## Admin đầu tiên

Đặt tạm `ADMIN_USERNAME`, `ADMIN_DISPLAY_NAME`, `ADMIN_PASSWORD` qua môi trường hoặc `.env` cục bộ rồi chạy:

```sh
npm run admin:create
```

Chỉ tạo Admin khi chưa có Admin. HTTP đăng ký luôn tạo USER và từ chối trường role/balance. Xóa các biến bootstrap khỏi môi trường sau khi tạo. Các route quyết toán và quyền truy cập nằm trong [hợp đồng HTTP](../../docs/05-action-contracts.md).

## API đã có

| Method | Path | Hành vi |
|---|---|---|
| POST | `/api/auth/register` | username, displayName, password; tạo USER và tài khoản 0 xu nguyên tử |
| POST | `/api/auth/login` | Trả hồ sơ và đặt session cookie; thu hồi phiên cũ |
| POST | `/api/auth/logout` | Thu hồi session và xóa cookie |
| GET | `/api/me` | Hồ sơ và số dư dạng chuỗi thập phân |
| GET | `/api/table` | Snapshot bàn theo quyền người đăng nhập |
| GET | `/api/me/rounds?cursor=...` | 25 ván/trang của chính người đăng nhập |
| GET | `/api/rounds/:id` | Chỉ người thuộc ván; bài kín được lọc |
| GET | `/api/results/:id/dealer-snapshot` | Chỉ nhà con của kết quả; bài cái tại thời điểm xét |

Mọi POST yêu cầu `Origin` trùng `APP_ORIGIN`. Đăng ký/login dùng JSON, schema đóng và giới hạn body. Cookie `HttpOnly`, `SameSite=Strict`, `Secure` khi dùng HTTPS; cookie HTTPS có tiền tố `__Host-`. Không trả token trong JSON, không lưu token thô trong PostgreSQL. API không ghi body/cookie/hash vào log.

Username 3–32 ký tự chữ ASCII/số/gạch dưới, chuẩn hóa NFKC, bỏ khoảng trắng hai đầu và không phân biệt hoa thường khi đăng nhập/kiểm tra trùng. Tên hiển thị 1–40 ký tự, mật khẩu 10–128 ký tự. Mật khẩu dùng Argon2id (19 MiB, timeCost 2, parallelism 1). Session sống 7 ngày; đăng nhập lại làm phiên cũ mất hiệu lực. Giới hạn thử login được lưu trong DB: 10 lần/tài khoản/15 phút và 60 lần/IP/15 phút; đăng ký 10 lần/IP/15 phút. Các lần thành công cũng được tính trong cửa sổ này.

## Lớp lưu ván

`GameStore` là API nội bộ của server; **không có HTTP route cho client gửi deck, danh sách người chơi, kết quả hoặc số xu**.

- `startSeatedRound(token, command, connectionId)`: đường bắt đầu ván từ socket; kiểm tra quyền điều khiển, nhà cái, ghế, kết nối, cược và ready trong transaction. Danh sách người chơi lấy từ DB.
- `startTrustedRound(token, command)`: API nội bộ dành cho caller tin cậy và kiểm thử persistence; không công khai qua socket/HTTP. Store xác thực token, khóa bàn/kỳ, kiểm tra version, tạo ván và participants, xáo bài trên server, xử kết quả hai lá.
- `apply(token, command)`: lấy actor từ session; receipt trước version check; chạy engine rồi lưu state, result mới, ledger, log, turn, outbox và receipt cùng transaction.
- `timeout(roundId, turnId)`: timer nội bộ; callback cũ là no-op.
- `recover()`: replay log bằng engine để đối chiếu snapshot và bản ghi; giữ nguyên deadline. Quá hạn thì xử timeout trước khi nhận hành động mới. Snapshot không phục hồi được thì hủy và bù xu.
- `abort(roundId, reason)`: chỉ tác vụ server tin cậy; bù những transaction chưa đảo, không sửa/xóa lịch sử.

`TURN_EXPIRED` có thể đi cùng `changed=true`: đây là timeout đã commit, còn thao tác người dùng bị từ chối. Không rollback timeout chỉ vì response có error. Receipt chỉ chứa mã ván/version/phase/trạng thái lỗi; không chứa bài kín.

## Schema và tính nhất quán

- Một bàn, một kỳ OPEN, tối đa một ván đang chơi bằng unique indexes.
- Snapshot toàn bộ engine ở `rounds.state_private`; bảng participants lưu ID/ghế/cược/tên tại lúc chơi. Actions, turns và results được lưu riêng để audit/phục hồi.
- BIGINT cho xu, số dư API là string để không mất độ chính xác.
- Mỗi kết quả không hòa có hai bút toán đối ứng. Hòa vẫn có result nhưng không có entry 0.
- Deferred constraint triggers kiểm tra transaction tổng 0 và balance khớp ledger khi commit.
- Ledger, result và action là append-only; sửa sai bằng ROUND_REVERSAL.
- Thu hồi phiên và ghi hành động được phối hợp bằng khóa session; receipt chống gửi lặp, unique result chống trả thưởng hai lần.
- Outbox phát sau commit qua projection riêng cho mỗi người. Reconnect/RESYNC lấy snapshot mới nhất; client không áp dụng delta xu từ event.

Migration 004 bổ sung ghế, lease kết nối và bàn giao cái. Server giữ advisory lock để chỉ một tiến trình điều phối bàn trên mỗi schema. Migration 005 bổ sung quyết toán, đóng kỳ và bút toán reset.

Socket.IO dùng WebSocket tại `/socket.io/`, yêu cầu `Origin` bằng `APP_ORIGIN` và session cookie hợp lệ. Client phải đặt `transports: ['websocket']`; không có fallback long-polling. Proxy triển khai cần hỗ trợ WebSocket upgrade.

## Tài liệu công cụ

[node-postgres transactions](https://node-postgres.com/features/transactions), [PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html), [Argon2](https://github.com/ranisalt/node-argon2), [Fastify testing](https://fastify.dev/docs/latest/Guides/Testing/), [embedded-postgres](https://github.com/leinelissen/embedded-postgres).
