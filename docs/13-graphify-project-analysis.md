# Phân tích toàn dự án bằng Graphify

Phạm vi: snapshot mã nguồn và tài liệu trước khi ghi báo cáo này, ngày 21/12/2026. Đã phân tích cấu trúc 40 file code/cấu hình (gồm SQL) và đọc đầy đủ 17 tài liệu, tổng khoảng 31.331 từ. Không quét dependencies, build output, môi trường Python, dữ liệu test hoặc file môi trường. Không sửa logic game trong lượt phân tích này.

## Kết luận

Kiến trúc hiện có đủ các lớp của giai đoạn 1–4: engine luật thuần, API tài khoản, lưu ván/sổ xu và bàn Socket.IO. Giao diện phase5, Admin chốt kỳ phase6 và nghiệm thu vận hành phase7 vẫn còn phải làm. Graph giúp lần theo sự phụ thuộc; nó không thay thế chạy test, thử trình duyệt hoặc chứng minh tính đúng của luật.

Điểm nên xử lý trước giao diện: đồng bộ ba chỗ sai lệch tài liệu, kiểm thử lỗi phát outbox trong luồng login/logout, và chọn cách frontend truy cập HTTP/WebSocket cùng origin qua proxy.

## Kiến trúc và luồng chính

```mermaid
flowchart TD
    HTTP[HTTP tài khoản và lịch sử] --> Auth[AuthService và session]
    Socket[Socket.IO COMMAND] --> Table[TableStore: ghế, ready, chuyển cái]
    Socket --> Store[GameStore: ván, receipt, recovery]
    Store --> Engine[Engine: startRound / reduceRound]
    Store --> PG[PostgreSQL transaction và sổ xu]
    Table --> PG
    Auth --> PG
    PG --> Outbox[Outbox sau commit]
    Outbox --> Projection[Projection riêng theo người nhận]
    Projection --> Socket
```

Đây là sơ đồ diễn giải từ graph và nguồn, không phải mọi cạnh đều là lời gọi hàm trực tiếp.

1. **Bắt đầu ván:** `RealtimeController` nhận lệnh đã kiểm schema; `startSeatedRound` lấy ghế/cược từ DB, kiểm tra cái/ready/kết nối và gọi engine. State, participant, kết quả ban đầu, ledger và outbox cùng transaction. Xem [game-store.ts](../apps/server/src/game-store.ts).
2. **Hành động và hết giờ:** `GameStore.apply` kiểm quyền điều khiển, receipt/version rồi gọi `reduceRound`. Deadline được ưu tiên khi đã quá hạn. `TURN_EXPIRED` có thể đi kèm state đã commit; giao diện phải nhận snapshot mới dù ACK lỗi. [Engine](../packages/game-engine/src/round.ts), [realtime](../apps/server/src/realtime.ts).
3. **Xu:** `persist` ghi phần kết quả mới; `postLedger` ghi hai entry đối ứng trong cùng transaction. PostgreSQL kiểm tra các ràng buộc lúc commit. Bù bằng reversal, không viết lại lịch sử. [ledger.ts](../apps/server/src/ledger.ts), [migrations](../apps/server/migrations/001_core.sql).
4. **Bài kín và reconnect:** session xác định actor; `live_connections` xác định socket điều khiển; `tableSnapshot` lọc bài cho từng người. Phát snapshot sau commit; client dùng số dư tuyệt đối, không cộng dồn event. [table-store.ts](../apps/server/src/table-store.ts), [projection.ts](../apps/server/src/projection.ts).

## Phát hiện và việc cần làm

| Mức | Phát hiện đã đối chiếu | Hành động đề nghị |
|---|---|---|
| P2 — cần kiểm thử lỗi | `app.ts:40–42` chờ `revalidateUser` sau khi `AuthService.login` đã commit phiên mới, nhưng trước khi đặt cookie. `revalidateUser` chờ `publish`, nơi lỗi DB/outbox có thể ném lên. Khi đó login có thể trả 500 dù phiên cũ đã bị thu hồi và phiên mới đã tạo; logout có đường đi tương tự ở `app.ts:47`. Đây là kết luận tĩnh theo đường gọi, **chưa fault-injection luồng login/logout trong lượt này**. | Thêm test lỗi UPDATE outbox khi login/logout. Tách lỗi phát sau commit khỏi kết quả xác thực, vẫn giữ cơ chế thu hồi quyền và retry/resync. |
| P3 — mâu thuẫn tài liệu | `docs/08-phase-1-review.md:9` ghi “bàn giao giữa ván”; luật chuẩn và A13 cấm đổi cái khi đang chơi. | Sửa thành “giữa hai ván, khi bàn IDLE”. Không đổi luật hoặc engine. |
| P3 — trạng thái tài liệu cũ | `docs/04-data-model.md:3` nói ghế và chuyển cái sẽ làm sau, nhưng mục 6 và migration004 đã có. | Cập nhật mở đầu để chỉ quyết toán còn ở phase6. |
| P3 — mã lỗi chưa thống nhất | A10 tại `docs/06-acceptance-cases.md:116` yêu cầu INVALID_WAGER cho 0/11/1.5/chuỗi; `parseCommand` thực tế trả INVALID_INPUT cho payload sai schema. Test realtime cũng kỳ vọng INVALID_INPUT. | Ghi rõ lỗi schema ở transport là INVALID_INPUT; INVALID_WAGER dành cho điều kiện nghiệp vụ tương ứng. |
| P3 — hướng dẫn engine cũ | Engine README mô tả thứ tự check và một số phần projection/server bằng ngôn ngữ dự kiến. | Cập nhật tài liệu hiện hành; giữ biên bản lịch sử với mốc giai đoạn rõ ràng. |

Không sửa các mục trên trong lượt phân tích để graph và chứng cứ vẫn phản ánh đúng snapshot được rà soát.

## Những điểm quan trọng cho phase5–6

- `APP_ORIGIN`/cookie Strict và transport chỉ WebSocket cần thử bằng browser thật. HTTP hiện chưa đăng ký CORS/preflight handler; frontend khác origin không tự hoạt động chỉ nhờ CORS của Socket.IO. Có thể dùng proxy cùng origin cho `/api` và `/socket.io`, rồi kiểm thử login, reconnect và upgrade. Đây là việc tích hợp còn lại, không phải bằng chứng rằng bản triển khai cùng origin bị lỗi.
- Chỉ một tiến trình live giữ advisory lock cho mỗi schema. Mô hình phù hợp một bàn; không mặc định mở nhiều replica có quyền xử ván.
- Trước khi làm chốt ngày, dùng cùng khóa bàn/kỳ với START, giữ ledger append-only, lưu snapshot quyết toán trước reset. Hiện `postLedger` chỉ hỗ trợ ROUND_RESULT/ROUND_REVERSAL và hai entry; không tái sử dụng nguyên trạng cho PERIOD_CLOSE mà bỏ qua thiết kế/ràng buộc của phase6.
- Số dư/version bàn là chuỗi; UI không ép thành Number để tính xu lâu dài. Command retry giữ ID và payload cũ; thao tác mới sau resync dùng ID mới.
- Các node Admin/settlement trong graph là **đặc tả dự kiến**, không chứng minh có endpoint/schema/giao diện tương ứng.

## Điểm phụ thuộc lớn

| Thành phần | Số cạnh trong graph | Phạm vi nên kiểm tra khi đổi |
|---|---:|---|
| ensure | 39 | Mã lỗi và điều kiện toàn server |
| reduceRound | 26 | Luật, lượt, timeout, replay/recovery |
| transaction | 22 | Tài khoản, bàn, ván, ledger |
| authenticate | 20 | HTTP, socket, reconnect, lịch sử |
| GameStore | 20 | Kết quả, receipt, xu, outbox, recovery |

Số cạnh là mức kết nối trong graph, không phải số lời gọi runtime. Chưa phát hiện vòng import trong graph. Không tự động đề xuất chia nhỏ module chỉ vì centrality cao hoặc cohesion thấp: các hàm dùng chung đương nhiên có nhiều cạnh, còn graph chứa cả type/config/test/tài liệu.

## Chất lượng và giới hạn graph

- **470 nút, 1.118 cạnh, 17 nhóm**; gồm 77 node semantic từ tài liệu và 14 cạnh triển khai–đặc tả được đối chiếu thêm, đánh dấu INFERRED với confidence 0.95. EXTRACTED/INFERRED là nguồn chứng cứ, không phải tỷ lệ chương trình đúng.
- Coverage đầy đủ 17/17 tài liệu; chi tiết trong `graphify-out/coverage.json`. 5 file code không có symbol được parser trích xuất, gồm re-export, test dùng callback và cấu hình; không được hiểu là không có test.
- Chẩn đoán trước build: 0 cạnh thiếu endpoint, 0 endpoint không tìm thấy; 20 cạnh tham chiếu ngoài; 6 self-loop; 4 cạnh lặp chính xác; 55 cạnh cùng cặp endpoint bị gộp trong graph có hướng. Graph vẫn dùng để điều hướng, nhưng có thể mất loại quan hệ hoặc nhiều vị trí lời gọi. Raw extraction và GRAPH_HEALTH được giữ để kiểm tra.
- Báo cáo tự động đếm 131 symbol có tối đa một cạnh. Đặc biệt các bảng SQL có thể thiếu liên kết từ chuỗi truy vấn TypeScript; không kết luận đó là mã chết hoặc bảng không dùng.
- Cohesion thô cho các nhóm chính: engine **0.07314974182444062**, tài khoản/quyền **0.09435028248587571**, SQL **0.08200290275761973**, persistence **0.07474600870827286**, live **0.13086770981507823**. Đây là chỉ số cấu trúc graph, không phải điểm chất lượng phần mềm.
- Token semantic/cost **không có số đo** vì công cụ agent không cung cấp usage; không được hiểu placeholder 0 của thư viện là phân tích miễn phí. Không gọi API mô hình bên ngoài.
- Benchmark nội bộ ước tính 13,4× ít token hơn mỗi truy vấn (~2.338 token/query so với ~31.333 token đọc thô). Đây là phép ước lượng của công cụ trên bốn câu hỏi mẫu, không phải số token thực tế tiết kiệm hay benchmark độ chính xác.

## Artifact và cách dùng lại

- [Graph HTML](../graphify-out/graph.html), [báo cáo tự động](../graphify-out/GRAPH_REPORT.md), [health report](../graphify-out/GRAPH_HEALTH.md).
- Bản snapshot riêng được giữ ở `graphify-out/full-review/` để lần build code-only sau không ghi đè bản phân tích đầy đủ.
- `npm run graph -- query "GameStore transaction"` để tra graph hiện tại.
- `npm run graph:build` vẫn là cập nhật **code-only**, không tái đọc semantic tài liệu mới. Khi tài liệu thay đổi, gọi skill `$graphify` phân tích lại; không coi manifest/cache là nội dung luôn mới.
- Đã chạy extraction, merge, coverage check, health check, HTML export, query/explain, cycles và benchmark. **Không chạy lại 222 test game** trong lượt phân tích này; 222/222 là kết quả đã được xác minh ở lượt hoàn thành phase4.
