# Graphify trong dự án Xì Dách

Graphify được tích hợp để tra cứu cấu trúc mã nguồn và đánh giá phạm vi ảnh hưởng trước khi sửa engine, tài khoản, bàn trực tuyến hoặc persistence. Đây là công cụ phát triển, không tham gia xử lý ván và không phải dependency của server game.

Nguồn chính thức: [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify). Package Python chính thức là `graphifyy` (hai chữ y), đã ghim phiên bản `0.9.132` kèm parser SQL trong `scripts/graphify-requirements.txt`.

## Cài và sử dụng

Yêu cầu Python 3.11.5–3.14. Từ thư mục gốc:

```sh
npm run graph:setup
npm run graph:build
npm run graph -- query "RealtimeController GameStore" --budget 1500
npm run graph -- explain GameStore
npm run graph -- affected GameStore
```

`graph:setup` tạo môi trường `.tools/graphify` riêng. Nếu Python không có trên PATH, đặt biến `GRAPHIFY_PYTHON` thành đường dẫn interpreter. Không cần activate môi trường; launcher Node tự chọn đúng Python trên Windows/macOS/Linux.

`graph:build` chạy AST code-only, rồi tạo báo cáo và HTML bằng clustering không dùng mô hình. Sau khi sửa mã nguồn/migration, chạy lại lệnh này; cache AST được dùng cho file không đổi. Dựng lại hoàn toàn: `npm run graph:build -- --force`.

Kết quả ở `graphify-out/`:

- `graph.html`: mở bằng trình duyệt để xem và tìm các thành phần.
- `GRAPH_REPORT.md`: thống kê và nhóm thành phần.
- `graph.json`: dữ liệu cho query/explain/path/affected.

Skill chính thức nằm ở `.agents/skills/graphify/SKILL.md`; Codex có thể nhận `$graphify` từ lượt tiếp theo. `AGENTS.md` hướng dẫn dùng launcher của dự án và đối chiếu graph với nguồn/test. Khi chỉ cần cập nhật graph theo cấu hình đã chốt, ưu tiên `npm run graph:build`.

## Phạm vi và giới hạn

- Đã dựng graph từ 40 file code: 393 nút, 1.034 liên kết, 11 nhóm ở lần tích hợp đầu tiên. Số lượng thay đổi theo mã nguồn.
- Loại node_modules, dist, môi trường Python, skill, cache, dữ liệu PostgreSQL test, file môi trường và package-lock khỏi phạm vi quét.
- Không kết nối database thật, không cần API key; code-only không gửi mã nguồn tới dịch vụ mô hình.
- 16 file tài liệu được bỏ qua ở lần quét đầu vì chưa bật semantic extraction. Đặc tả luật vẫn đọc tại `docs/01-product-and-rules.md`; graph không chứng minh chương trình thực hiện đúng luật.
- Parser báo 5 file không có symbol được trích xuất (file re-export, test hoặc cấu hình). Vì vậy không dùng graph để kết luận một hàm không có người gọi hoặc không có test; đối chiếu nguồn và bộ kiểm thử khi cần.
- `.tools/` và `graphify-out/` được gitignore và có thể tạo lại bằng hai lệnh setup/build. Skill, launcher và tài liệu được giữ trong dự án. Cập nhật graph bằng `npm run graph:build` sau khi sửa mã hoặc schema.

## Xác minh tích hợp

Đã chạy tạo graph, tạo HTML/báo cáo và truy vấn `RealtimeController GameStore` thành công; query trả đúng các file realtime.ts, game-store.ts, table-store.ts cùng các phương thức liên quan. `pip check` không phát hiện dependency lỗi; launcher vượt `node --check`.

Không thay đổi luật chơi, API hoặc sổ xu trong lần tích hợp này. Bộ 222 test game đã đạt ở giai đoạn 4; không coi kết quả đó là kiểm thử cho Graphify.
