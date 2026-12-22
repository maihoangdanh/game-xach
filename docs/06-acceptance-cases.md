# Bộ tình huống nghiệm thu giai đoạn 1

Đây là test specification. **Giai đoạn 2 đã triển khai và chạy đạt các nhóm R/G/C/T ở mức engine**; xem [ánh xạ và kết quả](09-phase-2-review.md). Trạng thái kiểm thử ngoài engine được cập nhật theo từng giai đoạn bên dưới. Tất cả kết quả tính theo phía nhà con, cược mặc định 7. Ký hiệu rank bỏ chất để dễ đọc; khi tạo fixture phải gán chất sao cho không có lá vật lý trùng trong cùng ván. Mỗi hàng độc lập.

Giai đoạn 3 bổ sung kiểm thử PostgreSQL/HTTP cho tài khoản, session, ledger, recovery và quyền xem lịch sử. Phạm vi ID cụ thể nằm ở [biên bản giai đoạn 3](10-phase-3-review.md). Giai đoạn 4 bổ sung 26 test socket/bàn chờ/lượt/reconnect trong `apps/server/test/realtime.test.ts`, gồm các trường hợp A04, A08–A10, A12, A14, A16–A17 và kiểm tra đồng thời/quyền riêng tư; xem [biên bản giai đoạn 4](11-phase-4-review.md). Chốt ngày và E2E trình duyệt vẫn chưa hoàn thành.

## A. Tính điểm và nhận diện

| ID | Đầu vào / hành động | Kết quả mong đợi |
|---|---|---|
| R01 | 2,3 | 5, non |
| R02 | J,Q | 20, đủ tuổi |
| R03 | A,7 | 18 |
| R04 | A,5,5 | 21 |
| R05 | A,A,9 (giai đoạn 2, fixture hàm tính điểm) | 21; không nhận Xì bàn cho 3 lá |
| R06 | A,9,5 | 15, non |
| R07 | K,Q,3 | 23, quắc |
| R08 | A,2,2,3,3 | 21, năm lá thường, không Ngũ linh |
| R09 | 2,2,3,4,5 | 16, Ngũ linh |
| R10 | 2,2,3,3,4 | 14, Ngũ linh, không bị xử non |
| R11 | 2,3,4,5,7 | 21, năm lá thường |
| R12 | 2,3,4,5,8 | 22, quắc |
| R13 | A,A ở hai lá đầu | Xì bàn |
| R14 | A,10; A,J; A,Q; A,K | Mỗi tổ hợp là Xì dách |
| R15 | A,7 rồi bốc 8 | 18 → 16; không quắc |
| R16 | A,7 rồi bốc 6 | 18 → 14; nút dằn bị khóa |
| R17 | 10,5,5,A,A (fixture tính điểm) | 22, tổng nhỏ nhất; quắc |
| R18 | Đổi chất/màu, giữ rank | Điểm và loại bài không đổi |

R05/R17 là fixture của hàm thuần, không khẳng định đường đi này luôn hợp lệ qua engine lượt.

## B. Hai lá đầu

| ID | Cái / con hoặc hành động | Kết quả mong đợi |
|---|---|---|
| G01 | AA / AA | Hòa; kết thúc, không bốc |
| G02 | AA / A,K | Con thua 7 |
| G03 | AA / 10,9 | Con thua 7 |
| G04 | A,Q / AA | Con thắng 7 |
| G05 | A,Q / A,10 | Hòa |
| G06 | A,Q / 10,9 | Con thua 7 |
| G07 | 10,8 / AA | Con thắng 7, không bốc tiếp |
| G08 | 10,8 / A,J | Con thắng 7, không bốc tiếp |
| G09 | Cái thường; mọi con đều đặc biệt | Thanh toán tất cả, kết thúc; cái không bốc |
| G10 | Cái thường; một con đặc biệt, một con thường | Chỉ con thường vào vòng bốc; con đặc biệt đã chốt |
| G11 | Client không bấm trình bài | Server vẫn tự xử bài đặc biệt |

## C. So bài giai đoạn 2

| ID | Cái / con | Kết quả / reasonCode |
|---|---|---|
| C01 | 18 / 19, bài thường | Con thắng / PLAYER_HIGHER_SCORE |
| C02 | 19 / 18, bài thường | Con thua / DEALER_HIGHER_SCORE |
| C03 | 18 / 18, bài thường | Hòa / EQUAL_SCORE |
| C04 | 16 / 15 | Con thua / PLAYER_UNDERAGE |
| C05 | 18 / 23 | Con thua / PLAYER_BUST |
| C06 | 23 / 18 | Con thắng / DEALER_BUST |
| C07 | 23 / 24 | Hòa / BOTH_BUST |
| C08 | 23 / 15 | Con thắng / DEALER_BUST |
| C09 | 21 thường / Ngũ linh 14 | Con thắng / PLAYER_FIVE_CARD |
| C10 | Ngũ linh 20 / 21 thường | Con thua / DEALER_FIVE_CARD |
| C11 | Ngũ linh 18 / Ngũ linh 16 | Con thắng / FIVE_CARD_LOWER_PLAYER |
| C12 | Ngũ linh 16 / Ngũ linh 18 | Con thua / FIVE_CARD_LOWER_DEALER |
| C13 | Ngũ linh 16 / Ngũ linh 16 | Hòa / FIVE_CARD_EQUAL |
| C14 | Ngũ linh 14 / 15 non | Con thua / DEALER_FIVE_CARD |
| C15 | Quắc 23 / Ngũ linh 14 | Con thắng / PLAYER_FIVE_CARD (ưu tiên trước quắc) |
| C16 | Cái non 15, dưới 5 lá / con 18 | Không cho so chủ động / INVALID_COMPARISON_STATE ở hàm so |
| C17 | Năm lá 21 / bốn lá 21 | Hòa / EQUAL_SCORE |

Điểm trong nhóm C là mô tả rút gọn; unit test phải kiểm tra evaluator tạo đúng điểm/kind từ bộ lá hợp lệ, không tin handKind do client gửi.

## D. Lượt, thời gian, xét sớm

| ID | Thiết lập / hành động | Kết quả mong đợi |
|---|---|---|
| T01 | Con non 15 bấm dằn | UNDERAGE_CANNOT_STAND, giữ bài/lượt/deadline |
| T02 | Con 16 bốc hoặc dằn đúng lượt | Cả hai lựa chọn hợp lệ khi <5 lá |
| T03 | Con 21 dưới 5 lá bốc | Cho bốc; không tự dằn ở 21 trước hạn |
| T04 | Con quắc bốc tiếp | Từ chối, deck cursor/xu không đổi |
| T05 | Con đủ 5 lá | Tự trình, đóng lượt; lá thứ 6 bị chặn |
| T06 | Con Ngũ linh, cái chưa bốc | Công khai con, chưa thanh toán; chờ so cái |
| T07 | Cái 17 xét con 16 chưa tới lượt | Con thua, bỏ qua lượt con đó |
| T08 | Cái 17 xét con 15 đang tới lượt | Con thua, hủy timer của con, chuyển lượt |
| T09 | Cái 15 xét con | DEALER_CANNOT_INSPECT |
| T10 | Cái 17 xét con 16, sau đó bốc 8 thành 25 | Con đã xét vẫn thua; con khác dùng bài cái mới |
| T11 | Cái xét người cuối còn PENDING | Kết thúc ngay, không cấp lượt/bốc cho cái nữa |
| T12 | Cái dằn | Tự xét toàn bộ con PENDING và hoàn tất |
| T13 | Cái bốc đủ 5 | Trình bài, tự xét tất cả, không có lượt chờ xét riêng |
| T14 | Cái quắc | Tự xét tất cả PENDING theo bảng so |
| T15 | Bốc được xử lý trước xét | Kết quả dùng bài đã thêm lá |
| T16 | Xét được xử lý trước bốc | Chốt kết quả; bốc bị từ chối, không mất lá |
| T17 | Con 10,5 hết giờ; lá tiếp 2 | Tự bốc thành 17, dằn |
| T18 | Con 10,5 hết giờ; lá tiếp 9 | Tự bốc thành 24, đóng lượt |
| T19 | Con 2,3 hết giờ; lá tiếp 2,3,4 | Bốc đủ 5 thành Ngũ linh 14, trình, đóng lượt |
| T20 | Con đang 18 hết giờ | Dằn, không rút |
| T21 | Cái đang 15 hết giờ, rút 3 | Dằn 18, tự xét tất cả còn lại |
| T22 | Bốc ở giây thứ 50 | Deadline ban đầu không đổi |
| T23 | Cái xét người khác trong lượt con | Deadline con đang chơi không đổi |
| T24 | Request tới đúng deadline | Timeout xử lý trước; request không được kéo dài lượt |
| T25 | Timer cũ tới sau khi đã chuyển lượt | Bỏ qua theo turnId, không ảnh hưởng người mới |
| T26 | Ghế cái 6; con tại 7,1,4 | Thứ tự 7 → 1 → 4 → cái 6 |

## E. Tài khoản và bàn

| ID | Thiết lập / hành động | Kết quả mong đợi |
|---|---|---|
| A01 | Đăng ký mới | USER, số dư 0; không nhận role/balance từ payload |
| A02 | Hai username trùng sau chuẩn hóa | Từ chối tài khoản thứ hai |
| A03 | Chưa login vào bàn | AUTH_REQUIRED |
| A04 | 8 người đã ngồi, người thứ 9 vào | TABLE_FULL |
| A05 | Bàn đang chơi, người mới vào | ROUND_IN_PROGRESS, không chiếm ghế |
| A06 | Người thuộc ván mất mạng rồi quay lại | Nhận bài/ghế/deadline cũ; không reset timer |
| A07 | Cùng tài khoản điều khiển từ phiên mới | Phiên cũ bị thu hồi quyền, không được gửi HIT |
| A08 | Chỉ một người bấm bắt đầu | Từ chối |
| A09 | Một con chưa ready/offline | Từ chối bắt đầu |
| A10 | Đặt 0,11,1.5 hoặc chuỗi sai kiểu | INVALID_WAGER |
| A11 | Số dư −100, đặt 10 | Hợp lệ |
| A12 | Đổi cược khi đã ready | Hủy ready |
| A13 | Chuyển cái giữa ván | Từ chối |
| A14 | Chuyển cái đủ hai bên xác nhận khi IDLE | Đổi vai trò, hủy ready mọi người |
| A15 | Cái rời giữa ván | Giữ vai trò trong ván, xử tự động, hết ván bỏ ghế/cái |
| A16 | Hai người claim cái cùng lúc | Chỉ một người được làm cái |
| A17 | Yêu cầu bàn giao cũ sau khi bắt đầu | Từ chối; không đổi cái |
| A18 | Kết thúc ván | Giữ ghế online, dọn ghế offline/rời, hủy ready, cho người mới vào |

## F. Xu, idempotency và phục hồi

| ID | Thiết lập / hành động | Kết quả mong đợi |
|---|---|---|
| L01 | Con đặt 7 thắng từ số dư 0 | Con +7, cái −7, tổng 0 |
| L02 | Con đặt 7 thua từ 0 | Con −7, cái +7 |
| L03 | Hòa | Result có lưu, không đổi số dư |
| L04 | Xì bàn thắng đặt 10 | +10/−10, không nhân thưởng |
| L05 | 7 con cùng đặt 10 thắng | Cái −70, mỗi con +10 |
| L06 | Retry HIT cùng commandId/payload | Chỉ một lá được rút, trả kết quả cũ |
| L07 | Cùng commandId nhưng đổi payload | IDEMPOTENCY_CONFLICT |
| L08 | Gửi hai lệnh xét cùng một con | Một result và một lần thanh toán |
| L09 | Lỗi DB giữa ghi result và entries | Rollback trạng thái/kết quả/xu/lá cùng nhau |
| L10 | Crash sau commit trước phản hồi | Retry trả kết quả cũ; không cộng lại |
| L11 | Khởi động lại khi còn hạn | Khôi phục deck/turn/deadline chính xác |
| L12 | Khởi động lại khi quá hạn | Xử timeout trước thao tác người dùng |
| L13 | Không phục hồi được sau một kết quả xét sớm | ABORTED, bù toàn bộ delta ván, giữ log |
| L14 | Hủy ván lặp | Không tạo reversal lần hai |
| L15 | Bốc bất hợp lệ/sai lượt | Không thay đổi deck, số dư hoặc phiên bản nghiệp vụ |

## G. Chốt ngày

| ID | Thiết lập / hành động | Kết quả mong đợi |
|---|---|---|
| S01 | USER gọi API chốt/xem toàn bộ | FORBIDDEN |
| S02 | Admin chốt khi PLAYING/RECOVERING | Từ chối, không bản chốt/reset |
| S03 | An +18, Bình +7, Cường −15, Dũng −10 | Lưu nhận/trả 25, mọi balance về 0 |
| S04 | Phương án trả cho S03 | Cường→An 15; Dũng→An 3; Dũng→Bình 7 |
| S05 | Người −15 đã rời bàn/offline | Vẫn có trong quyết toán và reset |
| S06 | Tài khoản chưa chơi, balance 0 | Sau chốt vẫn 0 |
| S07 | Người đã chơi có net 0 | Có dòng quyết toán 0, không tạo transfer |
| S08 | Cùng mã chốt gửi hai lần | Một settlement, một kỳ mới, trả cùng kết quả |
| S09 | Hai Admin chốt cùng kỳ | Chỉ một thành công |
| S10 | Chốt và START_ROUND đồng thời, START thắng khóa | Chốt bị từ chối, không reset ván mới |
| S11 | Chốt thắng khóa trước START cũ | Chốt xong; START cũ bị từ chối, ready đã hủy |
| S12 | Preview xong rồi có ván khác hoàn tất | PREVIEW_STALE; phải xem trước lại |
| S13 | Tổng balance khác 0 | LEDGER_IMBALANCE, không chốt |
| S14 | Tổng balance =0 nhưng lệch ledger từng người | BALANCE_MISMATCH, không chốt |
| S15 | Lỗi sau tạo settlement trước reset hoàn tất | Rollback tất cả; kỳ cũ còn mở, số dư nguyên |
| S16 | Mất phản hồi sau commit chốt | Retry trả bản đã chốt, không reset kỳ mới |
| S17 | Hai kỳ chốt cùng ngày Việt Nam | Số thứ tự ngày tăng; dữ liệu độc lập |
| S18 | Qua nửa đêm chưa chốt | Giữ kỳ/số dư, không reset tự động |
| S19 | Kỳ chỉ có ván bị hủy hoặc không có ván | EMPTY_PERIOD |
| S20 | Kỳ có ván hoàn tất, mọi người hòa | Cho chốt; tổng 0, không transfer |
| S21 | Xem lịch sử sau đổi tên | Snapshot tên lúc chốt và ID còn nguyên |
| S22 | Chốt xong | Ghế/cái hợp lệ giữ nguyên; ready hủy; kỳ mới mở, balance 0 |
| S23 | Tính quyết toán có ván hủy đã bù | Không tính thắng/thua ván hủy; vẫn báo số ván hủy |
| S24 | Chốt xong xem khoản nợ | Vẫn thể hiện phải trả/được nhận; không tự ghi đã trả |

## H. Bảo mật thông tin

| ID | Thiết lập / hành động | Kết quả mong đợi |
|---|---|---|
| P01 | Kiểm tra socket/HTTP của người A | Không có rank/suit/điểm/deck kín của B |
| P02 | Cái xét con A | Public chỉ bài con/kết quả; không reason chi tiết làm lộ bài cái |
| P03 | A yêu cầu bài cái tại lần xét A | Nhận đúng snapshot riêng |
| P04 | B yêu cầu result của A | FORBIDDEN |
| P05 | Cái bốc thêm sau xét A | Snapshot A vẫn là bài cái tại lần xét cũ |
| P06 | Người ngoài bàn đang chờ | Không có stream bài/kết quả chi tiết |
| P07 | Reconnect, lỗi, resync, lịch sử | Cùng chính sách không lộ bài như live |
| P08 | Admin có quyền chốt | Không tự có API bài kín của mọi người |
| P09 | Đổi session/giả actor trong payload | Actor lấy từ session, không mạo danh |

## I. Bất biến để kiểm tra bằng dữ liệu sinh tự động

- Tổng mọi transaction có entry bằng 0.
- Sau mỗi ván, mỗi con đúng một kết quả hoặc toàn ván ABORTED đã bù.
- Không lá trùng; mọi lá đã chia thuộc bộ 52 và không xuất hiện lại trong phần deck chưa rút.
- Không người nào trên 5 lá; tối đa 40 lá trên bàn 8 người.
- Mọi thứ tự hành động hợp lệ giữ đúng một cái, tối đa một lượt ACTIVE.
- Sau chốt, mọi số dư 0; tổng dòng phải trả = tổng dòng được nhận = tổng transfer.
- Mỗi payer/receiver nhận đúng tổng trong settlement line; không transfer âm/0/tự trả.
- Replay retry không thay đổi kết quả so với chỉ gửi một lần.

## Tiêu chí hoàn thành kiểm thử

Mỗi ID được liên kết tới test tự động trong giai đoạn triển khai tương ứng. Không đánh dấu PASS chỉ vì đã viết bảng này. Mốc phát hành yêu cầu tất cả nhóm chạy đạt, kèm thử nghiệm nhiều trình duyệt trên điện thoại/máy tính.
