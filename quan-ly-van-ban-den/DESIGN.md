---
name: Quản lý văn bản đến
description: Sổ văn bản đến đặt dưới mặt kính, dùng cả ngày trong mạng nội bộ
colors:
  xanh-dam: "#0270aa"
  cham-dam: "#4f46e5"
  xanh-troi: "#0ea5e9"
  cham: "#6366f1"
  troi-sang: "#38bdf8"
  cham-sang: "#818cf8"
  ngoc: "#34d399"
  chu-dao: "#15803d"
  ho-phach: "#fbb040"
  man-chin: "#5c0718"
  nen: "#f8fafc"
  mat-the: "#ffffff"
  muc: "#0f172a"
  muc-nhat: "#64748b"
  ranh-chip: "#eef2f7"
  nen-toi: "#07090f"
  mat-the-toi: "#0d1119"
  muc-toi: "#e6edf7"
  muc-nhat-toi: "#8c98ad"
  loi: "#b91c1c"
  han-xanh: "#16a34a"
  han-vang: "#eab308"
  han-do: "#dc2626"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, Be Vietnam Pro, Roboto, Segoe UI, Arial, sans-serif"
    fontSize: "1.75em"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Plus Jakarta Sans, Be Vietnam Pro, Roboto, Segoe UI, Arial, sans-serif"
    fontSize: "1.3em"
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Plus Jakarta Sans, Be Vietnam Pro, Roboto, Segoe UI, Arial, sans-serif"
    fontSize: "1.12em"
    fontWeight: 600
    lineHeight: 1.45
  body:
    fontFamily: "Plus Jakarta Sans, Be Vietnam Pro, Roboto, Segoe UI, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "JetBrains Mono, Cascadia Mono, Consolas, Courier New, monospace"
    fontSize: "0.76em"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "-0.04em"
rounded:
  radius: "6px"
  radius-lg: "10px"
  o-nhap: "10px"
  nut: "12px"
  hero: "16px"
  o-kinh: "24px"
  hop-thoai: "26px"
  vien: "999px"
spacing:
  sat: "4px"
  khit: "6px"
  vua: "8px"
  khung: "12px"
  the-doc: "18px"
  the-ngang: "20px"
components:
  nut-chinh:
    backgroundColor: "{colors.xanh-dam}"
    textColor: "{colors.mat-the}"
    rounded: "{rounded.nut}"
    padding: "7px 12px"
  nut-thuong:
    backgroundColor: "{colors.mat-the}"
    textColor: "{colors.muc}"
    rounded: "{rounded.nut}"
    padding: "7px 12px"
  nut-nguy-hiem:
    backgroundColor: "{colors.mat-the}"
    textColor: "{colors.loi}"
    rounded: "{rounded.nut}"
    padding: "7px 12px"
  nut-vao-so:
    backgroundColor: "{colors.ho-phach}"
    textColor: "{colors.man-chin}"
    rounded: "{rounded.nut}"
    padding: "7px 12px"
  o-nhap:
    backgroundColor: "{colors.mat-the}"
    textColor: "{colors.muc}"
    rounded: "{rounded.o-nhap}"
    padding: "7px 9px"
  muc-menu:
    textColor: "{colors.muc}"
    rounded: "{rounded.vien}"
    padding: "7px 14px"
  o-thong-ke:
    textColor: "{colors.muc}"
    rounded: "{rounded.o-kinh}"
    padding: "7px 12px 8px"
  nhan-trang-thai:
    rounded: "{rounded.vien}"
    padding: "2px 10px"
---

# Design System: Quản lý văn bản đến

## Overview

**Creative North Star: "Cuốn sổ dưới mặt kính"**

Giao diện là một cuốn sổ văn bản đến đặt dưới mặt kính, trên bàn làm việc của văn thư. Trang sổ (bảng văn bản, biểu mẫu) đứng yên, kẻ ô rõ ràng, đọc được cả ngày. Kính, góc bo lớn và ánh sáng chỉ nằm ở phần khung bao quanh: thanh tiêu đề, các ô thống kê, thanh lọc, viền bảng, nền phía sau.

Trên bàn, mọi thứ trong tầm tay: ô thống kê, thanh lọc, bảng và nút "Vào sổ văn bản" cùng nằm trên một màn hình. Hàng ô thống kê làm việc của bảng điều hành: con số lớn và màu cảnh báo cho biết ngay việc nào gấp.

Kiểu chuẩn là **Bento kính**, chế độ sáng, cỡ chữ Vừa, bo góc Vừa; mọi con số trong tài liệu này lấy theo đó. Hai kiểu còn lại (Cổ điển, Hiện đại) cùng các lựa chọn sáng/tối, màu chủ đạo, cỡ chữ, mật độ, bo góc là lựa chọn của từng tài khoản: thay đổi nào cũng phải chạy đúng với chúng.

Giao diện không được giống: cổng thông tin cũ (chật chội, nhiều khung viền, chữ nhỏ, đỏ vàng dày đặc), trang quảng cáo (chữ khổng lồ, khoảng trống lớn, hiệu ứng lấn át công việc), phần mềm đơn sắc (xám trắng, khó phân biệt các mục).

**Key Characteristics:**
- Trang sổ phẳng và rõ, khung kính bao quanh.
- Con số lớn, màu cảnh báo cố định, bấm vào là lọc.
- Mỗi trường thông tin có một biểu tượng màu riêng, lặp lại ở mọi nơi.
- Gọn: nhiều dòng văn bản trên một màn hình, không có khoảng trống trang trí.
- Mọi phông, biểu tượng nằm sẵn trong `www/assets/`, không lấy từ Internet.

## Colors

Nền trắng ngà ánh lạnh, một dải sáng trời – chàm cho hành động, và một bộ màu cảnh báo chỉ dùng để nói về hạn.

### Primary
- **Dải sáng trời – chàm** (`--grad`, #0270aa → #4f46e5, nghiêng 120°): nền nút chính và mục menu đang chọn. Đây là tín hiệu "bấm vào đây" hoặc "đang ở đây". Chữ trắng trên dải này luôn đạt từ 4,5:1, kể cả khi rê chuột.
- **Dải chữ** (`--grad-chu`): tên phần mềm, tiêu đề đầu trang và biểu tượng của nó. Chế độ sáng dùng đúng dải trên; chế độ tối dùng dải sáng hơn (#0ea5e9 → #6366f1) để nổi trên nền tối.
- **Trời sáng** (#38bdf8): viền và vòng sáng của ô nhập đang chọn, quầng sáng theo con trỏ, viền ô thống kê khi rê chuột.

### Secondary
- **Hổ phách** (#fbb040) với chữ **mận chín** (#5c0718): riêng cho nút "Vào sổ văn bản" và nút "Mời cà phê" ở chân trang.
- **Màu chủ đạo của tài khoản** (#15803d mặc định, `--pri`): khung ghi chú, liên kết, ngày đang chọn, lựa chọn đang bật trong bảng Giao diện. Người dùng đổi được nên không gắn ý nghĩa cố định cho nó.

### Tertiary
- **Vạch ba màu** (#38bdf8 → #818cf8 → #34d399): vạch 2px trên khung đầu trang, dưới tiêu đề mục, thanh tiến trình cuộn. Chỉ là nét mảnh, không bao giờ thành mảng.

### Neutral
- **Nền** (#f8fafc; tối #07090f) và **mặt thẻ** (#ffffff; tối #0d1119).
- **Mực** (#0f172a; tối #e6edf7): nội dung. **Mực nhạt** (#64748b; tối #8c98ad): nhãn trường, chú thích.
- **Đường kẻ** (`rgba(15,23,42,.09)`; tối `rgba(255,255,255,.08)`): mọi viền và kẻ ô.
- **Rãnh** (#eef2f7): nền thanh lựa chọn.

### Màu trạng thái
- **Hạn xử lý:** xanh (#16a34a) còn hơn 72 giờ, vàng (#eab308) còn không quá 72 giờ, đỏ (#dc2626) còn không quá 24 giờ hoặc quá hạn. Đầu dòng có vạch 4px cùng màu; dòng vàng, đỏ có thêm nền nhạt.
- **Trạng thái:** xám chờ xử lý, xanh dương đang xử lý, xanh lá đã xử lý, tím lưu hồ sơ. Nền nhạt, viền đậm hơn cùng tông.
- **Lỗi và xóa** (#b91c1c; tối #f87171).

### Named Rules
**Quy tắc Màu hạn là luật.** Xanh, vàng, đỏ ở cột hạn, dòng và ô thống kê luôn cùng một nghĩa. Không mượn các màu này để trang trí cạnh bảng.

**Quy tắc Một dải sáng.** Mỗi cụm nút chỉ có một nút mang dải sáng trời – chàm. Nút còn lại nền trắng.

**Quy tắc Màu không đi một mình.** Trạng thái và hạn luôn có chữ đi kèm màu.

## Typography

**Display / Body Font:** Plus Jakarta Sans (dự phòng Be Vietnam Pro, Roboto, Segoe UI)
**Label-Mono Font:** JetBrains Mono (dự phòng Cascadia Mono, Consolas)

Chữ nội dung tròn, thoáng, đủ dấu tiếng Việt. Phông đơn cách chỉ dành cho nhãn cột và nhãn ô thống kê, gợi cột mục in sẵn của sổ giấy.

### Hierarchy
- **Display** (800, 1.75em, cao dòng 1.1, giãn chữ -0.03em): con số trong ô thống kê.
- **Headline** (800, 1.3em, giãn chữ -0.015em): tiêu đề mục ở các trang nội dung. Tiêu đề đầu trang cùng kiểu ở 1.5em.
- **Title** (600, 1.12em): tiêu đề hộp thoại. Tiêu đề thẻ 700, 1.08em.
- **Body** (400, 15px, cao dòng 1.45): nội dung bảng, ô nhập, đoạn văn. Thanh lọc và nhãn trường nhỏ hơn một chút (0.93em).
- **Label** (500, 0.76em, chữ hoa, giãn chữ -0.04em): nhãn ô thống kê. Tên cột của bảng văn bản cùng kiểu nhưng to hơn, 14px.

### Named Rules
**Quy tắc Theo cỡ chữ người dùng.** Cỡ chữ gốc `--fs` là 14, 15, 17 hoặc 19px tùy tài khoản. Cỡ mới viết bằng `em` hoặc `calc(var(--fs) * …)`, không ghi cứng px.

## Layout

Màn hình chính xếp dọc: thanh tiêu đề, hàng ô thống kê, thanh lọc, bảng văn bản, chân trang cố định. Nội dung giãn hết bề ngang cửa sổ, lề 12px trên dưới và 20px hai bên.

- **Khung ngoài:** `www/khung/` giữ thanh tiêu đề và chân trang đứng yên; trang chạy trong khung giữa.
- **Ô thống kê:** 8 ô một hàng từ 1330px, 4 ô mỗi hàng khi hẹp hơn, 2 ô dưới 600px. Hàng nào cũng đủ ô.
- **Bảng:** mỗi cột vừa khít nội dung, cột Trích yếu lấy phần còn lại. Chữ dài thu gọn bằng "…" và xem đủ khi rê chuột.
- **Biểu mẫu và chi tiết văn bản:** lưới 3 cột, khe 10px dọc, 14px ngang, còn 1 cột dưới 700px. Hai màn hình này dùng cùng thứ tự trường.
- **Điểm ngắt chính:** 600, 700, 780, 880, 1100, 1330px. Từ 780px trở xuống thanh tiêu đề chỉ còn biểu tượng.
- **Mật độ:** đệm dọc của dòng bảng là 4, 8 hoặc 12px theo lựa chọn của tài khoản.
- **Màn hình 1366 × 768 trở xuống:** toàn bộ thu còn 90%.

## Elevation & Depth

Chiều sâu đến từ kính mờ và một bóng mềm rất nhạt, không từ nhiều tầng bóng. Nền phía sau có ba quầng sáng loang và lưới kẻ 44px rất mờ.

### Shadow Vocabulary
- **Bóng ô kính** (`0 1px 2px rgba(15,23,42,.04), 0 18px 40px -24px rgba(15,23,42,.25)`): ô thống kê, thanh lọc, bảng, thẻ.
- **Bóng nút thường** (`0 1px 2px rgba(16,24,40,.05), 0 1px 3px rgba(16,24,40,.06)`): nút nền trắng.
- **Bóng nút chính** (`0 10px 24px -10px rgba(14,165,233,.7)`): quầng màu dưới nút mang dải sáng.
- **Bóng danh sách thả** (`0 24px 48px -12px rgba(16,24,40,.28)`): menu, lịch, danh sách chọn, thông báo nhanh.
- **Bóng hộp thoại** (`0 30px 70px -20px rgba(0,0,0,.45)`).

### Named Rules
**Quy tắc Kính ở khung, không ở trang sổ.** Làm mờ phía sau (`blur(18px) saturate(1.3)`) chỉ dùng cho khung chứa. Khung có danh sách thả bên trong thì tắt làm mờ, nếu không danh sách sẽ lệch chỗ.

**Quy tắc Máy yếu vẫn đẹp.** Mọi hiệu ứng kính phải có nền đặc thay thế khi `data-hieu-ung="tat"`.

## Shapes

Càng ra ngoài càng tròn: ô nhập 10px, nút 12px, khung đầu trang 16px, ô kính 24px, hộp thoại nhỏ 26px, thanh tiêu đề và nhãn tròn hẳn (999px). Các số này là `--radius` (0, 6 hoặc 14px theo tài khoản) cộng một khoảng cố định, nên luôn viết dạng `calc(var(--radius) + …)`.

Viền luôn 1px. Hai ngoại lệ mang nghĩa: vạch màu trên đầu ô thống kê và vạch 4px đầu dòng theo màu hạn. Hộp thoại lớn (vào sổ, chi tiết văn bản) phủ kín khung giữa và không bo góc.

Biểu tượng là Material Symbols một màu, 20px, cách chữ 4px, tô màu riêng theo từng trường. Trên nền màu thì chuyển sang trắng.

## Components

### Buttons
Chắc tay, gọn, có biểu tượng đứng trước chữ.
- **Shape:** bo 12px, đệm 7px 12px, chữ 500.
- **Primary:** dải sáng trời – chàm, chữ trắng, quầng bóng xanh. Rê chuột: nhích lên 1px, sáng thêm 6%.
- **Thường:** nền trắng, viền 1px, bóng nhẹ. Rê chuột: nền xanh rất nhạt, viền ánh màu chủ đạo.
- **Nguy hiểm:** như nút thường nhưng chữ đỏ. Rê chuột: nền và viền ánh đỏ.
- **Vào sổ văn bản:** hổ phách, chữ mận chín đậm 600, nổi ở góc dưới bên phải, luôn hiện khi cuộn.
- **Focus / Disabled:** vòng sáng 3px màu chủ đạo 22%; khóa thì mờ 50%.

### Chips
Nhãn trạng thái, độ mật, độ khẩn, hạn xử lý: viên tròn hẳn, đệm 2px 10px, nền nhạt, viền đậm hơn cùng tông, chữ đậm nhất cùng tông.

### Cards / Containers
- **Corner Style:** bo 24px.
- **Background:** trắng 62% làm mờ phía sau, thêm quầng sáng 420px đi theo con trỏ.
- **Border:** 1px đường kẻ. **Shadow:** bóng ô kính.
- **Internal Padding:** 18px 20px cho thẻ, 8px 6px cho thanh lọc.

### Inputs / Fields
- **Style:** nền trắng, viền 1px, bo 10px, đệm 7px 9px. Trong biểu mẫu, mỗi trường nằm trong một khung riêng với nhãn có biểu tượng ở trên.
- **Focus:** viền trời sáng, vòng sáng `0 0 0 3px rgba(56,189,248,.22)`.
- **Error / Disabled:** viền và vòng đỏ; khóa thì nền xám, chữ mực nhạt. Trường bắt buộc có dấu * đỏ.

### Navigation
Thanh tiêu đề là một viên kính nổi, cách mép 12px và 16px. Menu là các viên trong một rãnh xám; mục đang chọn mang dải sáng, chữ trắng đậm. Menu "Khác" chia nhóm hai cột: tên nhóm bên trái, các mục bên phải.

### Ô thống kê
Con số lớn màu riêng, nhãn đơn cách chữ hoa bên dưới, vạch màu trên đầu. Bấm vào để lọc bảng. Rê chuột: nhích lên 2px và nghiêng nhẹ theo con trỏ; tắt khi máy đặt giảm chuyển động.

### Bảng văn bản
Kẻ ô đủ hai chiều như trang sổ, chữ căn giữa, riêng Trích yếu căn trái. Tên cột đơn cách chữ hoa, dính trên đầu khi cuộn. Rê chuột: cả dòng nền xanh rất nhạt.

### Chi tiết văn bản
Mỗi trường là một ô kính nhỏ: nhãn mực nhạt có biểu tượng, nội dung bên dưới, trống thì ghi "—".

### Hộp thoại
Đầu và chân cách thân bằng đường kẻ, nút dồn phải ở chân, nút chính ngoài cùng bên phải khi cần xác nhận. Hiện ra trong 0,18 giây; mọi chuyển động khác 0,15 giây.

## Do's and Don'ts

### Do:
- **Do** giữ thứ tự cột và tên trường của sổ giấy ở bảng, biểu mẫu, chi tiết và bản in.
- **Do** dùng biến có sẵn trong `www/assets/theme.css` (`--pri`, `--line`, `--muted`, `--radius`, `--fs`, `--pad`) thay cho giá trị ghi cứng.
- **Do** thử thay đổi ở cả ba kiểu, cả sáng và tối, và cỡ chữ Rất lớn.
- **Do** dùng lại đúng biểu tượng và màu của một trường ở mọi nơi trường đó xuất hiện.
- **Do** để bản in đen trắng, bỏ thanh tiêu đề, chân trang, bóng và nền.
- **Do** kèm chữ cho mọi màu trạng thái, và giữ `prefers-reduced-motion` cho mọi chuyển động.

### Don't:
- **Don't** tải phông, biểu tượng hay thư viện từ Internet.
- **Don't** làm giống cổng thông tin cũ: thêm khung viền chồng nhau, chữ nhỏ, mảng đỏ vàng.
- **Don't** làm giống trang quảng cáo: chữ khổng lồ, khoảng trống lớn, hiệu ứng trên trang sổ.
- **Don't** đưa giao diện về xám trắng đơn sắc hoặc bỏ màu của biểu tượng trường.
- **Don't** đặt chữ trắng lên xanh trời (#0ea5e9), hoặc chữ xanh trời lên nền sáng: chỉ đạt 2,8:1. Nền dưới chữ trắng dùng `--grad`, chữ tô màu dùng `--grad-chu`.
- **Don't** dùng vàng (#eab308) hoặc cam (#f97316) làm màu chữ nội dung trên nền trắng: chỉ đạt 1,9:1 và 2,8:1. Hai màu này chỉ dành cho con số lớn có nhãn đi kèm.
- **Don't** đặt làm mờ phía sau cho khung chứa danh sách thả, lịch hoặc menu.
