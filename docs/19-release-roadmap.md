# Lộ trình còn lại để đưa Xì Dách vào chơi thật

Giai đoạn 1–6 đã xong. Giai đoạn 7 đã nghiệm thu cục bộ. Mã nguồn và hướng dẫn bàn giao nằm trên GitHub, bản clone sạch đã cài dependency và build thành công. Mốc nghiệm thu ứng dụng gồm 229 ca Vitest, 3 ca Chromium, 8 client Socket.IO qua 4 ván và 2 lần chốt, cùng một lần sao lưu/khôi phục PostgreSQL bằng dữ liệu kiểm thử. Máy làm việc chưa có database dùng để chơi thật. [Biên bản nghiệm thu](17-phase-7-review.md)

| Mục tiêu | Các chặng cần làm |
|---|---|
| Mở giao diện minh họa | Có thể mở ngay bằng `npm run web` và `/?demo=1`. |
| Chạy và chơi thật trên máy mình | **7A**. Bắt đầu lưu tài khoản và lịch sử vào PostgreSQL của máy đó. |
| Cho bạn bè chơi thử từ xa | **7A → 7B → 7C**. Mở staging với HTTPS và DB riêng. Môi trường 7A có thể là máy phát triển dùng để xác minh cấu hình trước khi đưa lên staging. |
| Mở bàn chính cho nhóm | **7D → 7E** sau khi staging chạy. Chốt biên bản nhóm 8 người và có bản sao lưu khôi phục được. |

## 7A — Khởi tạo môi trường chơi thật

- [ ] Chọn máy sẽ chạy bản đầu. Chuẩn bị Git, Node/npm và một PostgreSQL dùng lâu dài.
- [ ] Clone repo, chạy `npm ci`. Tạo database và role riêng cho game. Tạo `.env` từ mẫu, đặt đúng `DATABASE_URL`, `APP_ORIGIN`, `HOST`, `PORT` và chế độ cookie phù hợp môi trường.
- [ ] Với dự án hiện tại, khởi tạo DB trống và chạy `npm run db:migrate`. Nếu về sau chuyển một DB đã có dữ liệu sang máy mới, nạp bản dump vào DB trống trước rồi chạy migration sau.
- [ ] Tạo Admin đầu tiên qua `npm run admin:create`. Mở backend và frontend. Kiểm tra `/api/health` trả 200, hai phiên trình duyệt vào bàn được, Admin vào được chức năng chốt.
- [ ] Chơi 1–2 ván, để xu phát sinh, kiểm tra lịch sử, chốt một kỳ và kiểm lại số dư 0. Khởi động lại server, đăng nhập lại và xác nhận bản chốt còn đọc được.

**Hoàn thành khi:** hai tài khoản chơi được qua browser, dữ liệu tồn tại sau restart và Admin chốt một kỳ thành công. [Cách chạy web](../apps/web/README.md) · [Chuyển dữ liệu sang máy khác](18-postgres-transfer.md)

## 7B — Xác minh các trường hợp lỗi trước khi đưa lên mạng

- [ ] Gây lỗi phát outbox trong test riêng ở login/logout. Mã hiện chờ realtime sau khi đã commit thay đổi phiên, trước khi trả cookie hoặc xóa cookie. Nếu sự cố tái hiện, sửa để lỗi thông báo sau commit không làm mất phản hồi đăng nhập/đăng xuất. Kiểm tra lại quyền điều khiển của phiên cũ, khả năng retry outbox và đồng bộ trạng thái.
- [ ] Dùng fixture để thử mất ACK khi bốc/dằn và khi chốt. Đối chiếu cùng `commandId` chỉ có một hiệu ứng. Thử yêu cầu cũ sau reconnect và kiểm tra UI resync rõ ràng.
- [ ] Chuẩn bị đợt kiểm tra qua proxy. Backend hiện nhìn IP của proxy cho một số giới hạn. Đo bằng số lượng người chơi dự kiến, gồm 8 tài khoản mới, đăng nhập và reconnect. Nếu hạn mức chung cản trở nhóm hợp lệ, sửa theo mô hình proxy tin cậy của môi trường triển khai và kiểm tra địa chỉ do client tự khai không ảnh hưởng hạn mức.
- [ ] Rà soát dữ liệu cấp qua HTTP, WebSocket và log ở luồng login, ván đang chơi và chốt. Kiểm tra tài khoản thường chỉ thấy bài được phép và phần quyết toán liên quan.
- [ ] Từ commit dự kiến phát hành, chạy build, Vitest, Playwright và diễn tập restore. Lưu commit ID và kết quả vào `HANDOFF.md`.

**Hoàn thành khi:** các ca liên quan đến phiên, quyền xem, timeout, retry và sổ xu đạt. Lỗi đã xác nhận ảnh hưởng tới đăng nhập, sai xu hoặc bài kín cần được sửa trước khi mở bàn chính. [Phát hiện từ phân tích mã](13-graphify-project-analysis.md)

## 7C — Dựng staging có HTTPS

- [ ] Chuẩn bị máy Linux và hostname staging, quyền cấu hình DNS và cổng HTTPS. Chọn DB riêng để thử nghiệm, cùng phiên bản PostgreSQL dự kiến dùng thật nếu có thể.
- [ ] Build từ commit đã ghi. Áp dụng migration, cấu hình service systemd và Caddy, đặt `APP_ORIGIN` đúng URL HTTPS và bật `COOKIE_SECURE`. Kiểm tra quyền đọc bundle, biến môi trường và thư mục lưu backup.
- [ ] Xác minh trang tĩnh, `/api/health` và đăng nhập qua hostname thật. Trong browser, kiểm tra cookie phiên và WebSocket upgrade, rồi thử tạo tài khoản, vào ghế, chơi và chốt. Thử từ điện thoại và máy tính trên các mạng khác nhau.
- [ ] Kiểm tra service tự khởi động lại và log đủ để chẩn đoán. Chạy audit DB, xác nhận một kỳ mở, tổng xu bằng 0, không lệch giữa số dư và sổ. Theo dõi outbox đã phát sau chốt.

**Hoàn thành khi:** ít nhất hai người truy cập cùng URL HTTPS từ các thiết bị khác nhau, chơi và chốt được; restart service rồi đăng nhập lại vẫn đọc được dữ liệu. [Cấu hình và hướng dẫn triển khai](16-operations.md)

## 7D — Nghiệm thu với 8 người chơi trên staging

1. Lập danh sách 8 người, dùng tài khoản tách biệt và trộn điện thoại với máy tính. Ghi commit, thiết bị/trình duyệt và thời điểm thử. Mỗi người đăng nhập, chiếm một ghế, đặt cược và sẵn sàng. Dùng tài khoản thứ chín thử khi bàn đủ và khi đang chơi.
2. Chơi ít nhất 4 ván, chia hai kỳ. Trong lúc thử, chuyển cái khi bàn nghỉ giữa hai ván, cược các mức khác nhau trong khoảng 1–10, bốc/dằn/xét và để một lượt hết giờ. Thử reconnect giữa lượt và reload trang. Điều kiện đạt là đúng người, đúng ghế, đúng bài và deadline đã lưu.
3. Với mỗi kỳ, đối chiếu tổng xu trước chốt, danh sách ai trả ai, số dư sau chốt, ghế, quyền cái và trạng thái ready. Thử chốt khi đang chơi, duyệt preview rồi làm thay đổi bàn trước khi xác nhận, và bấm lại yêu cầu chốt. Kiểm tra hai bản chốt riêng biệt, người ngoài và tài khoản thường chỉ nhận dữ liệu theo quyền.
4. Trên staging, kiểm tra một lần restart khi ván đang chơi. Kiểm tra deadline, kết quả và số bút toán sau khi server lên lại. Sau buổi chơi, xuất bản dump và restore vào **DB trống khác**, chạy audit và đối chiếu số tài khoản, số dư, ván, kỳ và khoản phải trả với dữ liệu tại mốc backup.
5. Ghi lỗi theo tình huống, commit gây lỗi nếu biết và kết quả mong đợi. Sửa lỗi làm gián đoạn ván, sai xu, lộ bài, không nối lại được hoặc không thể phục hồi dữ liệu. Chạy lại đúng hành trình bị ảnh hưởng trước khi quyết định mở bàn chính.

**Hoàn thành khi:** đủ 8 người qua trọn 4 ván và 2 kỳ; backup phục hồi được; không còn lỗi chặn luồng chơi hoặc tính xu. Kịch bản dùng client Socket.IO đã đạt tại máy phát triển. Chặng này xác minh cùng hành vi qua trình duyệt, thiết bị và HTTPS thật.

## 7E — Phát hành bàn chính và theo dõi buổi đầu

- [ ] Chọn commit đã nghiệm thu, chọn DB chính và thiết lập Admin. Nếu đây là lần đầu chơi thật, mở kỳ đầu trên DB trống. Nếu có quyết định mang dữ liệu từ máy khác sang, dừng ghi ở nguồn, sao lưu, khôi phục và audit trước khi chuyển kết nối.
- [ ] Lưu bản rollback, cấu hình và backup; ghi cách quay lại service/bundle trước nếu schema tương thích. Với sự cố dữ liệu, khôi phục vào DB riêng rồi so sánh trước khi chuyển ứng dụng.
- [ ] Triển khai, chạy smoke test trên hostname chính, xác minh trình duyệt đăng nhập/kết nối và ghi lại mốc phát hành. Chỉ gửi URL cho nhóm theo kế hoạch của chủ dự án.
- [ ] Theo dõi health, journal, outbox và audit trong buổi đầu. Cuối buổi, Admin chốt, đối chiếu số dư và khoản nợ rồi lưu backup ở nơi có quyền truy cập phù hợp. Ghi kết quả vận hành và các lỗi phát sinh trong `HANDOFF.md`.

**Hoàn thành khi:** nhóm chơi và chốt được trên URL chính, người quản lý biết xem lịch sử, sao lưu và khôi phục. [Checklist vận hành](16-operations.md)

## Việc có thể mở sau buổi chơi đầu

Tách ra khỏi mốc phát hành ban đầu. Căn theo phản hồi thực tế để chọn việc tiếp theo, chẳng hạn cải thiện bố cục mobile, xuất báo cáo quyết toán, tự động hóa backup hoặc thêm theo dõi thời gian đáp ứng. Chốt yêu cầu riêng nếu tính năng làm thay đổi luật, quyền truy cập hoặc dữ liệu đã lưu.
