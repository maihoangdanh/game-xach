# Mô hình dữ liệu dự kiến

Đây là thiết kế logic cho toàn bộ dự án. Giai đoạn 3 đã triển khai phần tài khoản/phiên/ván/sổ xu trong `apps/server/migrations`; các bảng ghế chờ, bàn giao cái và chốt kỳ sẽ làm ở giai đoạn sau. Khác biệt lưu trữ cụ thể được ghi trong [biên bản giai đoạn 3](10-phase-3-review.md). PostgreSQL lưu timestamp UTC, xu dùng BIGINT; API tuần tự hóa số dư/tổng thành chuỗi thập phân để không vượt giới hạn số nguyên JavaScript. Cược 1–10 dùng integer.

## 1. Thực thể

| Thực thể | Trường chính / mục đích |
|---|---|
| users | id, usernameNormalized UNIQUE, username, displayName, passwordHash, role USER/ADMIN, createdAt; không hard-delete tài khoản có lịch sử |
| sessions | id, userId, tokenHash, expiresAt, revokedAt, controlGeneration; không lưu token thô |
| accounts | userId PK/FK, balance BIGINT DEFAULT 0, version |
| game_table | id cố định 1, state, version, dealerUserId nullable, activeRoundId nullable, currentPeriodId |
| seats | tableId, seatIndex 0–7, userId UNIQUE, wager nullable, ready, connection lease, leaveAfterRound; UNIQUE(tableId,seatIndex) |
| dealer_transfers | id, fromUserId nullable, toUserId, tableVersion, status REQUESTED/APPROVED/ACCEPTED/CANCELLED, timestamps |
| periods | id, status OPEN/CLOSED, openedAt, closedAt, ledgerVersion |
| rounds | id, periodId, ruleVersion, phase, dealerUserId, version, startedAt, endedAt, abortReason, deckStatePrivate, deckCursor, activeTurnId |
| round_participants | id, roundId, userId, seatIndex, role, wager, nameSnapshot, cardsPrivate, turnStatus, closeReason, leaveAfterRound; UNIQUE(roundId,userId), UNIQUE(roundId,seatIndex) |
| turns | id, roundId, participantId, openedAt, deadlineAt, closedAt, closeReason |
| round_actions | id, roundId, sequence, commandId nullable, actorUserId nullable, source USER/TIMEOUT/SYSTEM, kind, privatePayload, occurredAt |
| round_results | id, roundId, playerUserId, dealerUserId, stage, wager, outcome WIN/LOSS/PUSH theo phía con, reasonCode, playerCardsSnapshot, dealerCardsSnapshot, scores, handKinds, settledAt; UNIQUE(roundId,playerUserId) |
| ledger_transactions | id, kind ROUND_RESULT/ROUND_REVERSAL/PERIOD_CLOSE, periodId, roundResultId nullable, settlementId nullable, reversesTransactionId nullable UNIQUE, createdAt |
| ledger_entries | id, transactionId, userId, delta BIGINT, balanceAfter BIGINT; UNIQUE(transactionId,userId) |
| settlements | id, periodId UNIQUE, adminUserId, commandId, closedAt, localDate, dailySequence, totalReceivable, totalPayable, completedRoundCount, abortedRoundCount; UNIQUE(localDate,dailySequence) |
| settlement_lines | settlementId, userId, usernameSnapshot, displayNameSnapshot, netBeforeReset, grossWins, grossLosses, completedRoundCount; UNIQUE(settlementId,userId) |
| settlement_transfers | id, settlementId, payerUserId, receiverUserId, amount > 0, sequence |
| settlement_previews | id, adminUserId, periodId, ledgerVersion, tableVersion, summarySnapshot, createdAt; dữ liệu server quản lý |
| command_receipts | actorUserId, commandId, payloadHash, response, createdAt; UNIQUE(actorUserId,commandId) |
| outbox_events | id, aggregateId, version, type, privatePayload, createdAt, publishedAt nullable |

Private payload/snapshot không dùng trực tiếp làm response API. Projection theo người nhận phải lọc trước khi phát. Log vận hành không in password, session token hoặc bộ bài kín.

## 2. Quan hệ và ràng buộc

- Một kỳ chứa nhiều ván và tối đa một quyết toán.
- Mỗi ván chứa 2–8 participant, đúng một cái; con có wager 1–10, cái wager null.
- Mỗi con có tối đa một round_result; con chưa xử không có dòng. Hòa vẫn có result, không cần ledger entry 0.
- Kết quả thắng/thua có một ledger transaction với đúng hai entry đối nhau. Ràng buộc UNIQUE roundResultId cho transaction ROUND_RESULT.
- Ván hủy: giữ result để audit nhưng API đánh dấu vô hiệu theo round.phase; tạo reversal cho từng transaction đã ghi. Không tính kết quả ván hủy vào gross thắng/thua quyết toán.
- Đóng kỳ có một transaction nhiều entry, delta từng tài khoản bằng `-netBeforeReset`; tổng bằng 0. Với kỳ hòa toàn bộ, cho phép transaction không có entry.
- Partial unique index bảo đảm một kỳ OPEN; một ván phase hoạt động. Table row và participant kiểm tra cùng transaction.
- Tổng entries bằng 0 là bất biến giao dịch (kiểm tra dịch vụ và kiểm thử DB; không giả định CHECK đơn hàng kiểm tra được tổng nhiều dòng).
- Không xóa ledger entries hoặc cập nhật delta cũ. Sửa nghiệp vụ bằng transaction bù đã định nghĩa.

## 3. Ranh giới giao dịch

### Bắt đầu ván

Khóa bàn/kỳ, kiểm tra version và sẵn sàng, tạo participants, deck và lượt, xử hai lá đầu cùng ledger liên quan, cập nhật bàn/outbox/receipt; commit rồi phản hồi. Không để client điều khiển trong quá trình chia.

### Hành động ván

Khóa bàn/kỳ/ván, kiểm tra receipt, quyền/version/deadline; áp dụng hành động, log và state, tạo kết quả/entries nếu có, chuyển lượt/hoàn tất, outbox và receipt cùng transaction.

### Hủy ván

Khóa bàn/kỳ/ván/tài khoản; tạo reversal còn thiếu, chuyển ABORTED, đóng timer, dọn ghế theo quy tắc cuối ván, đưa bàn IDLE, lưu outbox/receipt. Không cho chốt khi hoàn tác chưa hoàn thành.

### Chốt kỳ

Khóa bàn/kỳ và accounts theo ID. Kiểm tra preview/sổ xu/tổng, tạo settlement/lines/transfers, ghi PERIOD_CLOSE, số dư 0, đóng kỳ và tạo kỳ mới, reset ready, tăng version, outbox/receipt; một commit.

## 4. Sổ xu minh họa

Con đặt 7 và thắng: con +7, cái −7. Cuối kỳ số dư con +7/cái −7: đóng kỳ ghi con −7/cái +7. Tổng lịch sử mỗi người sau đóng kỳ bằng 0. Bản quyết toán giữ nguyên +7/−7 trước reset để không mất khoản phải trả/nhận.

## 5. Triển khai bảo mật tài khoản

- Băm mật khẩu bằng thuật toán dành cho mật khẩu, ưu tiên Argon2id; cấu hình cụ thể kiểm tra khi triển khai.
- Session cookie HttpOnly, Secure trên HTTPS, SameSite thích hợp; chống CSRF và xác minh Origin cho mutation/socket.
- Endpoint đăng ký luôn tạo USER; không nhận role/balance từ client.
- Tạo Admin đầu tiên bằng tác vụ triển khai có kiểm soát; không tài khoản/mật khẩu mặc định trong mã nguồn.
- Giới hạn thử đăng nhập và tốc độ hành động; reconnect không cấp quyền điều khiển cho session bị thu hồi.

## 6. Schema bàn trực tuyến đã triển khai

Migration `004_live_table.sql` bổ sung `seats` (ghế duy nhất 0–7, cược/ready/rời cuối ván), `live_connections` (một kết nối điều khiển mỗi tài khoản, session và hạn lease), `dealer_transfers` (hai bên, trạng thái và phiên bản thành viên tại lúc yêu cầu). `game_table` có `roster_version` và `last_round_id`; version outbox dùng BIGINT. Các phiên bản bàn/xu trả ra JSON dạng chuỗi để giữ độ chính xác.

Kết nối mới thay quyền sở hữu bằng connection_id; disconnect chỉ xóa đúng connection_id cũ. Bắt đầu ván đọc ghế/cược/ready trong transaction khóa bàn. Hoàn tất ván dọn ghế đã rời/offline, hủy ready và yêu cầu chuyển cái cùng transaction lưu kết quả. Quyết toán/đóng kỳ tiếp tục được bổ sung bằng migration riêng ở giai đoạn 6.
