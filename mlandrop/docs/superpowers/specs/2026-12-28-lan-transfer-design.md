# Thiết kế phần mềm chuyển văn bản & file trong mạng LAN (Working name: LanDrop)

> **Trạng thái:** Sẵn sàng phê duyệt (đã qua rà soát kỹ thuật)
> **Ghi chú:** Các mục đánh dấu **[Người dùng chọn]** là quyết định trực tiếp từ bạn; các mục đánh dấu **[Đề xuất thiết kế]** là lựa chọn kỹ thuật mình chốt sẵn để tối ưu kiến trúc — bạn có thể yêu cầu đổi bất kỳ mục nào trước khi sang bước lập kế hoạch chi tiết.

---

## 1. Mục đích & Bối cảnh (Intent & Why)

Xây dựng một ứng dụng desktop nhẹ, chạy trực tiếp giữa các máy tính (PC) trong cùng mạng nội bộ (LAN) để chuyển nhanh văn bản và file/thư mục mà **không cần Internet, không cần tài khoản đám mây, không cần ổ USB và không cần dựng máy chủ trung tâm**.

- **Đối tượng sử dụng:** Cá nhân có nhiều PC trong mạng gia đình hoặc nhóm nhỏ/văn phòng làm việc chung mạng LAN.
- **Kịch bản sử dụng chính:**
  - Gửi nhanh đoạn văn bản, đường link, đoạn mã từ PC này sang PC khác và sao chép ngay vào clipboard.
  - Gửi 1 file, nhiều file hoặc cả thư mục dung lượng lớn (từ vài KB đến hàng chục GB) với tốc độ tối đa của mạng LAN.

---

## 2. Mục tiêu, Ngoài phạm vi & Phản mục tiêu

### Mục tiêu (Goals)
1. **Tự động phát hiện không cần cấu hình (Zero-config):** Mở app là tự thấy các PC khác đang chạy app trong cùng mạng LAN trong ~2–3 giây; hỗ trợ nhập tay `IP:Port` khi router/VLAN chặn broadcast/multicast.
2. **Truyền văn bản & file/thư mục mượt mà:**
   - Gửi văn bản (UTF-8, hỗ trợ tiếng Việt, đoạn code dài) kèm nút sao chép nhanh ở máy nhận.
   - Gửi file đơn, nhiều file hoặc cây thư mục lồng nhau (giữ nguyên cấu trúc thư mục và tên tiếng Việt).
   - Truyền file lớn (>10 GB) bằng cơ chế streaming theo khối (chunk), giữ RAM thấp ổn định và tận dụng tối đa băng thông LAN (100 Mbps – 1 Gbps+).
3. **An toàn trong mạng dùng chung:**
   - Mặc định **hỏi xác nhận** ở máy nhận (hiển thị tên máy gửi, danh sách/số lượng file, tổng dung lượng) trước khi ghi dữ liệu xuống ổ đĩa.
   - Mã hóa toàn bộ đường truyền (TLS 1.3), xác thực mật mã danh tính máy gửi và ghim khóa công khai cho **Thiết bị tin cậy**.
   - Tùy chọn bật **Mã PIN** cho môi trường văn phòng đông người.
4. **Ổn định & tiện dụng hằng ngày:**
   - Hiển thị tiến độ theo thời gian thực (tốc độ MB/s, thời gian còn lại, tiến độ từng file), cho phép hủy từ cả 2 phía và hỗ trợ truyền tiếp (resume) tức thì khi rớt mạng giữa chừng với file lớn.
   - Chạy gọn dưới khay hệ thống (System Tray), hỗ trợ kéo-thả file/thư mục và phím tắt gửi nhanh clipboard.
   - Lưu lịch sử gửi/nhận cục bộ (xem lại văn bản đã nhận, mở nhanh thư mục chứa file).

### Ngoài phạm vi ở phiên bản 1 (Non-Goals)
- Truyền dữ liệu qua Internet / vượt NAT / dùng máy chủ trung gian (relay server).
- Ứng dụng di động (Android/iOS) hoặc giao diện Web cho máy không cài app *(giao thức thiết kế mở trên HTTPS không dùng mTLS để v2 có thể thêm Web/Mobile client trực tiếp)*.
- Hệ thống tài khoản người dùng, đăng nhập, phân quyền doanh nghiệp (AD/LDAP).
- Đồng bộ hóa thư mục 2 chiều tự động liên tục (như Syncthing/Dropbox).
- Nhắn tin nhóm kiểu chat room lâu dài.

### Phản mục tiêu (Anti-Goals — thất bại dù chạy đúng kỹ thuật)
- Ngốn tài nguyên khi chạy ngầm (chiếm >150 MB RAM khi ở chế độ chờ trong System Tray).
- Âm thầm ghi đè file đang có sẵn trong thư mục đích.
- Treo giao diện hoặc lỗi khi gặp file >4 GB, đường dẫn dài trên Windows (>260 ký tự), hoặc tên file có dấu tiếng Việt/ký tự đặc biệt.
- Bắt buộc người dùng tra IP thủ công trong mạng LAN thông thường.
- Cho phép máy lạ trong cùng LAN giả mạo máy tin cậy hoặc tự ý đẩy file vào ổ cứng máy nhận.

---

## 3. Các phương án đã cân nhắc (Approaches)

| Phương án | Mô tả ngắn | Đánh đổi | Trạng thái |
| :--- | :--- | :--- | :--- |
| **1. App Desktop ngang hàng (P2P)** | Mỗi PC chạy app nhẹ ở System Tray, tự tìm nhau trong LAN và truyền trực tiếp. | Cả máy gửi và máy nhận đều cần chạy app; cần quyền Windows Firewall cho cổng nội bộ. | **[Người dùng chọn]** — Tốc độ cao nhất, không phụ thuộc máy chủ, trải nghiệm mượt nhất cho nhóm PC cố định. |
| **2. Host + Web Client** | 1 PC chạy server nội bộ, các PC khác mở trình duyệt vào địa chỉ IP để gửi/nhận. | Không cần cài app trên máy khách, nhưng luôn cần 1 máy làm trạm, phải nhớ IP, trải nghiệm gửi thư mục và thông báo kém mượt. | Không chọn |
| **3. Mô hình lai (P2P + Phòng chung + Web dự phòng)** | Kết hợp app P2P, không gian phòng dùng chung nhiều máy và link web tạm. | Linh hoạt nhất nhưng phức tạp quản lý trạng thái phòng, dọn bộ nhớ tạm và phân quyền phòng. | Không chọn (có thể mở rộng dần từ Phương án 1) |

---

## 4. Môi trường mục tiêu & Nền tảng công nghệ

- **Hệ điều hành mục tiêu [Người dùng chọn]:** **Windows 10 / Windows 11 (x64)** — đóng gói cả bản cài đặt NSIS và bản portable `.exe` chạy ngay không cần cài runtime rời. Kiến trúc Electron + Node.js giữ nguyên tính đa nền tảng cho macOS/Linux sau này.
- **Ngăn xếp công nghệ [Người dùng chọn — cập nhật theo môi trường máy]:** **Electron (Node.js TypeScript + React)** *(thay cho Tauri v2 để không cần cài Rust / Visual Studio C++ Build Tools trên máy Windows hiện tại; giữ nguyên 100% kiến trúc bảo mật, giao thức và trải nghiệm)*.
  - *Lý do:* Chạy trực tiếp trên Node.js sẵn có với các module chuẩn (`node:crypto`, `node:tls`, `node:https`, `node:dgram`, `node:fs`), không phụ thuộc native C++ addon, đóng gói được cả bộ cài NSIS và bản portable `.exe` chạy không cần quyền Admin.
  - *Ghi chú dung lượng & RAM:* Do nhúng Chromium/Electron, bộ cài sẽ khoảng ~70–95 MB và RAM ở chế độ chờ ~80–150 MB (vẫn tối ưu để giữ cửa sổ ẩn gọn nhẹ dưới System Tray).
- **Môi trường mạng & Quyền hệ thống [Đề xuất thiết kế]:**
  - Hoạt động hoàn toàn offline trên mạng LAN nội bộ (Ethernet/Wi-Fi).
  - **Windows Firewall:** Bộ cài đặt (installer) đăng ký luật inbound cho **cả hai hồ sơ mạng `Private` và `Domain`** (vì mạng văn phòng thường thuộc profile `Domain`; không mở cho `Public`).
  - **Bản Portable `.exe`:** Chạy **không yêu cầu nâng quyền UAC** để người dùng văn phòng không có quyền Admin vẫn mở app dùng được bình thường; dựa vào hộp thoại Windows Firewall mặc định khi được phép, và hiển thị cảnh báo kèm hướng dẫn khắc phục trong app nếu cổng inbound bị chặn.

---

## 5. Kiến trúc hệ thống

```mermaid
flowchart LR
    subgraph PC_A["PC A (LanDrop)"]
        UI_A["Desktop UI & System Tray<br/>(React + TypeScript)"]
        Core_A["Core Engine (Node.js / TS)<br/>Discovery | Auth & TLS | Transfer Client/Server | Storage"]
        UI_A <--> Core_A
    end

    subgraph PC_B["PC B (LanDrop)"]
        Core_B["Core Engine (Node.js / TS)<br/>Discovery | Auth & TLS | Transfer Client/Server | Storage"]
        UI_B["Desktop UI & System Tray<br/>(React + TypeScript)"]
        Core_B <--> UI_B
    end

    Core_A <-- "UDP Multicast / Broadcast<br/>(Phát hiện thiết bị)" --> Core_B
    Core_A <-- "HTTPS / TLS 1.3 + Ed25519 Auth<br/>(Handshake + Stream Chunk 4 MB)" --> Core_B
```

### Các module chính trong Core Engine (Node.js / TypeScript)
1. **`Identity & Security Manager`:**
   - Sinh cặp khóa định danh dài hạn **Ed25519** (`device_id` = rút gọn từ khóa công khai) và chứng chỉ **TLS tự ký** (ECDSA P-256) trong lần chạy đầu tiên; lưu bền vững tại `%APPDATA%\LanDrop\` (hoặc cạnh file `.exe` khi bật chế độ portable).
   - Quản lý danh sách **Thiết bị tin cậy (Trusted Peers)** lưu `(device_id, ed25519_pubkey, tls_cert_fingerprint, display_name)`.
2. **`Discovery Service`:**
   - Phát gói tin hiện diện (UDP Multicast `224.0.0.167:53317` kèm UDP Subnet Broadcast dự phòng) định kỳ 3 giây/lần và ngay khi mở app / bấm làm mới.
   - Metadata công khai trong gói tin: `protocol_version`, `device_id`, `display_name`, `os`, `tcp_port`, `pin_required` (boolean), `pubkey_short`.
   - Đánh dấu thiết bị ngoại tuyến sau 10 giây không nhận heartbeat (hoặc ngay khi nhận gói `goodbye` lúc thoát app).
   - **Lọc card mạng:** Tự động ưu tiên card mạng vật lý (Ethernet/Wi-Fi), bỏ qua loopback và các card ảo (WSL/Hyper-V/Docker/VPN), đồng thời cho phép người dùng chọn thủ công card mạng trong Cài đặt.
   - **Kết nối thủ công:** Nhập `IP` hoặc `IP:Port` để gọi trực tiếp `GET /v1/info`, vượt qua trường hợp router/VLAN chặn broadcast.
3. **`Transfer Server` & `Transfer Client` (HTTPS trên nền TLS 1.3):**
   - Lắng nghe cổng TCP mặc định `53317` (tự chuyển sang cổng trống kế tiếp nếu trùng và công bố qua Discovery).
   - Dùng **HTTP/1.1 trên nền TLS 1.3** (không dùng mTLS ở tầng transport) để tận dụng streaming chuẩn, dễ gỡ lỗi và tương thích thẳng với Web client ở v2.
4. **`Storage & History Manager`:**
   - Lưu cấu hình, thiết bị tin cậy, lịch sử gửi/nhận cục bộ và danh sách phiên truyền bị gián đoạn (cho phép tiếp tục).
   - Ghi dữ liệu an toàn qua tệp tạm `.part` kèm tệp siêu dữ liệu `.part.meta`, chỉ di chuyển (atomic rename) vào thư mục đích sau khi xác minh toàn vẹn từng khối.

---

## 6. Giao thức truyền dữ liệu, Bảo mật & Truyền tiếp

### Mô hình xác thực & bảo mật [Đề xuất thiết kế]
- **Mã hóa đường truyền:** Mọi kết nối đều dùng **TLS 1.3** (chống nghe lén trên Wi-Fi/LAN dùng chung).
- **Xác thực mật mã máy gửi (chống giả mạo `device_id`):**
  - Trước khi gửi văn bản hoặc mở phiên truyền file, máy gửi gọi `POST /v1/auth/challenge` để lấy `nonce` ngắn hạn (hiệu lực 60 giây).
  - Máy gửi ký số **Ed25519** lên `(nonce, receiver_tls_cert_fp, transfer_id, method_path)` và đính kèm `device_id`, `ed25519_pubkey`, `signature` vào yêu cầu tiếp theo.
  - Cơ chế này chứng minh mật mã máy gửi thực sự sở hữu khóa bí mật ứng với `device_id`, ngăn hoàn toàn việc giả mạo thiết bị tin cậy mà vẫn giữ tương thích trình duyệt cho v2.
- **Lần đầu kết nối (TOFU-on-first-send):**
  - Máy chưa tin cậy được gửi yêu cầu xem trước (manifest danh sách file hoặc yêu cầu gửi văn bản) để hiện hộp thoại xác nhận ngay, kèm **mã đối chiếu 6 chữ số** sinh từ `(sender_pubkey, receiver_tls_cert_fp)` hiển thị giống nhau ở cả 2 PC.
  - Dữ liệu file **tuyệt đối chưa được nhận** và văn bản chỉ giữ tạm trong RAM cho tới khi người nhận bấm Chấp nhận (từ chối sẽ hủy ngay).
  - Khi người nhận đánh dấu **"Tin cậy thiết bị này"**, khóa công khai Ed25519 được ghim lại; nếu lần sau cùng `device_id` nhưng khóa khác đi, ứng dụng chặn cứng và báo cảnh báo đỏ.
- **Mã PIN [Đề xuất thiết kế]:**
  - Áp dụng thống nhất cho **cả văn bản và file**, và **chỉ áp dụng với máy chưa tin cậy** (máy đã tin cậy đi qua bằng xác thực Ed25519).
  - Là **PIN tĩnh** (4–8 ký tự) cấu hình trong Cài đặt, lưu cục bộ dạng băm có muối, xác thực bằng `HMAC-SHA256(pin_secret, nonce || receiver_tls_cert_fp)` (không truyền PIN thô có thể phát lại).
  - Trạng thái `pin_required` được công bố qua Discovery và `/v1/info` để máy gửi hỏi nhập PIN riêng cho từng máy đích cần PIN (không làm nghẽn các máy khác khi gửi đồng thời nhiều PC).
- **Thứ tự kiểm tra quyền ở máy nhận:**
  1. Kiểm tra **Chế độ nhận** (`Tắt nhận` → từ chối ngay; `Chỉ máy tin cậy` → từ chối nếu không nằm trong danh sách tin cậy).
  2. Xác minh chữ ký Ed25519 của máy gửi & đối chiếu khóa đã ghim (nếu lệch khóa → chặn và cảnh báo).
  3. Nếu máy gửi chưa tin cậy và máy nhận có bật PIN → xác minh mã PIN.
  4. Nếu máy gửi đã tin cậy và bật chế độ tự nhận → chấp nhận ngay; ngược lại hiển thị hộp thoại xác nhận cho người dùng.

### Luồng truyền Văn bản (Text Transfer)
1. Sau bước lấy challenge, máy gửi gọi `POST /v1/text` với payload JSON `{ transfer_id, sender, text, created_at }` (giới hạn mặc định 10 MB; lớn hơn tự chuyển thành file `.txt`).
2. Nếu tự nhận (máy tin cậy): lưu vào lịch sử, hiện thông báo toast, và (nếu bật tùy chọn) tự động sao chép vào clipboard.
3. Nếu cần hỏi trước: hiện hộp thoại với đoạn xem trước (~200 ký tự) + nút `[Chấp nhận & Sao chép]`, `[Chấp nhận]`, `[Từ chối]`.

### Luồng truyền File & Thư mục (2-Phase + Block-Hashed Streaming) [Đề xuất thiết kế]
1. **Pha 1 — Chuẩn bị (`POST /v1/transfers/prepare`):**
   - Máy gửi gửi bản kê: `{ transfer_id, sender, total_size, chunk_size: 4194304, files: [{ file_id, relative_path, size, mtime }] }`.
   - Máy nhận kiểm tra an toàn `relative_path` (chặn `..`, đường dẫn tuyệt đối, ký tự cấm trên Windows, tên thiết bị dành riêng `CON`, `NUL`, `PRN`, `COM1`...) và kiểm tra **dung lượng trống ổ đĩa đích** (báo lỗi rõ và từ chối sớm nếu không đủ chỗ).
   - Khi được chấp nhận: trả về `{ status: "accepted", session_token, resume_chunks: { file_id: next_chunk_index } }`.
2. **Pha 2 — Truyền luồng theo khối 4 MB (`PUT /v1/transfers/{transfer_id}/files/{file_id}/chunks/{chunk_index}` hoặc 1 luồng HTTP mang khung khối 4 MB):**
   - Mỗi khối 4 MB được tính SHA-256 **trong 1 lượt đọc duy nhất (single-pass)** ở máy gửi và kiểm chứng song song khi ghi vào tệp tạm `.part` ở máy nhận.
   - Sau mỗi khối hợp lệ, máy nhận cập nhật tệp siêu dữ liệu nhẹ `.part.meta` ghi nhận chỉ số khối đã hoàn tất cùng `(size, mtime)` của file gốc.
   - Khi hoàn tất khối cuối cùng: thực hiện `atomic rename` từ thư mục tạm sang thư mục đích. Nếu tên file đã tồn tại, tự động đổi tên thành `ten_file (1).ext`, `ten_file (2).ext` (không bao giờ ghi đè âm thầm). Đường dẫn dài trên Windows (>260 ký tự) tự động dùng tiền tố mở rộng `\\?\`.
3. **Hủy & Truyền tiếp (Cancel & Resume) [Đề xuất thiết kế]:**
   - **Hủy chủ động (`POST /v1/transfers/{transfer_id}/cancel`):** Dừng luồng ngay từ cả 2 phía và xóa sạch `.part` + `.part.meta`.
   - **Gián đoạn mạng ngoài ý muốn:**
     - Chỉ áp dụng truyền tiếp cho **phiên truyền bị gián đoạn** (cùng `transfer_id` + `file_id`); kéo-thả lại file thành lần gửi mới sẽ tạo `transfer_id` mới để tránh nhầm lẫn.
     - Tự động thử kết nối lại trong 30 giây đầu cho các đợt rớt Wi-Fi ngắn; nếu lâu hơn, phiên được giữ ở hàng chờ **"Bị gián đoạn — Thử lại"** (lưu `.part` và `session_token` tối đa **24 giờ**, tự dọn khi khởi động app).
     - Khi bấm tiếp tục, máy gửi kiểm tra `(size, mtime)` file nguồn (nếu file bị sửa đổi thì gửi lại từ đầu), sau đó nối tiếp **ngay từ khối 4 MB kế tiếp** mà không cần đọc lại hàng GB đã truyền.
     - Phiên truyền tiếp dùng lại `session_token` ban đầu (gắn với `transfer_id` và khóa Ed25519 của máy gửi) nên máy nhận không bị hiện lại hộp thoại hỏi xác nhận lần hai.
4. **Gửi đồng thời tới nhiều PC:** Tạo phiên `TransferClient` độc lập song song cho từng máy đích để 1 máy mạng chậm không kéo tụt tốc độ các máy khác.

---

## 7. Trải nghiệm người dùng & Phác thảo giao diện

### Phác thảo màn hình chính (Desktop Window)

```text
+-------------------------------------------------------------------------+
| LanDrop  [● Sẵn sàng - PC-VanPhong (192.168.1.24)]       [Cài đặt] [_][x]|
+------------------+------------------------------------------------------+
| > Gửi            | THIẾT BỊ TRONG LAN (3)     [+ Nhập IP]  [Làm mới]    |
|   Lịch sử        | +----------------+ +----------------+ +------------+ |
|   Tin cậy        | | [✓] PC-KeToan  | | [ ] Laptop-An  | | [ ] PC-Lab | |
|   Cài đặt        | | 192.168.1.31   | | 192.168.1.45   | | ★ Tin cậy  | |
|                  | | 🔒 Cần PIN     | |                | |            | |
| ---------------- | +----------------+ +----------------+ +------------+ |
| Chế độ nhận:     |                                                      |
| (●) Hỏi trước    | NỘI DUNG CẦN GỬI                                     |
| ( ) Tự nhận      | +--------------------------------------------------+ |
|     máy tin cậy  | | Nhập hoặc dán văn bản tại đây...                 | |
| ( ) Chỉ máy      | |                              [Dán từ Clipboard]  | |
|     tin cậy      | +--------------------------------------------------+ |
| ( ) Tắt nhận     | +--------------------------------------------------+ |
|                  | |   Kéo thả File / Thư mục vào đây                 | |
|                  | |        [+ Chọn File]   [+ Chọn Thư mục]          | |
|                  | +--------------------------------------------------+ |
|                  | Đã chọn: 2 file, 1 thư mục (1.42 GB)                 |
|                  |                                  [ Gửi tới 1 máy ]   |
+------------------+------------------------------------------------------+
| Đang truyền: backup.zip -> PC-KeToan [████████░░] 78% | 94 MB/s | [Hủy] |
+-------------------------------------------------------------------------+
```

### Luồng tương tác nhanh
- **System Tray:** Đóng cửa sổ thu gọn xuống khay hệ thống (có tùy chọn thoát hẳn). Menu chuột phải gồm: *Mở cửa sổ*, *Gửi nhanh Clipboard tới...*, *Chế độ nhận*, *Mở thư mục nhận file*, *Thoát*.
- **Phím tắt toàn cục [Đề xuất thiết kế]:** Tùy chọn phím tắt (mặc định `Ctrl+Shift+L`, có thể đổi/tắt trong Cài đặt) để mở nhanh cửa sổ ở chế độ dán sẵn clipboard hiện tại.
- **Hộp thoại nhận yêu cầu:** Hiện thông báo Windows + popup trong app gồm tên máy gửi, IP, trạng thái tin cậy, mã đối chiếu 6 chữ số (nếu máy mới), đoạn xem trước văn bản hoặc danh sách file + dung lượng, kèm nút `[Chấp nhận]`, `[Từ chối]` và tùy chọn `[✓] Luôn tin cậy máy này`.
- **Thư mục lưu mặc định:** `Downloads\LanDrop` (có thể đổi trong Cài đặt).

---

## 8. Phần để ngỏ cho giai đoạn lập kế hoạch & triển khai (Left to the Builder)

Các chi tiết sau để đội ngũ triển khai tối ưu trong giai đoạn viết kế hoạch chi tiết mà không thay đổi thiết kế tổng thể:
- Hệ thống thiết kế giao diện chi tiết (bảng màu sáng/tối, thư viện component UI, bộ biểu tượng).
- Phiên bản cụ thể các crate Rust (`tokio`, `axum`/`hyper`, `rustls`, `ed25519-dalek`, `socket2`, `rusqlite`...) và cấu trúc thư mục mã nguồn.
- Lược đồ lưu trữ cục bộ chi tiết cho lịch sử & cấu hình (SQLite vs tệp JSON nguyên tử) và giới hạn số bản ghi lịch sử.
- Thiết kế chi tiết khung truyền khối 4 MB trên 1 kết nối HTTP keep-alive/stream để đạt tốc độ cao nhất trên Gigabit LAN.
- Cấu hình đóng gói build (NSIS/MSI installer và gói `.zip` portable cho Windows) và bộ test tự động (unit test giao thức, test chống path traversal, test truyền file lớn qua loopback, test hủy & truyền tiếp).
