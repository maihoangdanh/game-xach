# Web game Xì Dách — một bàn chung

Nếu mới tiếp quản repo, bắt đầu từ [quy trình bàn giao dự án](HANDOFF.md).

Cấu hình máy chủ và quy trình cập nhật, sao lưu, khôi phục nằm trong [hướng dẫn vận hành](docs/16-operations.md).

Game trình duyệt cho 2–8 người, đăng nhập bằng tài khoản, thay phiên làm nhà cái, dùng xu ghi điểm có thể âm. Admin chốt kỳ để lưu quyết toán rồi đưa mọi số dư về 0.

## Trạng thái dự án

- Đã chốt phạm vi, luật và chức năng chốt ngày với chủ dự án.
- Giai đoạn 1: hoàn thành bộ đặc tả, trạng thái, mô hình dữ liệu, hợp đồng hành động và tình huống nghiệm thu.
- Giai đoạn 2: hoàn thành engine TypeScript độc lập, kiểm thử tự động và demo ván chơi.
- Giai đoạn 3: đã xây API đăng ký/đăng nhập, PostgreSQL lưu ván/sổ xu, chống yêu cầu lặp và phục hồi/hoàn tác.
- Giai đoạn 4: hoàn thành bàn Socket.IO, ghế/ready/chuyển cái, lượt 60 giây và kết nối lại, kèm 26 kiểm thử trực tuyến.
- Giai đoạn 5: đã dựng giao diện React cho máy tính/điện thoại, nối API/Socket.IO và chạy đạt 3 kiểm thử Chromium, gồm một ván thật với PostgreSQL riêng.
- Giai đoạn 6: Admin xem trước và chốt kỳ, lưu khoản trả/nhận, reset xu. Bước tiếp theo là nghiệm thu vận hành và triển khai.

## Chạy engine và kiểm thử

Xem giao diện: `npm run web`, mở [bàn minh hoạ](http://127.0.0.1:5173/?demo=1). Hướng dẫn nối backend và chạy trình duyệt thật ở [apps/web](apps/web/README.md).

Yêu cầu Node.js 24 trở lên và npm.

```sh
npm ci
npm run check
npm run demo
```

`check` build, kiểm tra kiểu dữ liệu và chạy cả test engine lẫn PostgreSQL/API. Test tự tạo PostgreSQL riêng, không dùng database ứng dụng. Demo chạy một ván bốn người bằng cơ chế hết giờ, không cần database.

Mã nguồn và hướng dẫn engine: [packages/game-engine](packages/game-engine/README.md). Engine có 164 test, gồm 1.400 ván sinh dữ liệu với 2–8 người và đối chiếu 8.541 tổ hợp rank hợp lệ từ 2–5 lá. Backend có 32 test PostgreSQL/API và 26 test Socket.IO qua kết nối mạng thật. Chưa kiểm thử giao diện trình duyệt.

## Chạy API tài khoản

Xem [hướng dẫn server](apps/server/README.md). Cấu hình database riêng bằng [.env.example](.env.example), rồi chạy:

```sh
npm run build
npm run db:migrate
npm run server
```

Tạo Admin đầu tiên bằng `npm run admin:create` với thông tin lấy từ biến môi trường. Sau khi chạy migration 005, mở **Chốt ngày** trong sổ xu của tài khoản Admin. [Cách dùng và dữ liệu lưu](docs/15-phase-6-settlement.md)

## Tài liệu

Graphify đã được tích hợp để tra cứu cấu trúc mã nguồn: `npm run graph:build`, rồi `npm run graph -- query "RealtimeController GameStore"`. Xem [cài đặt và hướng dẫn Graphify](docs/12-graphify.md); mở `graphify-out/graph.html` để xem bản đồ tương tác.

| Tài liệu | Nội dung |
|---|---|
| [Đặc tả sản phẩm và luật](docs/01-product-and-rules.md) | Toàn bộ luật và luồng chơi đã chốt |
| [Chốt ngày của Admin](docs/02-admin-settlement.md) | Quyết toán, gợi ý trả nợ, reset và tính nhất quán |
| [Trạng thái và quyền thao tác](docs/03-state-machines.md) | Vòng đời bàn, ván, người chơi và xử lý đồng thời |
| [Mô hình dữ liệu](docs/04-data-model.md) | Thực thể, quan hệ, bất biến và giao dịch |
| [Hợp đồng giao tiếp](docs/05-action-contracts.md) | HTTP, socket, dữ liệu riêng tư và mã lỗi |
| [Tình huống nghiệm thu](docs/06-acceptance-cases.md) | Đầu vào, hành động và kết quả mong đợi |
| [Kế hoạch triển khai](docs/07-implementation-plan.md) | Giai đoạn, công việc, thời lượng, điều kiện hoàn thành |
| [Biên bản giai đoạn 1](docs/08-phase-1-review.md) | Quyết định kỹ thuật, tình huống biên và bàn giao |
| [Biên bản giai đoạn 2](docs/09-phase-2-review.md) | API engine, kết quả kiểm thử và phạm vi tích hợp tiếp theo |
| [Biên bản giai đoạn 3](docs/10-phase-3-review.md) | Tài khoản, PostgreSQL, sổ xu, recovery và kiểm thử |
| [Biên bản giai đoạn 4](docs/11-phase-4-review.md) | Bàn trực tuyến, giao thức client, kết nối lại và kiểm thử |
| [Giao diện giai đoạn 5](docs/14-phase-5-ui.md) | Thiết kế desktop/mobile, luồng chơi và kiểm thử Chromium |

Phiên bản luật: `xi-dach-v1`. Múi giờ nghiệp vụ: `Asia/Ho_Chi_Minh`. Ngày lập đặc tả: 18/12/2026.

Nếu thay đổi luật sau khi có ván đã chơi, phải tạo phiên bản luật mới; không diễn giải lại lịch sử theo luật mới.
