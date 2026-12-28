# LanDrop — Công cụ chuyển văn bản & tệp tin mạng nội bộ LAN

Ứng dụng desktop ngang hàng (Peer-to-Peer) dành cho Windows 10/11 giúp truyền nhanh văn bản, tệp tin và thư mục dung lượng lớn giữa các máy tính trong cùng mạng LAN — **không cần Internet, không cần máy chủ trung tâm, không cần tài khoản**.

## Tính năng chính (v1)
- **Tự động tìm máy trong LAN:** Phát hiện các PC khác qua UDP Multicast/Broadcast, tự lọc card mạng ảo (WSL/Docker/Hyper-V/VPN) và hỗ trợ nhập tay `IP:Port`.
- **An toàn & mã hóa nội bộ:** Bắt buộc TLS 1.3, xác thực danh tính máy gửi bằng chữ ký Ed25519 (chống giả mạo máy tin cậy), mã đối chiếu 6 chữ số cho lần kết nối đầu và tùy chọn mã PIN.
- **Truyền tệp lớn ổn định:** Streaming theo khối 4 MB có kiểm tra SHA-256 từng khối, hỗ trợ truyền tiếp (resume) trong 24 giờ khi rớt mạng, tự đổi tên chống ghi đè và hỗ trợ tên tệp/đường dẫn tiếng Việt dài.
- **Tiện dụng hằng ngày:** Giao diện Việt hóa hoàn chỉnh hỗ trợ chế độ Sáng/Tối, kéo-thả tệp/thư mục, gửi đồng thời nhiều PC, chạy gọn dưới khay hệ thống (System Tray) và phím tắt gửi nhanh Clipboard (`Ctrl+Shift+L`).

## Hướng dẫn chạy & đóng gói

```powershell
# 1. Cài đặt thư viện (nếu vừa clone mới)
npm.cmd install

# 2. Tải binary Electron (chỉ cần chạy 1 lần nếu postinstall bị bỏ qua)
node node_modules/electron/install.js

# 3. Build và khởi chạy ứng dụng
npm.cmd run build
npx.cmd electron .

# 4. Chạy toàn bộ bộ kiểm thử
npx.cmd vitest run

# 5. Đóng gói bản Portable Windows (chạy không cần quyền Admin)
powershell -ExecutionPolicy Bypass -File scripts/build-portable.ps1
```
