# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Mọi tổ chức cần sổ văn bản đến đều dùng được: cơ quan nhà nước, trường học, doanh nghiệp…

Thứ tự ưu tiên khi phải cân nhắc giữa các vai trò:

1. **Cán bộ xử lý (ưu tiên nhất):** vào phần mềm để xem văn bản được giao, biết hạn, đọc ý kiến chỉ đạo và tệp đính kèm, rồi báo tiến độ, kết quả. Chỉ thấy văn bản giao cho mình.
2. **Các vai trò còn lại** (chưa xếp thứ tự với nhau):
   - **Văn thư:** vào sổ, nhập từ Excel, giao việc hoặc trình lãnh đạo, theo dõi hạn, duyệt gia hạn, lập hồ sơ, in sổ.
   - **Lãnh đạo:** xem toàn bộ sổ, cho ý kiến, giao người xử lý và hạn, duyệt gia hạn. Vai trò này không bắt buộc.
   - **Quản trị viên:** làm được mọi việc của văn thư, thêm quản lý tài khoản, sao lưu và khôi phục, cập nhật phần mềm.

## Product Purpose

Tiếp nhận, vào sổ, phân công và theo dõi xử lý văn bản đến trong mạng nội bộ.

Thành công nghĩa là: cán bộ mở phần mềm là thấy ngay việc của mình và hạn của từng việc; không văn bản nào quá hạn mà không ai biết; sổ in ra dùng được như sổ giấy.

## Positioning

Bốn điểm riêng, mọi thay đổi sau này phải giữ:

- **Không cần Internet:** chạy trọn trong mạng nội bộ, dữ liệu nằm trên máy chủ của đơn vị, không gửi ra ngoài.
- **Không phải cài đặt:** chép tệp là chạy, dùng thành phần có sẵn trong Windows 10/11, không cần người chuyên CNTT.
- **Giống sổ giấy:** cột, mẫu in và quy trình theo sổ văn bản đến và Nghị định 30/2020/NĐ-CP, người quen sổ giấy không phải học lại.
- **Miễn phí:** ai muốn ủng hộ thì mời cà phê, hoàn toàn tự nguyện.

## Operating Context

- Một máy Windows trong đơn vị làm máy chủ, chạy ngầm với biểu tượng ở khay hệ thống. Các máy khác mở phần mềm trong cửa sổ riêng (Edge, Chrome, Cốc Cốc…) hoặc bằng trình duyệt.
- Quy trình: Tiếp nhận → Vào sổ → Phân công → Xử lý → Lưu hồ sơ.
- Có tài khoản Lãnh đạo đang hoạt động thì văn bản mới phải trình lãnh đạo; không có thì văn thư giao trực tiếp.
- Tài liệu dùng cùng: bản scan PDF, ảnh, tệp Excel mẫu; sổ đăng ký văn bản đến, sổ theo dõi giải quyết, phiếu giải quyết và mục lục văn bản in ra giấy.

## Capabilities and Constraints

- Giao diện là HTML/CSS/JS thuần, không có bước build, không dùng thư viện từ CDN. Phông chữ và biểu tượng nằm sẵn trong `www/assets/`.
- Kết nối ra ngoài duy nhất của phần mềm: máy chủ tải phiên bản mới từ GitHub Releases, tắt được.
- Cảnh báo hạn: xanh (còn hơn 72 giờ), vàng (còn không quá 72 giờ), đỏ (còn không quá 24 giờ hoặc quá hạn). Văn bản đã xử lý hoặc lưu hồ sơ thì không cảnh báo.
- Công cụ hỗ trợ: 16 công cụ xử lý PDF, ảnh, Excel, văn bản, mọi vai trò dùng được. Mỗi công cụ mở ở cửa sổ riêng, xử lý tệp ngay trên máy đang dùng, không gửi lên máy chủ hay Internet, không dùng máy ảnh.
- Văn bản có độ mật vẫn đính kèm tệp được, nhưng phần mềm luôn cảnh báo, cho biết tình trạng Internet của máy và hỏi lại trước khi lưu.
- Mỗi tài khoản tự chỉnh giao diện của mình: màu chủ đạo, sáng/tối, cỡ chữ, mật độ bảng… Quản trị viên đặt giao diện mặc định. Thay đổi giao diện phải chạy đúng với mọi lựa chọn này.
- Thuật ngữ giữ nguyên: văn bản đến, vào sổ, số đến, trích yếu, độ mật, độ khẩn, hạn xử lý, trình, ý kiến chỉ đạo, chủ trì, phối hợp, gia hạn, lưu hồ sơ.
- Ngày tháng hiển thị dạng dd/mm/yyyy.

## Brand Commitments

- Tên: **Quản lý văn bản đến** (tên tệp chương trình); trên giao diện dùng "Phần mềm Quản lý văn bản".
- Toàn bộ giao diện và thông báo bằng tiếng Việt.
- Tài sản có sẵn: `www/assets/logo.png`, `src/app-icon.svg`, `www/favicon.ico`.

## Evidence on Hand

- Tính năng và quyền từng vai trò: `www/gioi-thieu/index.html`, `www/huong-dan/index.html`, `HUONG-DAN.txt`.
- Chưa có trong kho mã: nhận xét của người dùng, số đơn vị đang dùng, bài báo, ảnh chụp thực tế. Không tự đặt ra.

## Product Principles

1. **Việc của tôi trước tiên:** cán bộ thấy việc được giao và hạn mà không phải tìm hay lọc.
2. **Quen tay hơn mới lạ:** giữ tên gọi, thứ tự cột và mẫu in của sổ giấy.
3. **Mất mạng ngoài vẫn đủ:** không tính năng nào được phụ thuộc Internet để làm việc hằng ngày.
4. **Người không rành máy tính tự dùng được:** không thêm bước cài đặt hay cấu hình mà cần đến người chuyên CNTT.
5. **Không mất dữ liệu trong im lặng:** thao tác khó hoàn tác thì hỏi lại; lỗi sao lưu, tệp bị mất thì báo rõ.

## Accessibility & Inclusion

Chưa quyết định tiêu chuẩn cần đạt. Hiện đã có: chỉnh cỡ chữ, chế độ tối, viền rõ khi dùng bàn phím, giảm chuyển động theo cài đặt của Windows.
