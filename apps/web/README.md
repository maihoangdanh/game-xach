# Giao diện Xì Dách

React + TypeScript + Vite. Bàn nỉ xanh trên nền kem, lá bài vẽ bằng HTML/CSS, hỗ trợ màn hình máy tính và điện thoại. Không dùng ảnh bài bên ngoài.

## Xem thiết kế ngay

Từ thư mục gốc:

```sh
npm ci
npm run web
```

Mở `http://127.0.0.1:5173/?demo=1` để xem bàn minh hoạ. Chế độ này không kết nối server, không đặt cược thật và không thay đổi số dư; các nút thao tác giải thích cách vào chơi. Trang `/` là đăng nhập/đăng ký.

## Chơi với backend

Chuẩn bị PostgreSQL theo [hướng dẫn server](../server/README.md). Trong `.env` ở gốc, đặt:

```dotenv
APP_ORIGIN=http://127.0.0.1:5173
HOST=127.0.0.1
PORT=3000
COOKIE_SECURE=false
```

Giữ DATABASE_URL của database ứng dụng. Chạy `npm run db:migrate` nếu chưa chạy migration, rồi mở hai terminal:

```sh
npm run server
```

```sh
npm run web
```

Dùng đúng địa chỉ `http://127.0.0.1:5173`. Vite chuyển `/api` và `/socket.io` tới backend cổng 3000, giữ nguyên Origin và hỗ trợ WebSocket. Browser luôn gọi cùng origin; không lưu token ở localStorage và không yêu cầu thêm CORS cho HTTP. Hai người thử chơi cần hai browser profile/phiên riêng, vì server chỉ cho một socket điều khiển mỗi tài khoản.

## Hành vi giao diện

- Đăng ký, đăng nhập, đăng xuất; trạng thái phiên/kết nối hiển thị riêng.
- Chọn một trong 8 ghế; chỉ được vào mới khi IDLE. Ghế của mình được xoay về phía dưới bàn.
- Cược mọi số nguyên từ 1–10 (chip nhanh 1/2/5/10 và select mức khác); sẵn sàng/hủy.
- Nhận cái, xin chuyển cái, duyệt, nhận và hủy đề nghị. Chỉ cái bắt đầu khi `canStart` từ server cho phép.
- Bài riêng, bài úp, bốc/dằn/xét theo `allowedActions`; countdown dựa trên deadline tuyệt đối và thời gian server. Không tính thắng/thua ở client.
- Số dư dùng BIGINT/string; kết quả hiển thị delta tuyệt đối từ server, không cộng tiền từ event.
- Reconnect lấy snapshot mới. Khi ACK mất, khóa thao tác mới và cho gửi lại nguyên commandId/payload cũ; luôn resync kể cả ACK lỗi vì TURN_EXPIRED có thể đã commit.
- Lịch sử có phân trang, chi tiết có lọc bài, xem bài cái tại lần xét dành riêng cho nhà con.
- Hộp thoại dùng native dialog để giữ focus, hỗ trợ Escape. Có thông báo lỗi, reduced-motion và bố cục không tràn ngang trên điện thoại.

Sau migration 005, Admin dùng **Chốt ngày** trong sổ xu để xem trước và xác nhận. Mọi người xem các khoản của mình qua **Khoản trả / nhận**. [Biên bản giai đoạn 6](../../docs/15-phase-6-settlement.md)

## Kiểm tra và build

```sh
npx playwright install chromium
npm run typecheck
npm run build:web
npm run test:web
```

Playwright tạo PostgreSQL test riêng, dùng các browser context độc lập và proxy thật. Không sử dụng DATABASE_URL của ứng dụng. Trên Windows phải cho phép khởi động PostgreSQL ngoài sandbox bị hạn chế token. Cổng 5173 cần trống. Endpoint shutdown chỉ có trong server fixture, không tồn tại trong server ứng dụng.

Ảnh kiểm thử được lưu trong `docs/screenshots/`; trace lỗi nằm trong `.test-data/browser-results/`. Chromium được Playwright quản lý. Font Be Vietnam Pro/Playfair Display tải từ Google Fonts, có fallback sans-serif/Georgia nếu không có mạng.

Bundle ở `apps/web/dist`. Khi triển khai cần phục vụ file tĩnh cùng origin với `/api` và `/socket.io`, đặt HTTPS/cookie Secure và cấu hình proxy upgrade; `vite dev` không phải server production.

Tài liệu nền tảng: [React](https://react.dev/learn), [Vite](https://vite.dev/guide/).
