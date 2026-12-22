# Triển khai và vận hành Xì Dách

Cấu hình mẫu dùng một máy Linux, một tiến trình Node.js 24 trở lên do systemd quản lý, PostgreSQL và Caddy. Caddy phục vụ Web tĩnh, chuyển `/api/*` và `/socket.io/*` tới Node ở loopback. Dùng cùng hostname HTTPS cho giao diện, API và WebSocket để cookie phiên và kiểm tra Origin hoạt động. Caddy tự chuyển tiếp WebSocket và quản lý chứng chỉ khi DNS/cổng đã sẵn sàng. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) · [Caddy HTTPS](https://caddyserver.com/docs/automatic-https)

## Chuẩn bị bản phát hành

1. Provision DNS cho tên miền, mở 80/443 cho proxy và giữ cổng Node 3000 cùng PostgreSQL 5432 trong mạng riêng phù hợp. Tạo role PostgreSQL riêng cho ứng dụng với quyền trên DB/schema của nó để chạy migration. Dùng PostgreSQL có client tools tương thích để sao lưu. Với DB từ xa, cấu hình TLS xác minh máy chủ theo nhà cung cấp.
2. Tạo tài khoản và group hệ thống `xi-dach`. Cài Node tại `/usr/bin/node` hoặc chỉnh `ExecStart` tương ứng. Bản phát hành đặt tại `/opt/xi-dach/releases/<mã-bản>`, link `/opt/xi-dach/current` trỏ vào bản đang chạy. Đóng gói cả engine, server, migrations, frontend và lockfile. Cài dependencies bằng `npm ci` và chạy `npm run build` trên Linux. Node cần quyền đọc bản phát hành và quyền kết nối DB.
3. Tạo `/etc/xi-dach/server.env` từ [mẫu cấu hình](../deploy/server.env.example) với quyền đọc giới hạn cho quản trị hệ thống. Đổi hostname trong `APP_ORIGIN` thành URL HTTPS chính xác và điền DSN. Nếu mật khẩu có ký tự đặc biệt, percent-encode phần mật khẩu trong DSN. systemd nạp file bằng `EnvironmentFile`. [systemd.exec](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html)
4. Trỏ `current` vào bản đã build. Sao chép **nội dung** `apps/web/dist` vào `/srv/xi-dach/web` sao cho `/srv/xi-dach/web/index.html` tồn tại và user Caddy đọc được. Chọn thời điểm chuyển bản khi bàn nghỉ. Giữ bản phát hành và bundle web trước đó để có thể quay lại.
5. Sao lưu DB trước khi nâng phiên bản. Chạy migration với cấu hình ứng dụng, kiểm tra exit code rồi mới khởi động service. Ví dụ:

```sh
sudo systemd-run --wait --collect --pipe +  --property=User=xi-dach +  --property=EnvironmentFile=/etc/xi-dach/server.env +  --property=WorkingDirectory=/opt/xi-dach/current +  /usr/bin/node apps/server/dist/cli.js migrate
```

Ở lần cài đầu, tạo Admin bằng lệnh `admin` thay cho `migrate`. Dùng một bản riêng quyền 0600 của `server.env` có thêm `ADMIN_USERNAME`, `ADMIN_DISPLAY_NAME`, `ADMIN_PASSWORD`, rồi thay đường dẫn `EnvironmentFile` trong lệnh tạm bằng đường dẫn file đó. Bỏ file bootstrap sau khi tạo xong. [README server](../apps/server/README.md)

## Khởi động và kiểm tra

- Cài [unit systemd](../deploy/xi-dach.service) vào `/etc/systemd/system/xi-dach.service`, chạy `sudo systemctl daemon-reload`, rồi `sudo systemctl enable --now xi-dach`. Mỗi schema chỉ chạy một tiến trình điều phối bàn.
- Cài [Caddyfile](../deploy/Caddyfile) vào vị trí cấu hình Caddy. Đặt `XI_DACH_DOMAIN=cards.example.com` theo tên miền thật trong môi trường service Caddy hoặc thay dòng địa chỉ trong bản cấu hình trên máy chủ. Nếu dùng biến môi trường với service, đặt cùng biến lúc validate. Chạy `caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile` trước khi reload Caddy.
- Chạy `curl -fsS https://cards.example.com/api/health`. Mong đợi HTTP 200 với `{"status":"ok"}`. Probe kiểm tra kết nối DB và kỳ mở. Mở trang qua HTTPS, đăng nhập, đảm bảo browser nhận cookie Secure, HttpOnly và WebSocket kết nối thành công. Thử 2 người chơi, reload giữa ván và đối chiếu bài/đồng hồ, sau đó chốt một kỳ thử bằng Admin.
- Dùng `sudo systemctl status xi-dach caddy`, `sudo journalctl -u xi-dach -u caddy --since '15 min ago'` và [audit SQL](../deploy/audit.sql) để xem trạng thái bàn, các kỳ và outbox. Mong đợi một kỳ mở, tổng xu bằng 0, số tài khoản lệch ledger bằng 0 và số giao dịch mất cân bằng bằng 0. Đối chiếu số ván/bản chốt với mốc gần nhất. Audit chỉ đọc.

## Vận hành bàn và xử lý sự cố

- Cuối buổi, Admin mở **Sổ xu → Chốt ngày**, xem trước, kiểm tra tổng phải trả bằng tổng được nhận, rồi xác nhận. Nếu preview cũ hoặc ván đang chạy, đợi bàn về trạng thái nghỉ và lấy preview mới. Nếu mất ACK, dùng nút gửi lại yêu cầu cũ. Xác minh lịch sử kỳ đã xuất hiện và mọi số dư về 0.
- Khi Web chạy nhưng báo mất kết nối, kiểm tra hostname/Origin trên browser, WebSocket có nhận HTTP 101, và đường dẫn proxy còn nguyên. Giới hạn theo IP ở backend hiện nhìn IP của proxy, nên đăng ký và reconnect dồn dập có thể dùng chung hạn mức. Kiểm thử nhóm 8 người trên hostname thật trước khi mở cho nhiều nhóm truy cập.
- Khi health 503 hoặc outbox tồn lâu, xem trạng thái PostgreSQL, lỗi khởi động service và kết nối DB. Sau khi dịch vụ trở lại, tải lại snapshot và kiểm tra lịch sử trước khi thao tác thêm. Nếu đang phục hồi ván hoặc audit báo lệch, dừng việc bắt đầu ván/chốt, giữ backup và đối chiếu ledger/receipts.
- Khởi động lại theo `sudo systemctl restart xi-dach` trong khung bảo trì. Khi ứng dụng lên, kiểm tra health, vị trí bàn, deadline và số dư. Khi có ván đang hoạt động, server đọc snapshot và xử lý lượt đã quá hạn.

## Sao lưu và diễn tập khôi phục

Cấu hình libpq service `xi_dach_live` cho DB cần sao lưu và `xi_dach_restore` cho **DB diễn tập trống** trên môi trường cách ly. Dùng role có quyền phù hợp và quản lý xác thực qua password file quyền 0600 hoặc cơ chế của nhà cung cấp. Kiểm tra `current_database()` và địa chỉ máy chủ trước restore. Lưu bản dump ngoài thư mục web, giới hạn quyền truy cập và giữ thêm bản ở nơi lưu trữ riêng. Backup chứa dữ liệu người chơi và lịch sử bài/ván. [PostgreSQL backup và restore](https://www.postgresql.org/docs/current/backup-dump.html)

```sh
umask 077
backup="xi-dach-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --file="$backup" --dbname='service=xi_dach_live'
pg_restore --list "$backup"
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges +  --dbname='service=xi_dach_restore' "$backup"
psql -X 'service=xi_dach_restore' -f deploy/audit.sql
```

Cho DB khôi phục dùng role sở hữu schema phù hợp với server staging. So sánh số ván, số bản chốt, kỳ mở và tổng sổ xu với mốc backup, rồi thử đăng nhập/chơi trên cấu hình staging riêng. Lên lịch sao lưu theo mức mất dữ liệu chấp nhận được, tối thiểu trước mỗi migration và sau buổi chơi cần lưu lại. Ghi thời điểm backup, checksum, kết quả phục hồi và thời gian cần để mở lại dịch vụ.

Chạy `npm run test:restore` để diễn tập bằng dữ liệu mẫu. Cần `pg_dump`, `pg_restore` và `psql` tương thích PostgreSQL test trên PATH, hoặc đặt `XI_DACH_PG_BIN` tới thư mục chứa chúng. Lệnh tự dùng cụm PostgreSQL tạm, chạy audit và kiểm tra ứng dụng đọc được bản nợ đã khôi phục.

Nếu bản phát hành mới lỗi, dừng tiếp nhận ván. Có thể chuyển lại code và bundle cũ khi chúng tương thích schema hiện tại. Khi cần khôi phục schema hoặc dữ liệu, dừng tiến trình ghi, diễn tập restore sang DB mới, xác minh audit, đánh giá dữ liệu phát sinh sau mốc backup rồi mới chuyển kết nối qua DB đã khôi phục. Giữ DB cũ để đối chiếu. Trước khi mở lại production, thu hồi các phiên đang còn hiệu lực trên **DB đã khôi phục** bằng `UPDATE sessions SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL`. Người chơi đăng nhập lại để tạo phiên mới.
