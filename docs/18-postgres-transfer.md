# Mang dữ liệu PostgreSQL sang máy mới

Repo chứa mã nguồn. Bản dump riêng chứa tài khoản ứng dụng, số xu, ván, sổ xu, các kỳ và lịch sử chốt ngày. Chuyển file dump qua kênh riêng. Thư mục `backups/` và file `*.dump` được Git bỏ qua.

## Tạo bản sao lưu trên máy đang có dữ liệu

Xác định PostgreSQL của game từ `DATABASE_URL` hiện dùng. Để chụp đúng số xu lúc chuyển máy, đợi bàn về trạng thái nghỉ và dừng tiến trình game trước khi xuất. Chuẩn bị PostgreSQL client `pg_dump` có phiên bản chính bằng hoặc mới hơn máy nguồn. Chạy các lệnh sau ở PowerShell và thay cổng, user, tên database theo cấu hình thật. PostgreSQL sẽ hỏi mật khẩu trực tiếp trong terminal nếu cần.

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$dump = "backups/xi-dach-$stamp.dump"
pg_dump -h 127.0.0.1 -p 5432 -U xi_dach -d xi_dach -Fc -f $dump
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed' }
pg_restore --list $dump
if ($LASTEXITCODE -ne 0) { throw 'Cannot read backup archive' }
Get-FileHash -Algorithm SHA256 -LiteralPath $dump
```

Dùng cùng chế độ TLS với database đang phục vụ ứng dụng nếu DB ở xa. Ghi lại checksum và kết quả từ `psql -X -h HOST -p PORT -U ROLE -d DATABASE -f deploy/audit.sql` khi nguồn đã ngừng ghi. `pg_dump` định dạng custom sẽ được nạp bằng `pg_restore`. [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html)

## Khôi phục sau khi clone repo

1. Cài PostgreSQL tương thích và PostgreSQL client tools. Dùng cùng phiên bản chính với nguồn hoặc phiên bản mới hơn. Tạo role PostgreSQL cho game và **database trống riêng** do role đó sở hữu. Ví dụ chạy các lệnh dưới bằng tài khoản quản trị PostgreSQL:

   ```powershell
   createuser -h 127.0.0.1 -p 5432 -U postgres --pwprompt xi_dach
   createdb -h 127.0.0.1 -p 5432 -U postgres -T template0 -O xi_dach xi_dach_restored
   ```

   `createuser --pwprompt` hỏi mật khẩu role mới ngay trong terminal. Nếu role `xi_dach` đã tồn tại và có thể đăng nhập, bỏ qua bước tạo role.

2. Đặt file dump ở thư mục riêng rồi đối chiếu SHA-256 với bản nguồn bằng `Get-FileHash -Algorithm SHA256`. Khôi phục **trước khi chạy migration hoặc khởi động game**, vì archive chứa cả schema và bảng checksum migration. Trong thư mục repo đã clone:

   ```powershell
   $dump = 'D:/DuLieu/xi-dach.dump'
   pg_restore -h 127.0.0.1 -p 5432 -U xi_dach -d xi_dach_restored --exit-on-error --single-transaction --no-owner --no-privileges $dump
   if ($LASTEXITCODE -ne 0) { throw 'Restore failed' }
   psql -X -h 127.0.0.1 -p 5432 -U xi_dach -d xi_dach_restored -f deploy/audit.sql
   if ($LASTEXITCODE -ne 0) { throw 'Audit query failed' }
   ```

   `--single-transaction` áp dụng toàn bộ lần nạp trong một giao dịch. So sánh số ván, số kỳ chốt và tổng xu với audit nguồn. Mong đợi một kỳ mở, không tài khoản lệch sổ, không giao dịch mất cân bằng. [PostgreSQL pg_restore](https://www.postgresql.org/docs/current/app-pgrestore.html)

3. Chạy `npm ci`, sao chép `.env.example` thành `.env` và trỏ `DATABASE_URL` vào `xi_dach_restored` bằng role/mật khẩu PostgreSQL của máy mới. Sau đó chạy `npm run db:migrate`, `npm run server` và `npm run web`. Đăng nhập bằng tài khoản game cũ và đối chiếu số dư, lịch sử ván và lịch sử chốt ngày. Bản dump lưu tài khoản game trong DB, vì vậy dùng lại tài khoản Admin đã có. Role kết nối PostgreSQL được tạo riêng ở bước 1.

Giữ DB nguồn và file sao lưu đến khi đối chiếu xong. Nếu chuyển hẳn sang máy mới, để server nguồn dừng trong lúc chuyển để hai bản dữ liệu không tiếp tục phát sinh độc lập.
