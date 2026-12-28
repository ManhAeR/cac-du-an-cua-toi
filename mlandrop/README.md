# mLANDrop — Công cụ chuyển văn bản & tệp tin mạng nội bộ LAN

Ứng dụng desktop ngang hàng (Peer-to-Peer) dành cho Windows 10/11 giúp truyền nhanh văn bản, ảnh chụp màn hình, tệp tin và thư mục dung lượng lớn giữa các máy tính trong cùng mạng LAN — **không cần Internet, không cần máy chủ trung tâm, không cần tài khoản**.

> **Bản quyền:** `© 2026 mLANDrop — Phần mềm nội bộ LAN` · Phiên bản tự động tăng số patch sau mỗi lần commit (xem [package.json](package.json) và [src/shared/appMeta.ts](src/shared/appMeta.ts)).

## Tính năng chính (v2.5+)
- **Giao diện Studio hiện đại:** Thanh tiêu đề tùy biến Windows 11 kèm nhãn phiên bản đầy đủ (`v2.5.x`) & bản quyền, chế độ Sáng/Tối theo hệ điều hành + 4 bảng màu nhấn (*Xanh Dương, Chàm Indigo, Xanh Ngọc, Hổ Phách*), vùng kéo-thả toàn cửa sổ (Global Drop Overlay), biểu đồ tốc độ truyền (sparkline), thống kê lưu lượng hôm nay và thông báo tương tác có nút mở thư mục/sao chép ngay.
- **Đóng gói `.exe` đơn tệp kèm chứng chỉ tin cậy nội bộ LAN:** Khi build Portable qua `scripts/build-portable.ps1`, chứng chỉ công khai `mLANDrop-LAN-Trust.cer` được nhúng trực tiếp vào trong `.exe` và file `.exe` được ký số SHA-256 Authenticode. Lần chạy đầu, phần mềm tự gỡ cờ chặn (`Unblock-File`) và đề nghị cài chứng chỉ tin cậy 1 chạm (hoặc cài/gỡ bất cứ lúc nào trong *Cài đặt*).
- **Trao đổi 1-1 LAN & Tiện ích tốc độ cao:** Tab **Trao đổi** nhắn tin bong bóng theo từng máy (`Enter` gửi nhanh, `Ctrl+V` dán ảnh), **Bảng lệnh nhanh (`Ctrl+K`)**, **Cửa sổ Thả Nhanh nổi (Mini Drop)** luôn ghim trên màn hình, **Thư viện Mẫu văn bản nhanh** (`Mẫu ▾`), tự nhận diện dung lượng/số tệp & **gộp nhiều tệp thành 1 file `.zip`** khi gửi, cùng đo độ trễ `ms` và **Đo tốc độ LAN** ngay trong bộ nhớ.
- **Tự động tìm máy trong LAN:** Phát hiện các PC khác qua UDP Multicast/Broadcast, tự lọc card mạng ảo (WSL/Docker/Hyper-V/VPN), đặt biệt danh cho thiết bị tin cậy và hỗ trợ nhập tay `IP:Port`.
- **An toàn & mã hóa nội bộ:** Bắt buộc TLS 1.3, xác thực danh tính máy gửi bằng chữ ký Ed25519, mã đối chiếu 6 chữ số cho lần kết nối đầu, bảo vệ mã PIN bằng `scrypt` + muối ngẫu nhiên (`pin_salt`), cùng **Xuất / Nhập cấu hình JSON** (không bao giờ xuất khóa riêng tư hay mã PIN).
- **Truyền tệp lớn linh hoạt:** Streaming theo khối 4 MB kiểm tra SHA-256 từng khối, hỗ trợ **Tạm dừng / Tiếp tục (Pause/Resume)** trong 24 giờ, **giới hạn tốc độ gửi**, tự phân loại thư mục lưu theo máy gửi hoặc theo ngày, chống ghi đè và hỗ trợ tên tệp/đường dẫn tiếng Việt dài.
- **Tiện ích hằng ngày:** Giao diện Việt hóa hoàn chỉnh, trang **Hướng dẫn sử dụng chi tiết** tích hợp sẵn trong ứng dụng, dán ảnh chụp màn hình trực tiếp (`Ctrl+V` / **Dán ảnh**), tích hợp menu chuột phải Windows Explorer (**Gửi qua mLANDrop**, không cần quyền Admin), khởi động cùng Windows, âm báo nhẹ, tìm kiếm/lọc/xóa lịch sử và phím tắt gửi nhanh Clipboard (`Ctrl+Shift+L`).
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
