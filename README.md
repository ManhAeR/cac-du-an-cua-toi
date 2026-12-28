# mLANDrop — Công cụ chuyển văn bản & tệp tin mạng nội bộ LAN

Ứng dụng desktop ngang hàng (Peer-to-Peer) dành cho Windows 10/11 giúp truyền nhanh văn bản, ảnh chụp màn hình, tệp tin và thư mục dung lượng lớn giữa các máy tính trong cùng mạng LAN — **không cần Internet, không cần máy chủ trung tâm, không cần tài khoản**.

## Tính năng chính (v2.0)
- **Tự động tìm máy trong LAN:** Phát hiện các PC khác qua UDP Multicast/Broadcast, tự lọc card mạng ảo (WSL/Docker/Hyper-V/VPN), đặt biệt danh cho thiết bị tin cậy và hỗ trợ nhập tay `IP:Port`.
- **An toàn & mã hóa nội bộ:** Bắt buộc TLS 1.3, xác thực danh tính máy gửi bằng chữ ký Ed25519, mã đối chiếu 6 chữ số cho lần kết nối đầu và bảo vệ mã PIN bằng `scrypt` + muối ngẫu nhiên (`pin_salt`, tương thích ngược v1).
- **Truyền tệp lớn linh hoạt:** Streaming theo khối 4 MB kiểm tra SHA-256 từng khối, hỗ trợ **Tạm dừng / Tiếp tục (Pause/Resume)** trong 24 giờ, **giới hạn tốc độ gửi**, tự phân loại thư mục lưu theo máy gửi hoặc theo ngày, chống ghi đè và hỗ trợ tên tệp/đường dẫn tiếng Việt dài.
- **Tiện ích hằng ngày:** Giao diện Việt hóa hoàn chỉnh (chế độ Sáng/Tối), trang **Hướng dẫn sử dụng chi tiết** tích hợp sẵn trong ứng dụng (có tìm kiếm & lọc chủ đề), dán ảnh chụp màn hình trực tiếp (`Ctrl+V` / **Dán ảnh**), tích hợp menu chuột phải Windows Explorer (**Gửi qua mLANDrop**, không cần quyền Admin), khởi động cùng Windows, âm báo nhẹ, tìm kiếm/lọc/xóa lịch sử và phím tắt gửi nhanh Clipboard (`Ctrl+Shift+L`).
- **Tài liệu hướng dẫn đầy đủ:** Xem [docs/HUONG-DAN-SU-DUNG.md](docs/HUONG-DAN-SU-DUNG.md).
- **Mở rộng đa thiết bị:** Chế độ **Web & Mã QR tạm thời** (tạo QR offline, có PIN 4 số & tự tắt sau 15 phút) cho điện thoại hoặc PC chưa cài app, cùng tùy chọn **Đồng bộ Clipboard 2 chiều** giữa các máy tin cậy.

## Hướng dẫn chạy & đóng gói

```powershell
# 1. Cài đặt thư viện (nếu vừa clone mới)
npm.cmd install

# 2. Build và khởi chạy ứng dụng
npm.cmd run build
npx.cmd electron .

# 3. Chạy toàn bộ bộ kiểm thử
npx.cmd vitest run

# 4. Đóng gói bản Portable Windows (chạy không cần quyền Admin)
powershell -ExecutionPolicy Bypass -File scripts/build-portable.ps1
```
