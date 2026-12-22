# Chốt ngày của Admin

## 1. Ý nghĩa

“Chốt ngày” đóng kỳ chơi hiện tại, lưu ai thắng/thua bao nhiêu xu, tạo phương án ai trả ai và đưa số dư mọi tài khoản về 0. Không quy đổi tiền và không đánh dấu các khoản đã thanh toán.

Kỳ tính từ lần chốt trước tới lần chốt này. Qua 0 giờ không tự reset. Thời gian hiển thị theo `Asia/Ho_Chi_Minh`; lưu timestamp UTC. Nhiều lần chốt cùng ngày đánh số kỳ theo ngày chốt. Không có ván hoàn tất trong kỳ thì không cho tạo quyết toán rỗng (ván hủy không tạo doanh số quyết toán). Có ván hòa toàn bộ vẫn được chốt.

## 2. Quyền và giao diện

- Chỉ vai trò ADMIN, kiểm tra trên server cho cả xem trước, chốt và xem lịch sử quyết toán đầy đủ.
- Nhà cái không mặc nhiên là Admin. Admin cũng không được bỏ qua khóa đang có ván.
- Nút Chốt ngày bị vô hiệu hóa khi đang chơi: “Chờ ván hiện tại kết thúc”.
- Xem trước: khoảng thời gian, số ván hoàn tất/hủy, từng tài khoản, tổng thắng/thua, phương án trả, thông báo reset và xác nhận.
- Xác nhận tạo kết quả bền vững; thông báo mọi người, hủy sẵn sàng, giữ ghế và cái còn hợp lệ, bắt đầu kỳ mới.
- Người chơi thường xem kết quả quyết toán của chính mình; bảng toàn bộ dành cho Admin.

## 3. Tính toán

Từ mọi tài khoản có phát sinh trong kỳ, kể cả đã rời bàn/offline, lấy số dư và tổng bút toán chơi/bù ván hủy trước reset. Hai con số phải khớp. Không chỉ cộng các ghế hiện tại.

- Dương: được nhận đúng số xu dương.
- Âm: phải trả trị tuyệt đối.
- Bằng 0: không nợ/không được nhận, vẫn có dòng nếu đã tham gia.
- Tổng các số dư phải bằng 0; tổng phải trả bằng tổng được nhận.
- Tài khoản chưa tham gia có số dư 0 vẫn giữ 0; không bắt buộc thêm dòng quyết toán.

Ví dụ: An +18, Bình +7, Cường −15, Dũng −10. Bản chốt lưu nhận 25/trả 25. Sau chốt mọi số dư hiện tại là 0.

## 4. Phương án trả nợ

Đây là cách phân bổ nợ cuối kỳ, không phải kết quả đối đầu lịch sử.

Thuật toán xác định: tách người trả/người nhận, sắp theo số tiền còn lại giảm dần ban đầu, hòa thì user ID tăng dần; lần lượt ghép hai đầu danh sách, trả `min(còn nợ, còn nhận)`, di chuyển con trỏ của bên về 0. Không cam kết số giao dịch tối thiểu toàn cục. Lưu chính kết quả vào bản chốt, không tính lại khi người dùng đổi tên.

Ví dụ trên: Cường → An 15; Dũng → An 3; Dũng → Bình 7. Không có dòng 0, không tự trả mình, tổng của từng người khớp dòng quyết toán.

## 5. Xem trước và xác nhận

Xem trước không khóa bàn lâu dài. Server trả `previewId`, `periodId`, `ledgerVersion`, `tableVersion` và dữ liệu hiển thị. Xác nhận phải dùng preview này.

Trong một giao dịch có khóa bàn/kỳ/tài khoản theo thứ tự cố định:

1. Kiểm tra Admin và khóa chống yêu cầu lặp.
2. Kiểm tra không có ván đang chạy, kỳ vẫn mở và preview còn đúng phiên bản.
3. Tính lại tổng, đối chiếu sổ xu và số dư; không nhận số tiền từ client.
4. Tạo bản chốt bất biến, dòng từng người, phương án trả và số dư trước reset.
5. Với mỗi số dư khác 0, thêm bút toán đóng kỳ bằng số đối; cập nhật tất cả số dư về 0.
6. Đóng kỳ cũ, tạo kỳ mới, hủy sẵn sàng/các đề nghị chuyển cái còn treo.
7. Commit rồi mới phát sự kiện.

Nếu bất kỳ bước nào lỗi thì rollback toàn bộ. Preview cũ bị từ chối, phải xem lại trước khi xác nhận; không âm thầm chốt số khác với bản Admin đã xem.

## 6. Cạnh tranh và yêu cầu lặp

- Bắt đầu ván và chốt kỳ dùng cùng khóa bàn: ván bắt đầu trước thì chốt bị từ chối; chốt trước thì yêu cầu bắt đầu cũ bị từ chối vì phiên bản/sẵn sàng thay đổi.
- Hai Admin chốt cùng kỳ: tối đa một lần thành công, kỳ có ràng buộc duy nhất cho bản chốt.
- Lặp cùng mã yêu cầu/nội dung: trả bản chốt đã tạo, không reset thêm lần nữa. Dùng lại mã với nội dung khác: báo lỗi.
- Commit thành công nhưng mất phản hồi: retry trả lại kết quả cũ.
- Lệch tổng xu hoặc số dư/sổ xu: từ chối và ghi lỗi để điều tra, không sửa số tự động.

## 7. Lịch sử và giới hạn

Bản chốt lưu ID, kỳ, Admin thực hiện, UTC và ngày địa phương, phiên bản luật liên quan, danh sách ván, snapshot tên/ID người chơi, điểm trước reset, tổng thắng/thua, phương án trả và các bút toán đóng kỳ.

Không sửa/xóa trực tiếp bản đã chốt. Không có nút mở lại kỳ, đánh dấu trả tiền hoặc sửa xu thủ công trong MVP. Khôi phục ván hỏng phải xong trước khi chốt; không có ván đang chờ phục hồi được lọt vào quyết toán.
