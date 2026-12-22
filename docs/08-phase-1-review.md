# Biên bản bàn giao giai đoạn 1

Ngày: 18/12/2026. Trạng thái: hoàn thành đặc tả; chưa triển khai game hoặc chạy kiểm thử nghiệp vụ.

## Yêu cầu đã giữ nguyên

- Một bàn, 2–8 người, tài khoản và login.
- Chỉ vào mới khi bàn nghỉ; reconnect người cũ được phép.
- Nhà cái có thể bàn giao giữa ván.
- Số dư khởi tạo 0, được âm; cược nguyên 1–10, mọi bài trả 1:1.
- Xì bàn/Xì dách xử giai đoạn 1; Ngũ linh riêng giai đoạn 2.
- Át chọn tổng cao nhất ≤21, hoặc tổng nhỏ nhất nếu mọi tổng >21.
- Đủ tuổi 16; Ngũ linh đúng 5 lá và dưới 21; Ngũ linh ít điểm hơn thắng, bằng hòa.
- Hai bên quắc hòa; một bên quắc thua, kể cả gặp con non.
- Cái được xét sớm khi đủ điều kiện; snapshot/chốt kết quả tại xét.
- Lượt 60 giây, timeout tự bốc đến điều kiện dừng rồi dằn.
- Chốt ngày lưu quyết toán, gợi ý ai trả ai, reset toàn bộ, không xóa lịch sử hoặc coi đã trả.

## Quyết định kỹ thuật bổ sung để triển khai nhất quán

Các mục dưới cụ thể hóa luồng đã chốt, không phải yêu cầu mới của chủ dự án:

| Quyết định | Lý do / tác động |
|---|---|
| Không có giai đoạn xét thủ công sau khi cái dằn/quắc/5 lá | Tự xử tất cả con còn lại, không để bàn chờ vô hạn |
| Ngũ linh con trình ngay nhưng chờ so | Cái có thể cũng đạt Ngũ linh |
| Năm lá có Át chọn ra 21 không hạ điểm để thành Ngũ linh | Giữ một cách tính điểm duy nhất |
| Đúng thời điểm deadline thì timeout ưu tiên | Không phụ thuộc callback timer hoặc đồng hồ client |
| Đổi cái hủy ready; đề nghị bàn giao cũ bị vô hiệu khi trạng thái đổi | Tránh bắt đầu bằng vai trò/cược chưa xác nhận |
| Phiên điều khiển mới thu hồi phiên cũ | Một tài khoản không gửi lệnh đồng thời từ hai thiết bị |
| Kỳ không có ván hoàn tất thì không chốt | Tránh bản chốt rỗng; kỳ toàn hòa vẫn được chốt |
| Preview không khóa bàn, xác nhận có version check | Không chốt số khác bản Admin đã xem |
| Ghép nợ theo thứ tự xác định, không cam kết tối ưu số giao dịch | Kết quả ổn định và dễ kiểm tra |
| Public result không gửi reason chi tiết khi làm lộ bài cái | Tôn trọng quy tắc bài cái kín |
| Số dư API dạng chuỗi thập phân | Tránh sai số khi tích lũy nhiều kỳ/hoạt động |
| Không đánh dấu đã trả, mở lại kỳ hoặc sửa xu tay trong MVP | Giới hạn đúng phạm vi chốt và reset |

## Đối chiếu đầu ra

| Yêu cầu giai đoạn 1 | Tài liệu |
|---|---|
| Luật và ví dụ | 01-product-and-rules.md |
| Chốt ngày | 02-admin-settlement.md |
| Trạng thái / sơ đồ | 03-state-machines.md |
| Cấu trúc dữ liệu | 04-data-model.md |
| Giao thức / mã kết quả | 05-action-contracts.md |
| Input → hành động → expected | 06-acceptance-cases.md |
| Kế hoạch và mốc nghiệm thu | 07-implementation-plan.md |

## Kiểm tra tài liệu

Đã đối chiếu các quy tắc giao nhau: ưu tiên Ngũ linh/quắc/non; xét sớm và kết quả bất biến; timeout và phiên bản lượt; quyền xem snapshot cái; hủy ván có kết quả đã trả; chốt ngày cạnh tranh bắt đầu ván; reset dùng bút toán đối ứng. Bộ tình huống nghiệm thu là đặc tả kiểm thử, không phải báo cáo chạy test.

## Bước tiếp theo

Giai đoạn 2: khởi tạo TypeScript workspace, cài công cụ cần thiết, viết engine thuần và chuyển các tình huống R/G/C/T thành kiểm thử thực thi. Chưa cần chọn hosting hoặc tạo tài khoản dịch vụ để bắt đầu engine.
