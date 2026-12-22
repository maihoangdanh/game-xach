# Giai đoạn 6 — Admin chốt ngày

Chạy `npm run db:migrate` trên database của ứng dụng để áp dụng `005_settlements.sql`. Đăng nhập tài khoản Admin, mở **Chốt ngày** trong sổ xu, chọn **Xem trước khi chốt** rồi kiểm tra bảng người chơi và các khoản trả. **Xác nhận chốt và reset xu** lưu bản chốt và mở kỳ mới. Mỗi người xem phần của mình qua **Khoản trả / nhận**. [Luật quyết toán](02-admin-settlement.md)

Preview ghi ID của Admin, kỳ và hai phiên bản bàn/sổ xu. Server xác nhận lại dữ liệu dưới khóa bàn/kỳ/tài khoản. Sau khi commit, outbox phát `PERIOD_CLOSED` chỉ gồm mã kỳ và mã bản chốt. Snapshot bàn gửi số dư của chính người nhận. Admin đọc toàn bộ bản chốt qua HTTP, người chơi đọc dòng của mình và khoản có mình tham gia.

PostgreSQL lưu snapshot tên, danh sách ván, số xu trước reset và phương án trả. Bút toán `PERIOD_CLOSE` đưa số dư về 0, còn lịch sử xu đã ghi và khoản phải trả vẫn truy cập được. Kỳ mới giữ ghế, nhà cái và mức cược, đồng thời hủy ready và đề nghị chuyển cái. Lỗi giao dịch rollback cả việc tạo bản chốt lẫn reset. Nếu mất phản hồi, giao diện có nút gửi lại đúng yêu cầu cũ.

Test Vitest dành cho số xu chính xác, ghép nợ, lịch sử riêng, quyền Admin, kỳ rỗng, preview lỗi thời, cạnh tranh chốt, cạnh tranh với bắt đầu ván và rollback. Test Chromium thử xem trước, chốt và thấy cập nhật số dư cũng như khoản phải trả từ phiên người chơi.

Lượt hồi quy Vitest đạt 226/226. Sau khi thêm hai ca cuối, lượt kiểm riêng đạt 6/6 ca quyết toán với PostgreSQL. Chromium đạt 3/3 và TypeScript đạt. Bundle production build thành công ở thư mục đầu ra riêng trong `.test-data`. Thư mục `apps/web/dist` cũ gặp lỗi quyền xóa của Windows trong lần chạy build chuẩn.
