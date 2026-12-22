# Trạng thái, quyền và tính tuần tự

## 1. Bàn

| Trạng thái | Ý nghĩa | Hành động |
|---|---|---|
| IDLE | Không có ván đang chạy | Vào/rời, cược, sẵn sàng, chuyển cái, bắt đầu, chốt kỳ |
| PLAYING | Có ván chưa kết thúc | Hành động ván, kết nối lại, đánh dấu rời sau ván |
| RECOVERING | Đang phục hồi/hoàn tác | Không bắt đầu, vào ghế mới hoặc chốt kỳ |

Chốt kỳ là giao dịch nguyên tử từ IDLE sang IDLE, không lưu trạng thái SETTLING có thể bị kẹt sau crash. Khóa giao dịch chặn bắt đầu/vào/đổi ghế cùng lúc. Sau commit, phiên bản bàn tăng và mọi trạng thái sẵn sàng bị hủy.

## 2. Ván

```mermaid
stateDiagram-v2
    [*] --> DEALING
    DEALING --> INITIAL_RESOLUTION
    INITIAL_RESOLUTION --> PLAYER_TURNS: còn con chưa xử lý
    INITIAL_RESOLUTION --> COMPLETED: mọi con đã xử lý
    PLAYER_TURNS --> PLAYER_TURNS: bốc / xét / chuyển con
    PLAYER_TURNS --> DEALER_TURN: mọi con chưa xử lý đã đóng lượt
    PLAYER_TURNS --> COMPLETED: xét hết con
    DEALER_TURN --> DEALER_TURN: bốc / xét một con
    DEALER_TURN --> COMPLETED: dằn / quắc / 5 lá / xét hết
    DEALING --> ABORTED: lỗi không phục hồi
    INITIAL_RESOLUTION --> ABORTED: lỗi không phục hồi
    PLAYER_TURNS --> ABORTED: lỗi không phục hồi
    DEALER_TURN --> ABORTED: lỗi không phục hồi
    COMPLETED --> [*]
    ABORTED --> [*]
```

DEALING và INITIAL_RESOLUTION là trạng thái nội bộ, không nhận hành động chơi. Mỗi thay đổi gồm trạng thái, con trỏ bộ bài, hành động, kết quả, bút toán và outbox phải commit nhất quán. COMPLETED chỉ khi mọi con có đúng một kết quả; ABORTED chỉ sau khi mọi bút toán ván đã được bù.

## 3. Người tham gia

Không gom “đã dằn” và “đã xử kết quả” làm một trạng thái.

| Trường | Giá trị |
|---|---|
| role | DEALER / PLAYER |
| turnStatus | WAITING / ACTIVE / CLOSED |
| closeReason | STAND / BUST / FIVE_CARDS / SETTLED_EARLY / INITIAL_SPECIAL / null |
| settlementStatus | PENDING / SETTLED / VOIDED |
| connectionStatus | ONLINE / OFFLINE (không phải kết quả ván) |
| leaveAfterRound | boolean |

- PLAYER đã SETTLED không có ACTIVE và không được rút.
- Được xét sớm khi WAITING: chuyển CLOSED/SETTLED_EARLY, bỏ qua ở danh sách lượt.
- Được xét khi ACTIVE: đóng lượt, vô hiệu timer cũ, chọn người kế tiếp.
- ACTIVE bốc đủ 5: CLOSED/FIVE_CARDS, công khai, có thể vẫn PENDING.
- Cái có sổ kết quả theo từng con, không dùng một settlementStatus chung để quyết định đã xong tất cả.

## 4. Chuyển lượt

Sau mỗi hành động hợp lệ:

1. Nếu không còn con PENDING: hoàn tất ngay.
2. Nếu con hiện tại ACTIVE còn được bốc/dằn: giữ lượt và deadline cũ.
3. Nếu lượt con đóng: tìm con WAITING/PENDING kế tiếp theo ghế.
4. Nếu không còn: mở lượt cái, deadline mới 60 giây.
5. Khi cái kết thúc lượt: tự so tất cả con PENDING và hoàn tất trong cùng giao dịch.

Xét một người không phải người đang có lượt không đổi deadline. Mỗi lượt có `turnId` mới; callback timer chứa turnId nên timer cũ không tác động lượt mới.

## 5. Tuần tự hóa

- Một hàng đợi hành động cho bàn trong tiến trình; khóa hàng bàn ở PostgreSQL là lớp bảo vệ cuối.
- Đọc trạng thái mới nhất trong transaction, kiểm tra version, quyền, phase, turnId và deadline rồi mới thực hiện.
- `commandId` chống gửi lặp; cùng ID khác payload là lỗi.
- Dùng thứ tự khóa chung: bàn → kỳ → ván → tài khoản theo ID tăng dần. Tác vụ chốt không khóa ván khi không có ván hoạt động.
- Hành động bị từ chối không tăng version nghiệp vụ, không tiêu thụ bài, không phát biến động xu.
- Retry yêu cầu đã thành công trả kết quả cũ trước bước kiểm tra version để không báo sai stale cho cùng thao tác.
- Ghi sự kiện vào outbox trong transaction; phát sau commit. Client dùng event/version để bỏ bản trùng, resync khi thiếu.

## 6. Bộ đếm

Deadline tuyệt đối UTC được lưu. Trước khi xử lý bất kỳ hành động có liên quan, nếu đã đến hạn thì thực hiện timeout trước. Callback timer và yêu cầu client cạnh tranh bằng cùng khóa nên không thể tự bốc hai lần.

Timeout tự bốc tới điều kiện dừng trong một transaction có log từng lá, không cấp thêm 60 giây cho mỗi lá. Khởi động lại không gia hạn; xử lý lượt quá hạn rồi phát snapshot hiện tại.

## 7. Bất biến

1. Có tối đa một ván hoạt động và một kỳ OPEN.
2. 2–8 participant bất biến trong ván, đúng một cái.
3. Không có hai người ACTIVE; phase cái/con phù hợp role.
4. Không có lá trùng trong một ván; deck cursor tăng đúng số lá đã chia.
5. Mỗi người 2–5 lá sau chia; toàn bàn tối đa 40 lá.
6. Một kết quả mỗi cặp ván/con; kết quả đã chốt bất biến.
7. Tổng delta giao dịch chơi, hoàn tác hoặc đóng kỳ bằng 0.
8. Số dư bằng tổng bút toán từ lúc tạo tài khoản.
9. Bài kín không xuất hiện trong public snapshot/event/lỗi.
10. Chốt kỳ không xảy ra trong PLAYING/RECOVERING.
