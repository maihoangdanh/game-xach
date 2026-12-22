# Giao diện Xì Dách — giai đoạn 5

Đã thiết kế và dựng giao diện React/TypeScript tại `apps/web`, dùng API/Socket.IO của giai đoạn 4. Không sửa engine hay quy tắc tính xu.

## Hướng thiết kế

Nền kem, bàn nỉ xanh đậm, điểm nhấn vàng cho lượt và hành động chính. Playfair Display dùng cho tiêu đề, Be Vietnam Pro cho nội dung. Bài được vẽ bằng HTML/CSS; avatar dùng chữ cái đầu để không cần tải ảnh hoặc hồ sơ ngoài.

Màn hình bàn chơi có thanh điều hướng, bàn 8 ghế, vùng bài và hành động riêng, cột sổ xu/người chơi. Trên mobile, cột phụ xuống dưới, điều hướng gọn ở đầu và các nút bốc/dằn nằm cạnh nhau. Thanh điều hướng không che bài hoặc đồng hồ. Ghế của người dùng luôn được xoay xuống phía dưới bàn; số ghế thực tế vẫn gửi đúng server.

![Bàn trên máy tính](screenshots/table-desktop.png)

[Xem ảnh mobile](screenshots/table-mobile.png) · [Ảnh màn đăng nhập và thông báo lỗi](screenshots/login-desktop.png)

## Màn hình và chức năng

- Đăng ký/đăng nhập, hồ sơ hiện tại, đăng xuất.
- Ghế trống, người chờ ngoài bàn, cược 1–10, ready/hủy ready và chia bài.
- Nhận cái và quy trình đề nghị → duyệt → chấp nhận/hủy.
- Bài kín/công khai, tổng điểm riêng, đếm ngược lượt, bốc/dằn và nút xét từng nhà con theo quyền server.
- Sổ xu có âm/dương, kết quả ván, lịch sử phân trang, chi tiết và bài cái tại lần xét.
- Mất mạng, kết nối lại, phiên bị thu hồi, lỗi version, thao tác đang gửi và ACK chưa xác nhận.
- Native dialog cho luật/lịch sử/xác nhận rời; focus được giữ trong dialog và đóng bằng Escape.

Chế độ minh hoạ `/?demo=1` hiển thị rõ là dữ liệu mẫu, không gửi lệnh lên server. `/?demo=1&full=1` hiển thị 8 người và tay bài 5 lá để kiểm tra bố cục hẹp. Admin chốt ngày chưa có nút thực thi; phần đó vẫn theo kế hoạch giai đoạn 6.

## Tính nhất quán với backend

Client đọc `TABLE_UPDATED` làm trạng thái chính, giữ tableVersion dạng chuỗi và so bằng BigInt. Không dùng event để cộng dồn số dư. Người ngoài bàn đang chơi không nhận hoặc tự dựng bài kín.

Mỗi lệnh dùng commandId mới. Nếu ACK bị mất, giữ nguyên toàn bộ lệnh, khóa thao tác mới và cho gửi lại yêu cầu cũ. Với STALE_STATE, giao diện yêu cầu cập nhật và người dùng thao tác lại; không tự phát lại một thao tác mới ngoài ý muốn. TURN_EXPIRED vẫn yêu cầu resync vì timeout có thể đã commit.

Countdown dựa trên thời gian server và deadline đã lưu; quyết định hết lượt vẫn ở server. Mất kết nối khóa nút hành động. Không nối socket ở chế độ minh hoạ.

## Kiểm thử đã thực hiện

3 test Playwright/Chromium chạy đạt với PostgreSQL test riêng:

1. Desktop/mobile, 8 ghế, bài riêng, dialog/Escape, không tràn ngang; kiểm tra riêng bố cục 8 người/5 lá ở rộng 360px. Ảnh desktop 1440px và mobile 390px.
2. Hai tài khoản qua browser thật: đăng ký, vào ghế, đổi cái, cược 5, ready, chia bài; tài khoản thứ ba không được vào giữa ván hoặc thấy bài. Ngắt/nối lại mạng giữ bài; hoàn tất ván ghi −5/+5; xem lịch sử/bài cái lúc xét và đăng xuất.
3. Đăng nhập sai có lỗi tiếng Việt; bố cục login không tràn ở rộng 360px.

Một lần chạy ban đầu nhận STALE_STATE khi reconnect đổi version ngay trước thao tác dằn. Đây là phản hồi đúng của server; test đã chờ version mới hiển thị trước thao tác tiếp theo. Giao diện giữ thông báo yêu cầu thử lại thay vì tự gửi một lệnh mới.

TypeScript và build đã được kiểm tra. Bộ 222 test engine/API/socket là kết quả giai đoạn 4; kiểm thử browser được chạy bằng lệnh riêng `npm run test:web`, không lẫn vào Vitest.

## Chạy và giới hạn còn lại

Xem [hướng dẫn web](../apps/web/README.md). Vite dev dùng proxy cùng origin cho `/api` và WebSocket, backend ở port 3000, browser ở `http://127.0.0.1:5173`.

Chưa nghiệm thu Safari/Firefox, thiết bị vật lý, 8 browser thật đồng thời, timeout/ACK-loss bằng fault injection ở browser, hay HTTPS reverse proxy production. Các ca timeout/idempotency ở backend đã có bộ test riêng; không suy ra chúng thay thế kiểm thử end-to-end. Font có fallback khi mất mạng. Graphify chỉ là công cụ phát triển và không tham gia build hoặc chạy game.
