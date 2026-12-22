# Đặc tả sản phẩm và luật — xi-dach-v1

Trạng thái: đã chốt với chủ dự án ngày 18/12/2026. Đây là nguồn chuẩn cho hành vi chơi; các chi tiết trạng thái, dữ liệu và giao tiếp nằm trong tài liệu 03–05.

## 1. Phạm vi

- Một bàn chung duy nhất; 2–8 người tính cả nhà cái.
- Bộ 52 lá không Joker, không xét màu/chất khi so bài. Mỗi ván dùng bộ mới, xáo trên server bằng nguồn ngẫu nhiên mật mã.
- Đăng ký, đăng nhập mới được ngồi bàn. Tên đăng nhập duy nhất, không đổi ở bản đầu; tên hiển thị có thể khác. Hồ sơ và lịch sử kèm tên đăng nhập để phân biệt.
- Xu khởi tạo mỗi tài khoản: 0. Số dư được âm, không ngăn chơi hay làm cái.
- Mỗi nhà con đặt số nguyên 1–10 xu mỗi ván. Không trừ trước; mọi kết quả trả 1:1, kể cả bài đặc biệt.
- Nhà cái không đặt riêng, thanh toán đối ứng với từng nhà con; tối đa thắng/thua 70 xu mỗi ván.
- Có Admin chốt kỳ, lưu quyết toán và đưa số dư mọi tài khoản về 0; không tự coi nợ đã trả.
- Không có nạp/rút tiền, quy đổi tiền, nhiều phòng, ghép trận, bot chiến thuật, giải đấu, cửa hàng, chat thoại hoặc xếp hạng mùa ở bản đầu.

## 2. Tài khoản, chỗ ngồi và nhà cái

- Mỗi tài khoản chỉ chiếm một ghế. Chỉ một kết nối có quyền điều khiển; đăng nhập điều khiển mới thu hồi quyền điều khiển cũ. Các phiên cũ không được gửi hành động hợp lệ.
- Bàn nghỉ, có ghế trống: người đăng nhập có thể vào. Bàn đang chơi: chỉ được xem thông báo trạng thái để chờ, không được ngồi vào ghế hoặc tham gia ván đang diễn ra.
- Người thuộc ván hiện tại kết nối lại nhận đúng chỗ, bài, kết quả và thời gian còn lại. Đây không phải lần tham gia mới.
- Rời/đóng trình duyệt giữa ván không xóa cược. Yêu cầu rời được ghi nhận, ghế được giải phóng sau ván; lượt chưa xong tự xử lý khi hết giờ.
- Người offline chưa trở lại ở cuối ván được giải phóng ghế. Offline giữa các ván cũng giải phóng ghế; điểm/lịch sử vẫn thuộc tài khoản.
- Khi chưa có cái, một người ngồi bàn có thể nhận làm cái. Bàn phải có cái mới bắt đầu.
- Chuyển cái chỉ khi bàn nghỉ. Người muốn nhận gửi yêu cầu; cái hiện tại đồng ý, người nhận xác nhận. Xác nhận cuối kiểm tra cả hai vẫn ngồi bàn và cùng trạng thái bàn; yêu cầu cũ hết hiệu lực nếu bàn bắt đầu hoặc ghế/cái thay đổi.
- Nếu cái rời giữa ván: vẫn là cái tới khi ván kết thúc. Nếu cái rời khi bàn nghỉ: bỏ vai trò cái, người khác có thể nhận.
- Đổi nhà cái hủy sẵn sàng của mọi người, người trở thành nhà con cần chọn mức đặt hợp lệ.

## 3. Chuẩn bị

1. Bàn có ít nhất hai người và một nhà cái.
2. Mỗi nhà con chọn mức đặt 1–10 rồi sẵn sàng.
3. Nhà cái bắt đầu khi mọi nhà con đang kết nối và sẵn sàng.
4. Server khóa người tham gia, ghế, cái, cược và phiên bản luật, tạo ván thuộc kỳ đang mở.
5. Xáo và chia hai lá mỗi người; chuyển giai đoạn 1.

Đổi cược trước ván hủy sẵn sàng. Không đổi cược, ghế hoặc cái trong ván. Sau ván/chốt kỳ mọi người phải sẵn sàng lại. Có thể nhớ mức đặt cũ trên giao diện nhưng không tự đặt/sẵn sàng.

## 4. Điểm bài

| Lá | Giá trị |
|---|---|
| 2–10 | Giá trị trên lá |
| J, Q, K | 10 |
| A | 1, 10 hoặc 11 |

Server xét mọi tổng có thể với các giá trị Át. Chọn tổng cao nhất không quá 21; nếu không có tổng như vậy, chọn tổng nhỏ nhất (quắc). Không cho người dùng tự chọn giá trị Át. AA và A + 10/J/Q/K được nhận diện riêng ở giai đoạn 1.

| Ví dụ | Điểm |
|---|---:|
| A,7 | 18 |
| A,5,5 | 21 |
| A,A,9 | 21 |
| A,9,5 | 15 |
| K,Q,3 | 23 (quắc) |
| A,2,2,3,3 | 21: năm lá thường, không Ngũ linh |

- Non: dưới 16, trừ trường hợp Ngũ linh.
- Đủ tuổi: 16–21.
- Quắc: trên 21.
- Ngũ linh: đúng năm lá và điểm đã chọn nhỏ hơn 21, kể cả dưới 16.
- Năm lá đúng 21 là bài thường. Không hạ giá trị Át nhằm tạo Ngũ linh.
- Bốc có thể làm điểm từ đủ tuổi chuyển về non do Át đổi giá trị; quyền thao tác luôn tính lại từ bài hiện tại.

## 5. Giai đoạn 1 — hai lá đầu

Xì bàn: AA. Xì dách: A + 10/J/Q/K. Server tự nhận diện và trình bài đặc biệt.

Nếu cái có bài đặc biệt, xử lý tất cả nhà con theo bảng rồi kết thúc ván:

| Cái | Con | Kết quả con |
|---|---|---|
| Xì bàn | Xì bàn | Hòa |
| Xì bàn | Khác | Thua |
| Xì dách | Xì bàn | Thắng |
| Xì dách | Xì dách | Hòa |
| Xì dách | Thường | Thua |

Nếu cái thường: con có Xì bàn/Xì dách thắng, thanh toán ngay, không bốc tiếp và không xét lại. Những con chưa được phân kết quả và cái chuyển sang giai đoạn 2. Không còn con cần xử lý thì kết thúc ván ngay.

Không so Xì bàn/Xì dách với Ngũ linh. Ván đã xử xong hai lá không được đi tiếp qua giai đoạn 2.

## 6. Giai đoạn 2 — lượt bốc

- Ghế có thứ tự logic cố định 0–7. Giao diện bố trí chiều tăng số ghế từ phải sang trái; lượt là các ghế `(ghế cái + 1) mod 8` tiếp tục vòng, bỏ ghế trống và người đã xử kết quả. Không phụ thuộc vị trí hiển thị sau khi xoay bàn theo người dùng.
- Một con hoàn tất lượt rồi mới tới con tiếp theo; cái bốc sau cùng.

| Trạng thái con | Bốc | Dằn |
|---|---|---|
| Non, dưới 5 lá | Có, đúng lượt | Không |
| 16–21, dưới 5 lá | Có, đúng lượt | Có, đúng lượt |
| Quắc | Không | Tự đóng lượt |
| Đủ 5 lá | Không | Tự đóng lượt, công khai bài |
| Đã được xét | Không | Không |

Đóng lượt khác với chốt kết quả. Người dằn/quắc/đủ 5 lá vẫn chờ xét nếu chưa có kết quả. Năm lá tự trình; Ngũ linh chưa mặc nhiên thanh toán vì cái có thể cũng Ngũ linh. Không ai có lá thứ sáu.

Đền bài: server chặn bốc khi đã quắc; yêu cầu trái luật không tiêu thụ lá và không thay đổi xu. Bản này không có trường hợp phạt đền phát sinh từ hành động hợp lệ.

## 7. Nhà cái xét bài

- Có thể xét khi cái có điểm 16–21 hoặc Ngũ linh; không xét chủ động khi non/quắc.
- Trong giai đoạn 2, cái được xét bất kỳ con chưa chốt, kể cả trước/trong lượt con hoặc trong lượt cái. Không xét trong lúc đang xử lý giai đoạn 1.
- Xét dùng bài hai bên tại thời điểm hành động được server xử lý. Ghi ảnh chụp bài và chốt xu ngay.
- Con đã xét không bốc nữa. Nếu là con đang có lượt, hủy bộ đếm và chuyển người kế tiếp.
- Cái bốc tiếp sau đó không sửa kết quả đã chốt. Ví dụ cái 17 thắng con 16, rồi cái quắc: kết quả con đó vẫn thua.
- Hết con chưa xử lý thì kết thúc ngay, không bốc thêm cho cái.
- Khi cái dằn, quắc hoặc đủ năm lá, server tự so và chốt toàn bộ con còn lại rồi kết thúc ván. Do đó không có cửa sổ thao tác riêng sau khi cái kết thúc lượt.
- Xét/bốc cùng lúc được tuần tự hóa: bốc trước thì xét bài mới; xét trước thì yêu cầu bốc sau bị từ chối. Không tin đồng hồ client.

## 8. Thứ tự so bài giai đoạn 2

Áp dụng điều kiện đầu tiên phù hợp:

| Ưu tiên | Điều kiện | Kết quả |
|---:|---|---|
| 1 | Cả hai Ngũ linh | Điểm nhỏ hơn thắng, bằng hòa |
| 2 | Một bên Ngũ linh | Bên Ngũ linh thắng |
| 3 | Cả hai quắc | Hòa |
| 4 | Một bên quắc | Bên quắc thua |
| 5 | Con non, cái đủ tuổi | Con thua |
| 6 | Hai bên bài thường đủ tuổi | Điểm cao hơn thắng, bằng hòa |

Cái quắc gặp con non: con thắng theo ưu tiên 4. Cái không được kết thúc hợp lệ với bài non dưới 5 lá; phải bốc. Năm lá dưới 16 đã là Ngũ linh. Hai bên non không có hành động so bài hợp lệ. Bộ so bài phải từ chối trạng thái không hợp lệ thay vì đoán kết quả.

## 9. Đồng hồ và mất mạng

- 60 giây cho toàn bộ lượt bốc/dằn mỗi người, tính bằng đồng hồ server.
- Không reset khi bốc, mất mạng, kết nối lại hoặc khi cái xét người khác.
- Đến hạn, server tự bốc khi non, mỗi lần tính lại điểm; dừng khi đủ tuổi, quắc hoặc đủ 5 lá. Đủ tuổi thì tự dằn.
- Người đã đủ tuổi khi hết giờ dằn ngay, không bốc.
- Cái hết giờ thực hiện cùng quy tắc, sau đó tự xét những con còn lại.
- Hành động chỉ hợp lệ trước hạn (`serverNow < deadline`). Đến/sau hạn, xử lý timeout trước, không phụ thuộc việc callback timer chạy trễ.
- Mất kết nối không dừng bàn. Bốc tự động cũng dùng bộ bài và ghi nhật ký như hành động bình thường.

## 10. Xu và kết quả

Đặt b: con thắng +b/cái −b; con thua −b/cái +b; hòa cả hai 0. Mỗi cặp cái–con được chốt đúng một lần mỗi ván. Tổng biến động toàn bàn bằng 0. Số dư tồn tại qua ván và chỉ về 0 khi Admin chốt kỳ.

Lưu mã ván, kỳ, phiên bản luật, thời gian, người/ghế/cái, cược, hành động, ảnh chụp bài tại xét, điểm/loại bài, kết quả/lý do và bút toán xu.

## 11. Thông tin được xem

- Bài riêng chỉ gửi cho chủ bài. Bài chưa trình của người khác chỉ có số lá, không có rank/suit/điểm.
- Trình bài đặc biệt giai đoạn 1; đủ 5 lá trình tất cả; khi xét trình bài con được xét và kết quả.
- Cái không phải trình bài thường cho cả bàn, kể cả hết ván. Không lộ điểm/loại bài kín qua metadata hoặc thông báo chi tiết.
- Con đã bị xét có quyền yêu cầu xem riêng bài cái tại chính lần xét đó. Trả ảnh chụp lịch sử, không trả bài cái sau khi đã bốc thêm.
- Người ngoài bàn chỉ nhận trạng thái bàn đang chờ/đang chơi và khả năng vào; không có luồng quan sát ván trong MVP.
- Lịch sử giữ nguyên quyền xem. Admin chốt ngày không đồng nghĩa có quyền lấy bài kín qua API người dùng.

## 12. Lỗi và phục hồi

Server quyết định bài, điểm, lượt và xu. Lưu trạng thái/bộ bài còn lại ở vùng dữ liệu server để phục hồi. Không gửi bộ bài hoặc hạt giống xáo ra client.

Nếu khởi động lại và phục hồi được: giữ hạn cũ; lượt đã hết hạn được tự xử lý trước khi tiếp nhận hành động mới. Nếu không thể phục hồi: hủy ván, ghi lý do, bù toàn bộ bút toán của ván (kể cả kết quả đã xét sớm), giữ nhật ký và mở bàn khi dữ liệu nhất quán. Không xóa lịch sử hoặc để người chơi chịu thanh toán dở dang.
