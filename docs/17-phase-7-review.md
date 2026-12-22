# Giai đoạn 7 — nghiệm thu trước triển khai

## Kiểm thử bàn đủ người

Ca `release rehearsal` trong `apps/server/test/realtime.test.ts` chạy 8 client Socket.IO qua WebSocket thật tới Fastify và PostgreSQL tạm. Tám tài khoản giữ ghế qua 4 ván, mỗi kỳ 2 ván. Ca kiểm thử đi qua đổi nhà cái giữa hai kỳ, chặn xem trước khi ván đang chạy, ngắt/nối lại giữa lượt, giữ bài và deadline, xử lý hết giờ và dằn theo lượt. Kết quả sử dụng bộ bài cố định để đối chiếu xu chính xác.

Mỗi kỳ có một ván cả bảy nhà con thắng 7 xu và một ván cả bảy nhà con thua 3 xu. Trước reset, bảy nhà con mỗi người +4 xu, nhà cái −28 xu. Bản chốt ghi bảy khoản nhà cái trả 4 xu. Sau mỗi lần chốt, cả 8 số dư về 0, ghế và cái còn nguyên, ready được hủy. Gửi lặp lệnh trả về chính bản đã chốt, mỗi người chỉ đọc phần của mình. PostgreSQL lưu 4 ván hoàn tất và 2 bút toán đóng kỳ. Ca này đã chạy đạt.

```sh
npm run test:live -- -t "release rehearsal"
npm run test:web
```

`npm test` đạt 229/229 trong 6 file. Chromium đạt 3/3. Ca chơi thật bằng browser có hai người chơi và khách chờ, với đăng nhập, bàn giao cái, kết nối lại, chốt và lịch sử riêng. Bàn 8 người chạy qua client WebSocket, còn bố cục 8 ghế và 5 lá được kiểm trên màn hình hẹp trong browser. Bộ test tích hợp hiện có các ca restart server, thử lỗi trước commit, retry sau commit, tranh lượt và quét dữ liệu riêng tư.

## Bản phát hành và vận hành

- TypeScript và build engine/server/web đã chạy đạt. Bundle web sử dụng thư mục đầu ra mới dưới `.test-data` vì Windows giữ thư mục build cũ.
- [Caddyfile](../deploy/Caddyfile) đã qua `caddy validate` bằng Caddy 2.11.9. [Unit systemd](../deploy/xi-dach.service) và [mẫu môi trường](../deploy/server.env.example) dành cho Linux. `GET /api/health` trả về 200 khi DB truy cập được và bàn có kỳ mở, 503 khi chưa sẵn sàng.
- [Hướng dẫn vận hành](16-operations.md) có quy trình migration, phát hành, kiểm tra bàn, sao lưu, phục hồi và quay lại phiên bản trước. [Audit SQL](../deploy/audit.sql) kiểm tra kỳ mở, tổng xu, sai lệch sổ và outbox.

`npm run test:restore` đã diễn tập bằng `pg_dump` và `pg_restore` 19.0. Ứng dụng đọc được 1 ván và 1 bản chốt, số dư 0, khoản nợ 7 xu khớp dữ liệu gốc. Audit trên DB khôi phục xác nhận một kỳ mở và không có tài khoản lệch sổ hoặc giao dịch mất cân bằng.

Việc còn lại cần máy chủ đích và tên miền. Chạy unit trên Linux, xác minh HTTPS/cookie/WebSocket bằng hostname thật và tổ chức một buổi chơi thử với 8 thiết bị. Cấu hình chưa được cài lên máy chủ công khai trong lần nghiệm thu này.
