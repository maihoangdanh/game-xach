# Kế hoạch triển khai

## Ước lượng và nguyên tắc

22–28 ngày làm việc cho một lập trình viên toàn thời gian, giao diện cơ bản, luật xi-dach-v1. Là ước lượng phạm vi, không cam kết lịch. Bao gồm 2–3 ngày cho Admin chốt kỳ. Ưu tiên đúng luật và tính nhất quán; chưa làm hiệu ứng nâng cao.

Stack đề xuất: React + TypeScript + Vite, Node.js + TypeScript + Socket.IO, PostgreSQL, Vitest, Playwright. Khởi đầu một tiến trình game và một cơ sở dữ liệu; chưa cần Redis/nhiều máy game. Kiểm tra phiên bản/tài liệu khi thực sự cài đặt.

Cấu trúc mã nguồn dự kiến ở giai đoạn 2 trở đi (chưa tạo ứng dụng rỗng trong giai đoạn 1):

```text
apps/web/                    giao diện
apps/server/                 HTTP, socket, điều phối, persistence
packages/game-engine/        luật thuần, không I/O
packages/contracts/          kiểu dữ liệu công khai/schema validation
docs/                        bộ đặc tả hiện tại
```

## Giai đoạn 1 — chuẩn hóa đặc tả (2 ngày dự kiến)

Trạng thái: hoàn thành tài liệu ngày 18/12/2026, chưa thực hiện code/test ứng dụng.

- [x] Lưu luật hoàn chỉnh, phạm vi tài khoản/bàn/xu.
- [x] Lưu chức năng chốt ngày và reset có lịch sử.
- [x] Định nghĩa trạng thái, quyền, chuyển lượt và đồng thời.
- [x] Định nghĩa dữ liệu, quan hệ, bất biến, giao dịch.
- [x] Định nghĩa hành động, payload, lỗi và lý do kết quả.
- [x] Lập bảng tình huống nghiệm thu có ID.
- [x] Ghi các quyết định kỹ thuật và phạm vi bàn giao.

Đầu ra: tài liệu 01–08. Điều kiện hoàn thành: không có luật còn cần người dùng lựa chọn; các trường hợp hợp lệ/không hợp lệ có hướng xử lý rõ. Không đòi bộ test chạy ở giai đoạn tài liệu.

## Giai đoạn 2 — engine luật (4 ngày)

Trạng thái: hoàn thành ngày 18/12/2026. Mã nguồn tại `packages/game-engine`, kết quả kiểm thử và ranh giới bàn giao trong [biên bản giai đoạn 2](09-phase-2-review.md).

Phụ thuộc: giai đoạn 1.

1. Khởi tạo workspace TypeScript và packages/game-engine.
2. Kiểu Card, HandEvaluation, RuleVersion, ResultReason; tạo bộ 52 lá.
3. Tách xáo bài dùng nguồn ngẫu nhiên mật mã khỏi hàm luật thuần; tiêm bộ bài cố định vào test, không có seed đoán được ở production.
4. Hàm tính điểm Át và phân loại theo giai đoạn.
5. Xử hai lá đầu và so bài giai đoạn 2.
6. Quyền bốc/dằn/xét, reducer lượt, tự động timeout nhận thời điểm từ bên ngoài.
7. Tính delta đối ứng và sinh mã lý do.
8. Unit tests từ R/G/C/T; dữ liệu sinh tự động cho bất biến.

Đầu ra: chạy mô phỏng ván hoàn chỉnh không cần browser/DB. Nghiệm thu: quy tắc thuần đúng, không phụ thuộc I/O, cùng state/action cho cùng kết quả, không sửa trực tiếp state đầu vào.

## Giai đoạn 3 — tài khoản, DB và sổ xu (3 ngày)

Trạng thái: đã triển khai trong `apps/server`, kèm 32 kiểm thử PostgreSQL/HTTP. Xem [biên bản giai đoạn 3](10-phase-3-review.md) và hướng dẫn cấu hình database. Chưa triển khai điều khiển bàn qua socket hoặc giao diện.

Phụ thuộc: mô hình dữ liệu và engine cơ bản.

1. Migration PostgreSQL và seed bàn/kỳ đầu; tác vụ tạo Admin không có mật khẩu mặc định.
2. Register/login/logout, băm mật khẩu, phiên cookie, thu hồi quyền điều khiển cũ.
3. Accounts, ledger, results, receipts, outbox và transaction boundary.
4. Persistence deck/turn/deadline và recovery/hủy ván có reversal.
5. Integration tests với PostgreSQL cho ràng buộc unique, rollback, retry và sổ xu.

Đầu ra: tài khoản có số dư 0, lịch sử bền vững; nhóm A tài khoản và L đạt. Kiểm tra không lưu/ghi log thông tin mật dạng thô.

## Giai đoạn 4 — bàn trực tuyến (4–5 ngày)

Trạng thái: đã triển khai, kèm 26 kiểm thử Socket.IO với PostgreSQL thật. Xem [biên bản giai đoạn 4](11-phase-4-review.md). Kiểm thử dùng client mạng tự động; mốc hai trình duyệt có giao diện được kiểm tra tiếp ở giai đoạn 5.

1. Ghế, cược, ready, nhận/chuyển cái.
2. Start lock participant/wager; hàng đợi hành động và version.
3. Socket command, xác thực/Origin, snapshot riêng theo session.
4. Lượt/timer 60 giây; xét sớm; race HIT/INSPECT/TIMEOUT.
5. Reconnect, đổi quyền điều khiển, outbox và resync.
6. Lịch sử với quyền xem bài, request snapshot cái.

Đầu ra: 2–8 client chơi đúng lượt/luật, reconnect không sai bài/xu; nhóm T/A/L/P tương ứng đạt. Mốc quan trọng: hai trình duyệt chơi trọn ván, kết quả khớp engine.

## Giai đoạn 5 — giao diện (3–4 ngày)

Trạng thái: đã dựng trong `apps/web`; 3 kiểm thử Chromium đạt cho responsive, đăng ký/đăng nhập, bàn giao cái, ván 2 người thật, reconnect, xu và lịch sử. Bố cục 8 ghế/5 lá được kiểm tra bằng dữ liệu minh hoạ trên mobile. Xem [biên bản giao diện](14-phase-5-ui.md). Kiểm tra 8 người thật trên thiết bị vật lý và proxy HTTPS vẫn thuộc giai đoạn 7.

1. Đăng ký/đăng nhập, thông tin tài khoản và xu.
2. Một bàn tối đa 8 ghế, trạng thái chờ/đang chơi.
3. Cược/ready/cái/chuyển cái, nút hành động theo allowedActions.
4. Bài riêng/công khai, bộ đếm, thông báo xét và giải thích theo quyền xem.
5. Bảng kết quả, lịch sử cá nhân, request bài cái tại lần xét.
6. Bố cục điện thoại, điều khiển rõ, hiệu ứng nhẹ không chặn thao tác.

Đầu ra: người dùng hoàn tất luồng không cần công cụ kỹ thuật. Playwright cho các hành trình chính; kiểm tra bàn 8 người trên màn hình nhỏ.

## Giai đoạn 6 — Admin chốt ngày (2–3 ngày)

Đã triển khai luồng Admin, sổ xu và lịch sử quyết toán. Xem [biên bản giai đoạn 6](15-phase-6-settlement.md).

1. Preview server, snapshot version và kiểm tra tổng.
2. Thuật toán gợi ý trả nợ xác định, không tự nhận đã trả.
3. Transaction settlement/lines/transfers/closing entries/reset/new period.
4. Khóa chung với START, chống lặp và rollback.
5. Giao diện nút, xem trước/xác nhận, lịch sử toàn bộ Admin và dòng riêng người chơi.
6. Tests S và bất biến đối chiếu sổ xu.

Đầu ra: chốt ví dụ +18/+7/−15/−10, lưu đúng phương án trả và reset cả người offline. Không chốt khi ván đang chơi hoặc preview cũ.

## Giai đoạn 7 — kiểm tra tích hợp và môi trường thử (4–5 ngày)

Ca thử 8 client qua nhiều ván/kỳ đã đạt. Cấu hình mẫu và kết quả kiểm thử nằm ở [biên bản giai đoạn 7](17-phase-7-review.md). Nghiệm thu qua HTTPS trên máy chủ đích thực hiện khi có môi trường staging.

1. Chạy toàn bộ unit/integration/E2E và ánh xạ test ID.
2. Thử đủ 8 người nhiều ván, đóng/mở kỳ nhiều lần.
3. Mô phỏng mất mạng, crash trước/sau commit, timer cạnh tranh, gửi lặp.
4. Kiểm tra nội dung HTTP/socket/log không lộ bài hoặc token.
5. Cấu hình HTTPS, secret từ môi trường, migration triển khai, sao lưu và thử phục hồi DB.
6. Deploy môi trường thử khi có đích triển khai; chơi thử nhóm và sửa lỗi.

Đầu ra: bản thử nghiệm đáp ứng toàn bộ checklist. Chưa định giá hosting hoặc chọn nhà cung cấp trong đặc tả này.

## Tiêu chí nghiệm thu phát hành

- Tất cả tình huống luật và chốt kỳ vượt kiểm thử.
- Chơi liên tục 2–8 người; không kẹt khi timeout/rời/mất mạng.
- Không vào mới/chuyển cái trong ván; không nhận hành động phiên cũ.
- Mỗi lần xét/đóng kỳ chỉ ghi xu một lần; tổng delta luôn 0.
- Phục hồi/hủy ván và lỗi chốt không để số dư dở dang.
- Bài kín không lộ qua bất kỳ projection người dùng nào.
- Admin xem trước/chốt/lịch sử được; người thường không có quyền chốt.
- Sau chốt số dư mọi tài khoản 0, nợ lịch sử vẫn lưu và chưa được tự đánh dấu trả.
- Các luồng chính dùng được trên điện thoại và máy tính.

## Rủi ro cần kiểm chứng bằng triển khai

| Điểm | Cách kiểm chứng |
|---|---|
| Át làm đổi đủ tuổi thành non | Unit cases R và quyền thao tác tính lại |
| Xét sớm rồi cái bốc tiếp | Snapshot tại xét, T10/P05 |
| Thanh toán/xu ghi lặp | Unique constraints, command receipt, L06–L10 |
| Chốt cùng lúc bắt đầu | Khóa chung/version/ready, S10–S12 |
| Lộ bài qua metadata hoặc history | Projection theo quyền, tests P |
| Timer/reconnect/crash | Deadline tuyệt đối, turnId, recovery tests |
