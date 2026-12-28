# Kế hoạch mở rộng tính năng LanDrop (v1.1 & v2.0)

> **Trạng thái:** Chờ phê duyệt trước khi triển khai
> **Nền tảng hiện tại:** LanDrop v1.0 trên nhánh `main` (`ee02a58`, Electron 35.7.5 + TypeScript + React, `144/144` test đạt)
> **Nhánh triển khai dự kiến:** `feat/landrop-v1.1` (tách từ `main`)

---

## Mục tiêu & Nguyên tắc chung

- **Không thêm native C++ addon** (duy trì khả năng build & chạy mượt trên Windows 10/11 không cần Visual Studio Build Tools).
- **Tương thích ngược giao thức v1:** Các máy chạy v1.0 và v1.1 vẫn phát hiện và truyền văn bản/tệp với nhau bình thường.
- **Giữ bản Portable không cần quyền Admin (UAC):** Các tính năng hệ thống như khởi động cùng Windows hoặc menu chuột phải File Explorer dùng khóa Registry cấp người dùng (`HKCU`), hoạt động ngay cả trên máy văn phòng không có quyền Admin.
- **Việt hóa 100% & hỗ trợ cả giao diện Sáng / Tối** cho mọi màn hình, nút bấm và thông báo mới.

---

## Giai đoạn 1 — Bản nâng cấp v1.1 (Tiện ích dùng hằng ngày, tác động cao)

### Task 11: Dán ảnh chụp màn hình trực tiếp từ Clipboard (`Ctrl+V`)
- **Giá trị:** Chụp màn hình bằng `Win+Shift+S` rồi bấm `Ctrl+V` (hoặc nút **Dán ảnh**) trong khung gửi là gửi ngay ảnh `.png` sang PC kia trong 1 giây, kèm xem trước thumbnail.
- **Tệp chạm tới:**
  - `src/shared/ipc-api.ts`, `src/main/preload.ts`, `src/main/ipc.ts` (thêm IPC `clipboard:readImageDataUrl` & `clipboard:stageImageToTemp` lưu ảnh PNG tạm trong `os.tmpdir()`).
  - `src/renderer/components/SendView.tsx` (bắt sự kiện `onPaste` có `image/*`, nút **Dán ảnh**, hiển thị thumbnail xem trước & dọn file tạm sau khi gửi/xóa).
  - `src/renderer/components/__tests__/SendView.test.tsx`.
- **Kiểm chứng:** Test dán ảnh PNG từ clipboard tạo đường dẫn file tạm, hiển thị thumbnail và truyền thành công qua `sendPaths`.

### Task 12: Khởi động cùng Windows (Auto-start) & Biệt danh thiết bị tin cậy
- **Giá trị:** Bật máy lên là LanDrop tự chạy ẩn gọn dưới System Tray; dễ phân biệt các PC tên mặc định khó nhớ (`DESKTOP-8K291A` → `Máy Kế Toán 2`).
- **Tệp chạm tới:**
  - `src/shared/protocol.ts` (thêm `autoStart: boolean` vào `AppSettings`, `alias?: string` vào `TrustedPeer`).
  - `src/main/index.ts` (nhận tham số `--hidden` để mở ẩn dưới Tray; gọi `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })` khi bật/tắt `autoStart`).
  - `src/main/storage/db.ts` (thêm `renameTrustedPeer(deviceId, alias)`).
  - `src/renderer/components/SettingsView.tsx`, `src/renderer/components/TrustedPeersView.tsx`, `src/renderer/components/SendView.tsx` (hiển thị biệt danh ưu tiên kèm tên gốc nhỏ hơn).
- **Kiểm chứng:** Unit test `renameTrustedPeer`, lưu bền vững `autoStart` và hiển thị biệt danh trên thẻ thiết bị.

### Task 13: Menu chuột phải Windows Explorer ("Gửi qua LanDrop") & Mở app kèm danh sách file
- **Giá trị:** Chuột phải bất kỳ tệp hoặc thư mục nào ngoài Windows Explorer → bấm **Gửi qua LanDrop** để mở cửa sổ với tệp đã chọn sẵn.
- **Tệp chạm tới:**
  - `src/main/network/contextMenu.ts` (tạo mới: bật/tắt mục menu chuột phải cấp người dùng `HKCU\Software\Classes\*\shell\LanDrop` và `Directory\shell\LanDrop` không cần quyền Admin, hỗ trợ cả bản cài đặt lẫn portable).
  - `src/main/index.ts` (đọc đường dẫn file từ `process.argv` lúc khởi chạy và trong sự kiện `second-instance`, đẩy xuống renderer qua sự kiện `ui:prefill_paths`).
  - `src/renderer/store/appStore.tsx`, `src/renderer/components/SendView.tsx`, `src/renderer/components/SettingsView.tsx` (nút bật/tắt tích hợp menu chuột phải Windows).
- **Kiểm chứng:** Unit test parser lọc đường dẫn hợp lệ từ `argv` (bỏ qua cờ `--hidden`, `--` của Electron) và test sinh lệnh registry `HKCU` an toàn.

### Task 14: Tiến trình nhận chi tiết + Tìm kiếm, lọc & xóa lịch sử truyền nhận
- **Giá trị:** Thanh tiến trình phía nhận hiện đúng tên tệp & tên máy gửi (thay vì ID nội bộ); tra cứu lại nhanh văn bản hoặc tệp đã nhận từ nhiều ngày trước.
- **Tệp chạm tới:**
  - `src/main/network/server.ts`, `src/main/ipc.ts` (bổ sung `fileName` & `peerName` vào sự kiện `transfer_progress` phía nhận).
  - `src/main/storage/db.ts`, `src/shared/ipc-api.ts` (thêm `clearHistory()` & `deleteHistoryEntry(id)`).
  - `src/renderer/components/HistoryView.tsx` (thanh tìm kiếm theo tên máy/nội dung, bộ lọc `Tất cả / Văn bản / Tệp` và `Gửi / Nhận`, nút **Xóa lịch sử** có xác nhận).
- **Kiểm chứng:** Integration test `server.ts` phát đúng `fileName` & `peerName`; UI test lọc/tìm kiếm/xóa lịch sử trong `HistoryView`.

### Task 15: Tạm dừng / Tiếp tục chủ động (Pause/Resume) & Giới hạn băng thông (Throttle)
- **Giá trị:** Tạm dừng giữa chừng khi gửi tệp hàng chục GB (không xóa `.part`) để dùng mạng họp/gọi video, sau đó bấm **Tiếp tục** chạy nối ngay từ khối 4 MB kế tiếp; tùy chọn giới hạn tốc độ tối đa (VD: 10 / 25 / 50 / 100 MB/s hoặc Không giới hạn).
- **Tệp chạm tới:**
  - `src/shared/protocol.ts` (thêm `maxSpeedMbps: number` vào `AppSettings`, mặc định `0` = không giới hạn).
  - `src/main/network/client.ts` (thêm `pauseTransfer(transferId)` dừng sạch giữa các khối và giữ `InterruptedSession` với trạng thái `paused`; thêm bộ điều tốc token-bucket theo khối khi `maxSpeedMbps > 0`).
  - `src/renderer/components/TransferBar.tsx` (thêm nút **Tạm dừng** bên cạnh **Hủy** cho phiên gửi đang chạy).
  - `src/renderer/components/SettingsView.tsx` (chọn giới hạn băng thông).
- **Kiểm chứng:** Loopback test tạm dừng ở khối 0 rồi tiếp tục hoàn tất file 12 MiB khớp SHA-256 không hỏi xác nhận lại; unit test bộ điều tốc token-bucket.

### Task 16: Phân loại thư mục lưu theo máy gửi / ngày & Tùy chọn âm thanh thông báo
- **Giá trị:** Khi nhận nhiều tệp từ nhiều đồng nghiệp, tự động gom vào `Downloads\LanDrop\<Tên-Máy-Gửi>\` (hoặc theo ngày `YYYY-MM-DD`) giúp thư mục tải về luôn gọn gàng; kèm tiếng chuông nhẹ (có thể tắt) khi có yêu cầu mới hoặc nhận xong.
- **Tệp chạm tới:**
  - `src/shared/protocol.ts` (thêm `folderOrganization: 'flat' | 'by_sender' | 'by_date'` và `soundEnabled: boolean` vào `AppSettings`).
  - `src/main/network/server.ts`, `src/main/storage/files.ts` (chuẩn hóa tên thư mục con qua `sanitizeRelativePath` trước khi tạo).
  - `src/renderer/lib/sound.ts` (tạo âm báo nhẹ bằng Web Audio API — không cần file `.mp3` nặng), `src/renderer/components/SettingsView.tsx`.
- **Kiểm chứng:** Unit test phân loại thư mục `by_sender` (tên máy có ký tự đặc biệt vẫn được lọc an toàn) và `by_date`.

---

## Giai đoạn 2 — Bản mở rộng v2.0 (Đa thiết bị & Đồng bộ nâng cao)

### Task 17: Chế độ Web dự phòng kèm Mã QR (Quick Web Drop cho Điện thoại & PC chưa cài app)
- **Giá trị:** Khi cần gửi tệp/văn bản sang **điện thoại (Android/iOS)** hoặc **PC lạ không có quyền cài app**, chỉ cần bấm **Mở liên kết Web tạm** ngay trong LanDrop → quét mã QR trên màn hình là mở ngay trang gửi/nhận nội bộ trên trình duyệt.
- **Thiết kế an toàn:**
  - Chạy một phiên Web tạm thời bật/tắt thủ công (tự hết hạn sau 15 phút không hoạt động), bảo vệ bằng mã token ngẫu nhiên trên đường dẫn (`/w/<token>`) và mã PIN phiên 4 số.
  - Tạo mã **QR dạng SVG thuần offline** (không gọi API bên ngoài).
  - Dùng HTTP cục bộ trên cổng tạm riêng (chỉ lắng nghe trên card mạng LAN đã chọn) kèm cảnh báo rõ "Chỉ dùng trong mạng LAN tin cậy" để trình duyệt điện thoại không bị chặn bởi chứng chỉ tự ký.
- **Tệp chạm tới:** `src/main/network/webDrop.ts`, `src/renderer/components/WebDropModal.tsx`, `src/renderer/lib/qr.ts`.

### Task 18: Đồng bộ Clipboard 2 chiều cho máy tin cậy & Nâng cấp mã hóa PIN (`pin_salt` + `scrypt`)
- **Giá trị:**
  - **Đồng bộ Clipboard 2 chiều (tùy chọn bật/tắt nhanh ở System Tray):** Copy văn bản ở PC A → tự động đồng bộ sang các PC tin cậy đang mở chế độ này (chống vòng lặp vô hạn bằng mã băm nội dung vừa đồng bộ + bỏ qua dữ liệu nhạy cảm nếu quá lớn).
  - **Nâng cấp PIN v2:** Trả về `pin_salt` ngẫu nhiên theo từng máy trong `/v1/auth/challenge` và dẫn xuất bằng `crypto.scryptSync` (tương thích ngược với máy v1 khi không có `pin_salt`).
- **Tệp chạm tới:** `src/main/network/clipboardSync.ts`, `src/main/security/auth.ts`, `src/main/network/{server,client}.ts`, `src/main/tray.ts`, `src/renderer/components/SettingsView.tsx`.

---

## Lộ trình thực hiện đề xuất

| Đợt | Các Task | Khối lượng | Kết quả nhận được |
| :--- | :--- | :--- | :--- |
| **Đợt 1 (v1.1)** | Task 11 → Task 16 | 6 task độc lập | Hoàn thiện toàn bộ tiện ích PC hằng ngày (dán ảnh, chuột phải Windows, tự khởi động, tìm kiếm lịch sử, Pause/Throttle, tự phân loại thư mục) |
| **Đợt 2 (v2.0)** | Task 17 → Task 18 | 2 task mở rộng | Kết nối thêm điện thoại/máy lạ qua Web + QR, đồng bộ Clipboard 2 chiều và nâng cấp bảo mật PIN `scrypt` |
