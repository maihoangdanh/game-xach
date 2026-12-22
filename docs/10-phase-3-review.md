# Bàn giao giai đoạn 3 — tài khoản và PostgreSQL

## Phần đã xây dựng

- Package `apps/server`: Fastify HTTP, node-postgres, Argon2id và session cookie.
- Đăng ký/login/logout/me; số dư khởi tạo 0, username duy nhất sau chuẩn hóa; đăng nhập mới thu hồi phiên cũ.
- Bootstrap Admin qua CLI, không tài khoản/mật khẩu mặc định, không endpoint tự nâng quyền.
- Migration có khóa/checksum/transaction; bảng tài khoản, phiên, kỳ, bàn, ván, participant, lượt, action, result, ledger, receipt và outbox.
- Lưu state riêng của engine, ảnh chụp bài tại xét, log từng lá và deadline.
- Delta từng kết quả được ghi đồng thời với state/result/action; khóa bàn và receipt chống gửi lặp.
- Trigger PostgreSQL chặn ledger một phía, balance lệch sổ, balance_after sai, result thiếu posting hoặc posting sai kỳ/kết quả.
- Lưu lịch sử bất biến; hủy ván bằng bút toán bù, không xóa khoản đã ghi. Ván khác không bị ảnh hưởng.
- Phục hồi bằng replay và đối chiếu snapshot, participants, actions, results; xử timeout quá hạn và bù xu nếu không thể phục hồi.
- API lịch sử chỉ dành cho người thuộc ván; bài cái giữ kín, nhà con được lấy snapshot của lần xét mình.

## Các quyết định triển khai

- Dùng một session chưa thu hồi cho mỗi tài khoản. ID session thay thế nhu cầu thêm controlGeneration ở giai đoạn này; socket giai đoạn 4 phải dùng cùng cơ chế kiểm tra session.
- `rounds.state_private` lưu trạng thái engine đầy đủ. Bảng participant giữ ghế/cược/tên tại lúc vào ván; bài và trạng thái lượt hiện hành nằm trong snapshot, không nhân bản thêm cột chưa cần thiết.
- Các trạng thái DEALING/INITIAL_RESOLUTION chạy nội bộ trong transaction bắt đầu; ABORTED là trạng thái persistence và giữ snapshot cuối để audit.
- Receipt chứa phản hồi an toàn (mã ván/version/phase/error), không có bài kín; outbox hiện chỉ chứa mã ván/version.
- `startTrustedRound` là entry point nội bộ, chưa mở HTTP. Bộ điều khiển bàn giai đoạn 4 sẽ kiểm tra ghế/sẵn sàng/cái trước khi gọi. Client không được gửi deck hoặc số xu kết quả.
- Các migration quyết toán ngày, ghế chờ và chuyển cái sẽ bổ sung ở giai đoạn tương ứng; không coi các chức năng đó đã có ở giai đoạn 3.

## Kiểm thử

Backend có 32 kiểm thử tự động; engine giữ 164 kiểm thử đã có. Build tạo được JavaScript/declaration cho cả engine và server, TypeScript kiểm tra cả mã nguồn và test.

Kết quả kiểm tra cuối: `npm run check` chạy thành công, **196/196 test đạt trong 5 file**, gồm build, TypeScript và PostgreSQL 19 thật. Bộ test chạy lần lượt để tránh test sinh 1.400 ván tranh CPU với PostgreSQL. Đã kiểm tra liên kết tài liệu; các fixture PostgreSQL từ lần chạy lỗi đã được dừng và dọn.

`apps/server/test/integration.test.ts` chạy trên PostgreSQL thật do test khởi động, không dùng mock hoặc database đang vận hành. Mỗi test có schema riêng, cluster chỉ nghe loopback, có mật khẩu ngẫu nhiên và dừng/dọn sau test.

Các nhóm được kiểm tra:

| Nhóm | Nội dung |
|---|---|
| Migration | Khởi tạo thật, chạy lại không nhân đôi bàn/kỳ |
| A01/A02 | USER/số dư 0, băm mật khẩu, chuẩn hóa tên, đăng ký trùng đồng thời |
| A03/A07 | Login, logout, cookie, thu hồi phiên, phiên hết hạn, login đồng thời và chặn phiên cũ ghi ván |
| Rate limit | Giới hạn login tồn tại qua việc tạo lại service |
| API | Chặn Origin khác, role/balance injection, JSON lỗi và body quá lớn |
| P01/P03–P06/P08 | Lọc bài, snapshot cố định, không cho người ngoài/Admin tự xem bài kín |
| L01–L04 phần persistence | Xu đối ứng, xu âm, bài đặc biệt, hòa lưu kết quả nhưng không ghi entry 0; L05 vẫn được kiểm tra ở engine |
| L06–L10 | Lệnh lặp, payload khác cùng mã, retry sau mất response, hai mã xét đồng thời, lỗi SQL giữa transaction |
| L11/L12 | Phục hồi deck/lượt/deadline, timeout quá hạn, callback timer cũ |
| L13/L14 | Ván hỏng có kết quả xét sớm, bù đúng một lần, rollback khi bù lỗi |
| L15 | Lệnh sai không thay bài/xu/outbox |
| Ràng buộc DB | Không sửa/xóa ledger/result, không sửa balance trực tiếp, không commit result thiếu posting hoặc ledger một phía |
| Cách ly ván | Hủy ván mới không làm mất xu của ván trước; tài khoản âm vẫn đặt tiếp |

Các test ở đây là kiểm thử dịch vụ/HTTP/DB. Chưa thay thế kiểm thử trình duyệt nhiều người, reconnect socket hoặc Admin chốt ngày.

## Cách chạy và bàn giao

Xem [hướng dẫn server](../apps/server/README.md) và [.env.example](../.env.example).

```sh
npm ci
npm run check
```

Để chạy ứng dụng với database riêng: cấu hình `.env`, `npm run build`, `npm run db:migrate`, rồi `npm run server`. Tạo Admin bằng `npm run admin:create` khi đã cung cấp biến môi trường riêng.

## Phạm vi tiếp theo

Giai đoạn 4: ghế/sẵn sàng/nhận và bàn giao cái, Socket.IO, projection live, xử lý outbox, scheduler 60 giây và reconnect. Giai đoạn 6 mới có chức năng chốt ngày/reset; hiện số dư không tự reset.
