# Hướng dẫn sử dụng mLANDrop chi tiết

Tài liệu này mô tả đầy đủ cách cài đặt, sử dụng và xử lý sự cố cho phần mềm **mLANDrop** (`© 2026 mLANDrop — Phần mềm nội bộ LAN`) — chuyển văn bản, trò chuyện 1-1, ảnh chụp màn hình và tệp/thư mục dung lượng lớn trong mạng nội bộ LAN.

---

## 1. Bắt đầu nhanh trong 3 bước
1. **Mở mLANDrop trên cả hai máy tính** đang kết nối chung một mạng LAN (Ethernet hoặc Wi-Fi nội bộ).
2. Chờ 2–3 giây để danh sách máy tính trực tuyến tự động hiện ra trong mục **Gửi** *(nếu router chặn broadcast, bấm **+ Nhập IP** và nhập IPv4 của máy nhận, ví dụ `192.168.1.50`)*.
3. Tích chọn 1 hoặc nhiều máy nhận → nhập văn bản / dán ảnh / kéo-thả tệp hoặc thư mục → bấm **Gửi**.

---

## 2. Gửi văn bản, ảnh chụp màn hình & tệp lớn
- **Gửi nhanh từ Clipboard:** Nhấn phím tắt toàn cục **`Ctrl + Shift + L`** (có thể đổi hoặc tắt trong *Cài đặt*) ở bất kỳ ứng dụng nào để mở mLANDrop và nạp sẵn nội dung vừa sao chép. Văn bản vượt quá 10 MB sẽ tự động chuyển thành tệp `.txt`.
- **Dán ảnh chụp màn hình (`Ctrl + V`):** Chụp màn hình bằng `Win + Shift + S`, sau đó bấm `Ctrl + V` trong ô nhập văn bản hoặc bấm nút **Dán ảnh**. Ảnh PNG sẽ được tạo tạm kèm hình thu nhỏ xem trước để gửi ngay.
- **Tạm dừng / Tiếp tục (Pause/Resume):** Khi đang gửi tệp lớn, bấm **Tạm dừng** ở thanh tiến trình bên dưới (dữ liệu đã truyền theo khối 4 MB được giữ lại tối đa 24 giờ). Bấm **Tiếp tục** để nối tiếp ngay từ khối kế tiếp mà không hỏi xác nhận lại.
- **Giới hạn tốc độ gửi:** Vào *Cài đặt → Giới hạn tốc độ gửi tối đa* (chọn `10`, `25`, `50`, `100 MB/s` hoặc `Không giới hạn`) nếu không muốn chiếm hết băng thông mạng khi họp trực tuyến.
- **Menu chuột phải Windows Explorer:** Bật *"Thêm Gửi qua mLANDrop vào menu chuột phải Explorer"* trong *Cài đặt* (cấp người dùng `HKCU`, không cần quyền Admin). Chuột phải tệp/thư mục bất kỳ → chọn **Gửi qua mLANDrop**.

---

## 3. Chia sẻ với điện thoại & PC chưa cài app (Web & Mã QR)
1. Tại tab **Gửi**, chọn sẵn các tệp muốn cho tải xuống (nếu có), sau đó bấm **Web & QR** → **Bật phiên Web & Tạo mã QR**.
2. Dùng camera điện thoại (Android/iOS cùng Wi-Fi) quét mã QR hiển thị trên màn hình, hoặc mở đường dẫn LAN trên trình duyệt của PC khác.
3. Nhập **mã PIN 4 số** hiển thị trên máy tính để gửi văn bản, tải tệp lên PC hoặc tải xuống các tệp chia sẻ.
4. Phiên Web chỉ chạy trong mạng nội bộ, tự khóa tạm 1 phút nếu nhập sai PIN 6 lần, và **tự động tắt sau 15 phút** (hoặc khi bạn bấm **Dừng phiên Web**).

---

## 4. Bảo mật, Chế độ nhận, Thiết bị tin cậy & Mã PIN
- **4 Chế độ nhận (cột bên trái & System Tray):**
  - *Hỏi trước:* Luôn hiện hộp thoại duyệt nội dung trước khi nhận.
  - *Tự nhận máy tin cậy:* Tự nhận từ máy đã ghim tin cậy; máy mới vẫn hỏi.
  - *Chỉ máy tin cậy:* Chặn toàn bộ máy lạ.
  - *Tắt nhận:* Tạm dừng nhận mọi kết nối.
- **Mã đối chiếu 6 chữ số & Tin cậy:** Lần đầu kết nối với máy mới, cả hai màn hình hiển thị chung 1 mã 6 chữ số. Tích **Luôn tin cậy máy này** để ghim khóa Ed25519 (bỏ qua yêu cầu PIN ở các lần sau). Vào tab **Tin cậy** để đặt **Biệt danh** dễ nhớ cho từng máy.
- **Cảnh báo đỏ "Khóa thiết bị thay đổi":** mLANDrop tự chặn cứng nếu một máy dùng cùng mã thiết bị với PC tin cậy nhưng khóa Ed25519 không khớp (chống giả mạo trong mạng dùng chung).
- **Mã PIN:** Bật trong *Cài đặt* để buộc máy chưa tin cậy phải nhập đúng PIN (lưu cục bộ bằng `scrypt` + muối ngẫu nhiên).

---

## 5. Đồng bộ Clipboard 2 chiều & Tiện ích chạy nền
- **Đồng bộ Clipboard 2 chiều:** Bật trong *Cài đặt* hoặc bật/tắt nhanh từ biểu tượng khay hệ thống (System Tray). Văn bản bạn sao chép sẽ tự đẩy sang các máy tin cậy trực tuyến (có chống vòng lặp CRLF và tự bỏ qua khóa riêng tư PEM / nội dung ẩn của trình quản lý mật khẩu).
- **Tự phân loại thư mục nhận:** Chọn lưu chung (`Downloads\mLANDrop`), chia theo **Tên máy gửi** hoặc chia theo **Ngày (`YYYY-MM-DD`)** trong *Cài đặt*. Tệp trùng tên luôn được tự đổi thành `tên (1).ext`, không bao giờ ghi đè.
- **Khởi động cùng Windows & Chế độ Portable:** Bật *Khởi động cùng Windows* để tự chạy ẩn dưới khay hệ thống. Khi dùng bản Portable, giữ tệp rỗng `portable.flag` cạnh file `.exe` để toàn bộ dữ liệu nằm gọn trong thư mục `data/`.

---

## 5.5. Tính năng mới trên mLANDrop v2.5
- **Trao đổi 1-1 trong LAN (Tab Trao đổi):** Nhắn tin nhanh dạng bong bóng với từng máy, nhấn `Enter` để gửi, `Ctrl+V` để dán ảnh chụp màn hình, hoặc bấm `📎 Tệp` đính kèm tệp gửi thẳng.
- **Bảng lệnh nhanh (`Ctrl + K`):** Mở hộp tìm kiếm nhanh từ bất kỳ màn hình nào để nhảy tới tab, chọn máy để chat, bật/tắt Mini Drop, đổi chế độ nhận hoặc chèn mẫu văn bản.
- **Cửa sổ Thả Nhanh nổi (Mini Drop):** Bấm biểu tượng cửa sổ nổi trên thanh tiêu đề (hoặc từ khay hệ thống) để mở khung thả nhỏ gọn luôn nổi trên mọi ứng dụng Windows.
- **Gộp tệp `.zip` & Đo tốc độ LAN:** Khi chọn nhiều tệp nhỏ (>20 tệp), tích **Gộp thành 1 tệp .zip khi gửi** để giảm chi phí tạo từng tệp nhỏ. Mỗi thẻ thiết bị hiển thị độ trễ `ms` và nút **Đo LAN** kiểm tra băng thông thực ngay trong bộ nhớ (không ghi ổ cứng).
- **Thư viện Mẫu văn bản & Sao lưu cấu hình:** Lưu sẵn các đoạn văn bản hay gửi trong mục **Mẫu ▾**, và dùng **Xuất / Nhập cấu hình (.json)** trong *Cài đặt* để mang danh sách máy tin cậy & mẫu văn bản sang máy mới (khóa riêng tư và mã PIN không bao giờ bị xuất ra ngoài).
- **Chứng chỉ tin cậy nội bộ LAN nhúng sẵn trong `.exe`:** File Portable `.exe` đã được ký số nội bộ LAN và nhúng sẵn chứng chỉ công khai. Lần mở đầu trên máy mới, mLANDrop sẽ đề nghị cài chứng chỉ tin cậy (1 chạm, không cần quyền Admin) và tự gỡ cờ chặn Internet (`Unblock-File`); bạn cũng có thể xem trạng thái, cài lại hoặc gỡ chứng chỉ trong mục **Cài đặt**.

---

## 6. Xử lý sự cố thường gặp
| Vấn đề | Cách khắc phục |
| :--- | :--- |
| Không thấy máy tính kia trong LAN | Kiểm tra 2 máy có chung mạng/subnet; vào *Cài đặt → Card mạng ưu tiên* chọn đúng card Ethernet/Wi-Fi thật (bỏ qua WSL/Docker/VPN); hoặc bấm **+ Nhập IP** để nối trực tiếp. |
| Bị Windows Firewall chặn cổng | Mở PowerShell (Administrator) chạy lệnh sao chép từ biểu ngữ cảnh báo trong app (`netsh advfirewall firewall add rule name="mLANDrop" dir=in action=allow program="<đường_dẫn>\mLANDrop.exe" enable=yes profile=private,domain`). |
| Đứt mạng khi đang gửi tệp lớn | App tự thử lại 30 giây đầu; nếu vẫn mất mạng, bấm **Tiếp tục** ở thanh dưới cùng trong vòng 24 giờ để truyền tiếp từ khối 4 MB kế tiếp. |
