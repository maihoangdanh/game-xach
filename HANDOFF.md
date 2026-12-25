# Bàn giao dự án Xì Dách

File này là điểm vào cho AI hoặc lập trình viên tiếp quản. Đọc cùng `AGENTS.md`, rồi làm theo yêu cầu mới nhất của chủ dự án. Đã nghiệm thu cục bộ. [Lộ trình phát hành 7A–7E](docs/19-release-roadmap.md) chia việc từ khởi tạo PostgreSQL chơi thật tới nghiệm thu 8 người trên staging và mở bàn chính.

## Mockup bàn chơi trên điện thoại

Mở [bản thử bàn 8 người và chat](docs/mobile-table.html) trực tiếp bằng trình duyệt. Trang HTML độc lập dùng bài và tên mẫu cố định để duyệt thiết kế. Nút Chat bàn mở hội thoại từ cạnh dưới, hiển thị trạng thái lượt và giữ bài khi quay lại. Tin nhắn chỉ tồn tại trong trang tới khi tải lại.

Đã kiểm tra bằng Chromium ở 320×568, 390×844 và 430×932: đủ ghế, không tràn ngang, bốc bài, dằn, quắc, chơi lại, gửi tin và về bàn. Tiếp theo là duyệt bố cục trên điện thoại thật, gồm lúc mở bàn phím. Nếu chọn mẫu này cho game thật, tích hợp vào React và bổ sung giao thức chat theo tài khoản cho Socket.IO.

## Mang dự án sang máy khác

Cần Git, Node.js 24 trở lên và npm. Clone từ [repo GitHub](https://github.com/maihoangdanh/game-xach) bằng tài khoản có quyền đọc repo.

```sh
git clone https://github.com/maihoangdanh/game-xach.git
cd game-xach
npm ci
npm run web
```

Mở `http://127.0.0.1:5173/?demo=1` để kiểm tra giao diện với dữ liệu mẫu. Để chơi thật ở máy mới, chuẩn bị PostgreSQL riêng và sao chép `.env.example` thành `.env` cục bộ. Điền `DATABASE_URL`, giữ `APP_ORIGIN=http://127.0.0.1:5173` nếu dùng Vite theo mặc định, rồi chạy `npm run db:migrate` và `npm run server` ở terminal riêng. Nếu DB mới chưa có Admin, tạo bằng `npm run admin:create` theo [README server](apps/server/README.md).

Git mang theo mã nguồn, lockfile, migrations, cấu hình mẫu, kiểm thử và hướng dẫn. Dữ liệu tài khoản, ván, lịch sử quyết toán và số dư nằm trong PostgreSQL. Muốn mang dữ liệu đang chơi sang máy mới, sao lưu và chuyển bản dump qua kênh riêng, restore vào DB dành riêng rồi trỏ `DATABASE_URL` của máy mới vào đó. Xác minh migrations và kiểm tra số dư, số kỳ, lịch sử trước khi tiếp tục. [Cách chuyển dữ liệu sau khi clone](docs/18-postgres-transfer.md)

`.gitattributes` giữ nguyên byte của các migration khi checkout. Database đã áp dụng migration lưu checksum của file. Nếu báo `MIGRATION_CHANGED`, đối chiếu bản mã đã dùng để tạo backup với bản clone trước khi cho ứng dụng ghi dữ liệu.

Các thư mục `node_modules`, `dist`, `.tools`, `graphify-out` và dữ liệu test được tạo lại tại máy đích. Nếu muốn dùng Graphify, cài Python theo [hướng dẫn](docs/12-graphify.md) và chạy `npm run graph:setup` rồi `npm run graph:build`. Để chạy Chromium, dùng `npx playwright install chromium` rồi `npm run test:web`. Cổng 5173 cần trống trong lúc chạy Playwright.

## 1. Xác nhận trạng thái trước khi bắt đầu

1. Kiểm tra thư mục làm việc, đọc [AGENTS.md](AGENTS.md) và [README.md](README.md). Xem `git status --short --branch` để giữ nguyên thay đổi đang làm và `git remote -v` để biết repo đang nối tới đâu.
2. Mở tài liệu của giai đoạn liên quan. Khi cần lần theo kiến trúc hoặc phạm vi ảnh hưởng, dùng Graphify theo `AGENTS.md`, rồi đối chiếu kết quả với mã và test hiện tại. Báo cáo Graphify toàn dự án là ảnh chụp trước khi có frontend. [Hướng dẫn Graphify](docs/12-graphify.md) · [Báo cáo đã lưu](docs/13-graphify-project-analysis.md)
3. Kiểm tra phần nào đã có trong mã, migrations và tests. Tài liệu cũ ghi theo từng mốc nên có thể mô tả một tính năng ở thì tương lai dù đã triển khai. Khi đặc tả và mã lệch nhau, ghi rõ chỗ lệch và tác động trước khi quyết định sửa. Ví dụ, biên bản giai đoạn 1 có câu dễ hiểu nhầm về chuyển cái. Luật đã chốt chỉ cho chuyển cái khi bàn nghỉ.

| Giai đoạn | Trạng thái bàn giao |
|---|---|
| 1–2 | Đặc tả `xi-dach-v1`, engine TypeScript và kiểm thử luật đã có. |
| 3–4 | Tài khoản, PostgreSQL, lịch sử, sổ xu, khôi phục ván và bàn Socket.IO đã có. |
| 5 | Web React cho máy tính và điện thoại đã nối API và Socket.IO. Có chế độ xem trước, đăng nhập, vào ghế, cược, chuyển cái, chơi và xem lịch sử. |
| 6 | Admin xem trước, chốt, lưu quyết toán và reset xu đã triển khai. Migration mới nhất là `005_settlements.sql`. [Biên bản giai đoạn 6](docs/15-phase-6-settlement.md) |
| 7 | Đã thử 8 client qua 4 ván và 2 lần chốt, chuẩn bị cấu hình Linux/Caddy và quy trình vận hành. Cần máy chủ và tên miền để nghiệm thu staging. [Biên bản](docs/17-phase-7-review.md) |

Mốc nghiệm thu mới nhất gồm **229/229 test Vitest**, **3/3 ca Playwright/Chromium** và diễn tập restore PostgreSQL. Ca browser chơi thật có hai tài khoản chơi và một người chờ. Ca 8 người dùng client WebSocket qua 4 ván và 2 lần chốt. [Biên bản nghiệm thu](docs/17-phase-7-review.md)

## 2. Tài liệu cần đọc theo việc

| Việc đang làm | Đọc trước |
|---|---|
| Sửa luật, xử lượt hoặc so bài | [Luật chuẩn](docs/01-product-and-rules.md), [trạng thái](docs/03-state-machines.md), [ca nghiệm thu](docs/06-acceptance-cases.md) |
| Sửa API, thông điệp hoặc quyền xem | [Hợp đồng giao tiếp](docs/05-action-contracts.md), [giao thức Socket.IO đang dùng](docs/11-phase-4-review.md) |
| Làm Admin chốt ngày | [Đặc tả chốt ngày](docs/02-admin-settlement.md), [mô hình dữ liệu](docs/04-data-model.md), [nhóm S](docs/06-acceptance-cases.md), [kế hoạch giai đoạn 6](docs/07-implementation-plan.md) |
| Chạy hoặc sửa giao diện | [README web](apps/web/README.md), [biên bản giao diện](docs/14-phase-5-ui.md) |

## 3. Tìm mã ở đâu

- `packages/game-engine/src/rules.ts` tính điểm và so bài. `round.ts` nhận thao tác, kiểm quyền theo lượt và trả trạng thái mới. Engine độc lập với HTTP, Socket.IO và database.
- `apps/server/src/cli.ts` chạy migration, tạo Admin và mở server. `app.ts` khai báo route HTTP, `auth.ts` quản lý tài khoản và cookie phiên, `history.ts` đọc lịch sử theo quyền.
- `realtime.ts` nhận lệnh và điều phối kết nối, đồng hồ, outbox. `live-contracts.ts` kiểm schema. `table-store.ts` và `table-state.ts` quản lý ghế, cược, sẵn sàng, quyền điều khiển và bàn giao cái.
- `game-store.ts` nối engine với PostgreSQL, lưu hành động, kết quả, receipt, phục hồi và hoàn tác. `ledger.ts` ghi xu. `projection.ts` lọc dữ liệu bàn trước khi gửi từng người. Schema nằm trong `apps/server/migrations/`.
- `apps/web/src/App.tsx` là giao diện chính. `useTable.ts` nhận snapshot, điều phối lệnh và retry. `api.ts` gọi HTTP, `preview.ts` tạo dữ liệu minh họa. Test browser ở `apps/web/e2e/`.

## 4. Các bất biến cần giữ

- Một bàn duy nhất, 2–8 người tính cả nhà cái. Chỉ chiếm ghế mới hoặc chuyển cái khi bàn nghỉ. Người đang chơi được nối lại ghế cũ. Một tài khoản chỉ có một socket điều khiển.
- Tài khoản bắt đầu 0 xu, cược mỗi nhà con từ 1–10 xu nguyên. Số dư có thể âm. Thắng hoặc thua ghi đúng mức cược, hòa không đổi xu. Bút toán đối ứng phải cân bằng. Dùng BIGINT/chuỗi thập phân ở ranh giới PostgreSQL và JSON theo hợp đồng hiện hành.
- Xử xì bàn/xì dách từ hai lá đầu trước giai đoạn bốc. Ngũ linh thuộc giai đoạn sau. Theo đặc tả hiện hành, năm lá phải lật và tổng dưới 21 mới là ngũ linh. Khi xét sớm, kết quả dùng bài cái tại đúng lần xét. Dùng engine để quyết định và tham khảo [luật chuẩn](docs/01-product-and-rules.md) cho các trường hợp biên.
- Mỗi lượt có deadline 60 giây do server giữ. Bốc bài hoặc reconnect giữ nguyên deadline. `TURN_EXPIRED` có thể trả lỗi thao tác đồng thời đã commit xử lý hết giờ. Giao diện cần nhận snapshot mới.
- Server lấy người thực hiện từ phiên đăng nhập, quyền thao tác từ trạng thái server. Dữ liệu gửi về là projection theo người nhận. Giữ đúng quyền đối với bài kín, deck, kết quả và ảnh bài cái lúc xét ở cả HTTP, socket và reconnect.
- Kết quả ván, sổ xu, trạng thái, receipt và outbox ghi trong cùng giao dịch khi áp dụng. Phát thông báo sau commit. Mất ACK thì gửi lại đúng `commandId` và nội dung cũ. Sau lỗi version, đồng bộ lại trước khi tạo thao tác mới.

## 5. Chạy và kiểm thử

Chạy từ thư mục gốc với Node.js 24 trở lên. Sau khi checkout mới, chạy `npm ci`.

| Mục đích | Lệnh |
|---|---|
| Xem giao diện với dữ liệu mẫu | `npm run web`, mở `http://127.0.0.1:5173/?demo=1` |
| Chơi với PostgreSQL | Tạo `.env` cục bộ theo `.env.example`, cấu hình `DATABASE_URL`, chạy `npm run db:migrate`, sau đó chạy `npm run server` và `npm run web` ở hai terminal |
| Tạo Admin đầu tiên | `npm run admin:create` với các biến `ADMIN_*` theo [README server](apps/server/README.md) |
| Build, kiểm tra kiểu và chạy Vitest | `npm run check` |
| Chỉ kiểm thử PostgreSQL hoặc Socket.IO | `npm run test:server` hoặc `npm run test:live` |
| Kiểm thử Chromium | `npx playwright install chromium`, sau đó `npm run test:web` |
| Cập nhật graph sau sửa mã hoặc schema | `npm run graph:build`, xem [Graphify](docs/12-graphify.md) nếu cần cài môi trường Python |

Vite phục vụ frontend ở `http://127.0.0.1:5173`, proxy `/api` và `/socket.io` tới `127.0.0.1:3000`. `APP_ORIGIN` phải khớp địa chỉ mở trong browser. `.env` là cấu hình riêng, giữ ngoài nội dung bàn giao và log. Xem [README web](apps/web/README.md) để chạy hai phiên chơi độc lập.

Test tích hợp tự tạo PostgreSQL riêng. Trên Windows, nếu sandbox ngăn PostgreSQL khởi tạo tiến trình, chạy test trong môi trường được phép. Playwright cần cổng 5173 trống, vì vậy dừng preview của mình trước khi chạy. Nếu gặp lỗi môi trường, ghi lệnh, lỗi cụ thể và phần chưa xác minh vào bàn giao tiếp theo.

## 6. Bảo trì chức năng chốt ngày

1. Bắt đầu từ nhóm nghiệm thu S và đọc các ràng buộc giao dịch trong migrations `001`–`004`. Thêm migration mới cho quyết toán. Giữ nguyên các migration cũ vì runner kiểm checksum.
2. Xây preview và confirm chỉ cho Admin. Preview lấy người có phát sinh trong kỳ, kể cả offline hoặc đã rời bàn, đối chiếu số dư với sổ xu, tính phương án trả và gắn version. Chặn chốt khi có ván đang chơi hoặc đang phục hồi.
3. Confirm dùng chung khóa bàn/kỳ với `START_ROUND`. Trong một giao dịch, kiểm preview và receipt, lưu bản chốt cùng số xu trước reset, ghi bút toán đóng kỳ, mở kỳ mới, hủy sẵn sàng và đề nghị chuyển cái còn treo. Commit rồi phát cập nhật. `postLedger` hiện chỉ hỗ trợ giao dịch kết quả/hoàn tác với hai entry, nên cần thiết kế đường ghi đóng kỳ phù hợp với ràng buộc mới.
4. Nối giao diện Admin xem trước, xác nhận và xem lịch sử. Người chơi chỉ xem phần của mình. Giữ số nợ lịch sử sau khi reset. Kỳ đóng theo thao tác Admin, dùng `Asia/Ho_Chi_Minh` cho ngày hiển thị. Sổ ghi bằng xu, trạng thái trả nợ giữ theo đặc tả.
5. Kiểm thử preview cũ, yêu cầu lặp, hai Admin chốt đồng thời, START cạnh tranh với confirm, rollback khi ghi lỗi, người offline và kết quả sau reset. Dùng ví dụ chuẩn `+18/+7/−15/−10` để đối chiếu tổng 25 xu mỗi phía và số dư sau chốt. [Đặc tả chi tiết](docs/02-admin-settlement.md)

Rà soát Graphify còn ghi một điểm tách riêng. Login/logout chờ cập nhật realtime sau khi giao dịch phiên đã commit, nên lỗi phát outbox có thể ảnh hưởng phản hồi HTTP. Mới xác định qua mã nguồn, chưa xác minh bằng thử nghiệm gây lỗi ở đúng luồng login/logout. [Phân tích dự án](docs/13-graphify-project-analysis.md)

## 7. Quy trình kết thúc mỗi lượt có thay đổi

1. Chạy kiểm tra phù hợp với phần vừa sửa. Sau khi sửa mã hoặc schema, cập nhật Graphify theo `AGENTS.md`. Ghi kết quả quan sát được, các bước còn chờ và giới hạn đã biết.
2. Cập nhật mục **Lần bàn giao gần nhất** trong file này cùng với phần công việc. Ghi việc đã xong, file hoặc migration liên quan, kiểm tra đã chạy và việc cụ thể cần làm tiếp. Cập nhật trạng thái giai đoạn nếu đã sang mốc mới.
3. Dùng `git status` và `git diff` để kiểm tra phạm vi, rồi stage đúng file của lượt đó. Giữ `.env`, bản dump, dữ liệu kiểm thử, cache, build output và chỉnh sửa ngoài phạm vi ở ngoài commit. Kiểm tra lại bằng `git diff --cached --check` và `git diff --cached --name-only`.
4. Commit cả thay đổi dự án và `HANDOFF.md`, rồi push thường tới `origin/main` của [maihoangdanh/game-xach](https://github.com/maihoangdanh/game-xach). Nếu remote có commit mới, đồng bộ sau khi đọc thay đổi để giữ lịch sử chung.
5. Đối chiếu `git rev-parse HEAD` với `git ls-remote origin refs/heads/main`. Báo mã commit và kết quả push. Nếu push bị chặn, giữ commit ở local và ghi rõ lỗi để lượt sau tiếp tục.

### Lần bàn giao gần nhất

- Đã lập [lộ trình 7A–7E](docs/19-release-roadmap.md), gồm từng đầu việc, điều kiện hoàn thành và cách phân biệt mốc chạy máy cá nhân, staging và phát hành cho nhóm.
- Lượt này cập nhật tài liệu. Kiểm tra liên kết nội bộ và diff Git. Mốc test ứng dụng theo [biên bản nghiệm thu](docs/17-phase-7-review.md).
- Bắt đầu từ 7A với PostgreSQL dùng lâu dài. Máy làm việc mới từng chạy PostgreSQL tạm cho test. [Hướng dẫn chuyển PostgreSQL](docs/18-postgres-transfer.md)

Mẫu giao việc cho AI mới:

> Đọc `AGENTS.md` và `HANDOFF.md`, kiểm tra workspace và đối chiếu tài liệu với mã. Chọn chặng còn dở trong `docs/19-release-roadmap.md`. Ghi kết quả thực tế và phần còn lại vào bàn giao.
