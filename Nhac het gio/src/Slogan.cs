using System;

// Câu slogan dưới tiêu đề cửa sổ nhắc. "…" là chỗ điền số phút còn lại.
static class Slogan
{
    static readonly string[] Truoc =
    {
        "Còn … phút nữa để giả vờ bận rộn!",
        "Nhanh tay Ctrl+S kẻo mất hết công sức cả ngày!",
        "Bắt đầu đếm ngược giờ \"hạ cánh\"!",
        "Chuẩn bị tư thế... 3, 2, 1... CHUỒN!",
        "Còn … phút nữa thôi, cố lên chiến binh!",
        "Dọn đồ dần đi là vừa, sếp đang nhìn kìa!",
        "Sắp được giải thoát khỏi màn hình rồi!",
        "… phút cuối cùng để lưu file và tắt tab.",
        "Chỉ còn … phút để hoàn thiện nốt kiệt tác hôm nay.",
        "Hệ thống sắp chuyển sang chế độ nghỉ ngơi, vui lòng lưu dữ liệu.",
        "Phút cuối cùng của giờ hành chính: Kiểm tra lại file và chuẩn bị hành trang.",
        "… phút nữa thôi, năng suất hôm nay đã đạt đỉnh!",
        "Còn đúng … phút nữa là hết \"kiếp nạn\" hôm nay!",
        "… phút nữa là chính thức \"tốt nghiệp\" ca làm.",
        "Bật chế độ đếm ngược về nhà, không tiếp nhận thêm drama công việc.",
        "Lưu file gấp đi kẻo \"mất hết cả vốn lẫn lời\" bây giờ!",
        "Còn … phút nữa để ngồi thở và nhìn đồng hồ.",
        "Tay đặt sẵn lên nút Shut down, chân đặt sẵn hướng ra cửa!",
        "Nhanh tay thu dọn hiện trường trước khi đồng hồ điểm giờ G.",
        "Hít một hơi thật sâu, sắp được thoát khỏi \"địa ngục\" deadline rồi!"
    };

    static readonly string[] HetGio =
    {
        "Tan làm thôi! Ai ở lại nhớ tắt đèn.",
        "Hết giờ rồi, về nhà ăn cơm thôi bạn ơi!",
        "Đóng máy tính, mở chế độ tận hưởng cuộc sống!",
        "Tạm biệt deadline, mình về với giường êm đây!",
        "Chấm hết ngày làm việc. Đi về thôi kẻo tắc đường!",
        "Hôm nay thế là đủ rồi, mai tính tiếp!",
        "Tắt máy đi về, thế giới ngoài kia đang gọi tên bạn!",
        "Hết ca rồi! Có ai đi trà sữa/làm vài ly không?",
        "Nhiệm vụ hoàn thành! Đã đến giờ sạc lại năng lượng.",
        "Hết giờ làm việc. Xin cảm ơn sự cống hiến của bạn hôm nay!",
        "Công việc còn đó, nhưng sức khỏe và gia đình mới là ưu tiên lúc này.",
        "Đóng máy tính lại, thế giới ngoài kia đang chờ bạn.",
        "Chính thức check-out khỏi tư bản!",
        "Hết giờ rồi, bật mode tận hưởng cuộc sống thôi!",
        "Hôm nay làm thế thôi, mai slay tiếp!",
        "Tan làm thôi, ai về nhà nấy kẻo kẹt xe \"chấn động\"!",
        "Rút lui! Rút lui khẩn cấp!",
        "Tắt máy ngay lập tức, ở lại thêm giây nào lỗ giây đó!",
        "Hết giờ rồi, ai không về là làm từ thiện cho công ty đấy nhé!",
        "Tạm biệt đồng nghiệp, hẹn gặp lại vào sáng mai."
    };

    // Lấy câu kế tiếp và ghi nhớ vào tt: hết danh sách mới lặp lại. Lần đầu bắt đầu từ một câu ngẫu nhiên.
    // maiNghi: hôm sau không đi làm thì bỏ qua các câu hẹn "mai".
    public static string Lay(LoaiBao loai, int phut, bool maiNghi, TrangThai tt)
    {
        bool het = loai == LoaiBao.HetGio;
        string[] cacCau = het ? HetGio : Truoc;
        int i = ((het ? tt.SloganHetGio : tt.SloganTruoc) ?? new Random().Next(cacCau.Length)) % cacCau.Length;
        while (maiNghi && cacCau[i].Contains(" mai")) i = (i + 1) % cacCau.Length;
        int ke = (i + 1) % cacCau.Length;
        if (het) tt.SloganHetGio = ke; else tt.SloganTruoc = ke;
        return cacCau[i].Replace("…", phut.ToString());
    }
}
