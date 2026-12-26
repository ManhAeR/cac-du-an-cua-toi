using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

static class Test
{
    static int loi = 0, tong = 0;

    static void Bang(object mongDoi, object thucTe, string ten)
    {
        tong++;
        if (Equals(mongDoi, thucTe)) return;
        loi++;
        Console.WriteLine("SAI: " + ten + " | mong doi " + mongDoi + ", nhan duoc " + thucTe);
    }

    static void PhaiLoi(Action viec, string ten)
    {
        tong++;
        try { viec(); }
        catch (FormatException) { return; }
        loi++;
        Console.WriteLine("SAI: " + ten + " | phai bao FormatException");
    }

    static DateTime G(string s) { return DateTime.ParseExact(s, "yyyy-MM-dd HH:mm:ss", null); }

    static byte[] GoiNtp(byte[] hoi, uint giay)
    {
        var b = new byte[48];
        b[0] = 0x24; // LI 0, version 4, mode 4 (server)
        b[1] = 1;
        Array.Copy(hoi, 40, b, 24, 8);
        b[40] = (byte)(giay >> 24); b[41] = (byte)(giay >> 16); b[42] = (byte)(giay >> 8); b[43] = (byte)giay;
        b[44] = 0x80; // nua giay
        return b;
    }

    static string Ky(string noiDung, RSACryptoServiceProvider khoa)
    {
        byte[] nd = Encoding.UTF8.GetBytes(noiDung);
        return "{\"noiDung\":\"" + Convert.ToBase64String(nd) + "\",\"chuKy\":\"" + Convert.ToBase64String(khoa.SignData(nd, "SHA256")) + "\"}";
    }

    static int Main(string[] args)
    {
        string[] ini = File.ReadAllLines(args[0]);
        LichLam lich = LichLam.Doc(ini);

        // Mốc nhắc trong ngày làm việc (28/12/2026 là thứ Hai)
        Bang(LoaiBao.Khong, lich.Xet(G("2026-12-28 15:59:59"), new TrangThai()), "truoc 16:00");
        Bang(LoaiBao.Truoc60, lich.Xet(G("2026-12-28 16:00:00"), new TrangThai()), "dung 16:00");
        Bang(LoaiBao.Truoc60, lich.Xet(G("2026-12-28 16:29:59"), new TrangThai()), "sat 16:30");
        Bang(LoaiBao.Truoc30, lich.Xet(G("2026-12-28 16:30:00"), new TrangThai()), "dung 16:30");
        Bang(LoaiBao.Truoc30, lich.Xet(G("2026-12-28 16:59:59"), new TrangThai()), "sat 17:00");
        Bang(LoaiBao.HetGio, lich.Xet(G("2026-12-28 17:00:00"), new TrangThai()), "dung 17:00");
        Bang(LoaiBao.HetGio, lich.Xet(G("2026-12-28 17:29:59"), new TrangThai()), "may thuc day tre 29 phut");
        Bang(LoaiBao.Khong, lich.Xet(G("2026-12-28 17:30:00"), new TrangThai()), "tre 30 phut thi thoi");

        // Cuối tuần, ngày lễ
        Bang(LoaiBao.HetGio, lich.Xet(G("2027-01-08 17:00:00"), new TrangThai()), "thu Sau");
        Bang(LoaiBao.Khong, lich.Xet(G("2027-01-09 17:00:00"), new TrangThai()), "thu Bay");
        Bang(LoaiBao.Khong, lich.Xet(G("2027-01-10 17:00:00"), new TrangThai()), "Chu nhat");
        Bang(LoaiBao.Khong, lich.Xet(G("2027-01-01 17:00:00"), new TrangThai()), "Tet Duong lich");
        Bang(LoaiBao.HetGio, lich.Xet(G("2027-02-03 17:00:00"), new TrangThai()), "ngay truoc Tet");
        Bang(LoaiBao.Khong, lich.Xet(G("2027-02-04 17:00:00"), new TrangThai()), "ngay dau Tet");
        Bang(LoaiBao.Khong, lich.Xet(G("2027-02-10 17:00:00"), new TrangThai()), "ngay cuoi Tet");
        Bang(LoaiBao.HetGio, lich.Xet(G("2027-02-11 17:00:00"), new TrangThai()), "di lam lai");
        Bang(LoaiBao.Khong, lich.Xet(G("2027-05-03 17:00:00"), new TrangThai()), "nghi bu 1/5");
        Bang(true, lich.CoNgayNghiNam(2027), "co lich nghi 2027");
        Bang(false, lich.CoNgayNghiNam(2028), "chua co lich nghi 2028");

        // Mỗi loại chỉ kích hoạt một lần mỗi ngày
        var tt = new TrangThai();
        var nhac = new BoNhac(lich, tt);
        Bang(LoaiBao.Truoc60, nhac.Kiem(G("2026-12-28 16:00:00")), "nhac lan dau");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 16:00:01")), "khong nhac lai");
        Bang(LoaiBao.Truoc30, nhac.Kiem(G("2026-12-28 16:30:00")), "nhac truoc 30 phut");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 16:30:01")), "khong nhac lai 30 phut");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-28 17:00:00")), "het gio lan dau");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 17:00:01")), "khong mo lai sau khi tat");
        Bang(LoaiBao.Truoc60, nhac.Kiem(G("2026-12-29 16:00:00")), "hom sau nhac lai");

        // Đã TẮT thì mở lại phần mềm không báo nữa; đang reo mà mất điện thì báo lại
        nhac = new BoNhac(lich, tt);
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-28 17:00:00")), "chua bam TAT, mo lai van bao");
        nhac.DaTat(LoaiBao.HetGio);
        tt = TrangThai.Doc(tt.Ghi());
        Bang(LoaiBao.Khong, new BoNhac(lich, tt).Kiem(G("2026-12-28 17:05:00")), "da TAT, mo lai khong bao");
        Bang(LoaiBao.HetGio, new BoNhac(lich, tt).Kiem(G("2026-12-29 17:05:00")), "hom sau van bao");
        nhac = new BoNhac(lich, tt);
        nhac.Kiem(G("2026-12-29 16:10:00")); nhac.DaTat(LoaiBao.Truoc60);
        Bang(LoaiBao.Khong, new BoNhac(lich, tt).Kiem(G("2026-12-29 16:20:00")), "da TAT nhac truoc");
        Bang(LoaiBao.Truoc30, new BoNhac(lich, tt).Kiem(G("2026-12-29 16:40:00")), "TAT nhac 60 khong lam mat nhac 30");
        Bang(LoaiBao.HetGio, new BoNhac(lich, tt).Kiem(G("2026-12-29 17:00:00")), "TAT nhac truoc khong lam mat bao het gio");

        // Nhắc lại sau 10 phút
        tt = new TrangThai();
        nhac = new BoNhac(lich, tt);
        nhac.Kiem(G("2026-12-28 17:25:00"));
        nhac.HoanLai(G("2026-12-28 17:25:20"));
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 17:35:19")), "chua du 10 phut");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-28 17:35:20")), "du 10 phut, ke ca sau 17:30");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 17:35:21")), "nhac lai mot lan");
        nhac.HoanLai(G("2026-12-28 17:36:00"));
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-29 09:00:00")), "may ngu qua dem thi bo nhac lai");
        nhac.Kiem(G("2026-12-29 17:00:00")); nhac.HoanLai(G("2026-12-29 17:01:00"));
        tt.KhongNhac = G("2026-12-29 00:00:00");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-29 17:11:00")), "chon khong nhac thi bo nhac lai");

        // Chỉ hôm nay, không nhắc hôm nay
        tt = new TrangThai { RiengHomNay = G("2026-12-28 15:00:00") };
        tt = TrangThai.Doc(tt.Ghi());
        nhac = new BoNhac(lich, tt);
        Bang(LoaiBao.Truoc60, nhac.Kiem(G("2026-12-28 14:00:00")), "ve som: nhac truoc theo gio rieng");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-28 15:00:00")), "ve som: het gio");
        nhac.DaTat(LoaiBao.HetGio);
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 17:00:00")), "ve som: 17:00 khong bao");
        tt.RiengHomNay = G("2026-12-28 18:30:00");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-28 18:30:00")), "doi gio sau khi TAT thi bao theo gio moi");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-29 17:00:00")), "hom sau ve gio cu");
        tt.RiengHomNay = G("2027-01-09 11:30:00");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2027-01-09 11:30:00")), "lam them thu Bay");
        tt = TrangThai.Doc(new TrangThai { KhongNhac = G("2026-12-28 00:00:00") }.Ghi());
        nhac = new BoNhac(lich, tt);
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 17:00:00")), "khong nhac hom nay");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-29 17:00:00")), "mai nhac lai binh thuong");
        Bang(DateTime.MinValue, TrangThai.Doc(new[] { "HomNay=linh tinh", "xyz" }).RiengHomNay, "trang thai hong thi bo qua");

        // Nhắc trước và chuông
        LichLam cu = LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2" });
        Bang(true, cu.CoNhac(60) && cu.CoNhac(30), "file cu khong co NhacTruoc thi nhac ca hai");
        Bang(true, LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2" }).Chuong, "file cu khong co Chuong");
        LichLam l30 = LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=30", "Chuong=0" });
        Bang(false, l30.Chuong, "tat chuong");
        Bang(LoaiBao.Khong, l30.Xet(G("2026-12-28 16:29:59"), new TrangThai()), "chi nhac 30: chua den");
        Bang(LoaiBao.Truoc30, l30.Xet(G("2026-12-28 16:30:00"), new TrangThai()), "chi nhac 30: den");
        LichLam l60 = LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=60" });
        Bang(LoaiBao.Truoc60, l60.Xet(G("2026-12-28 16:45:00"), new TrangThai()), "chi nhac 60: mo may luc 16:45");
        LichLam l0 = LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=0" });
        Bang(LoaiBao.Khong, l0.Xet(G("2026-12-28 16:45:00"), new TrangThai()), "bo nhac truoc");
        Bang(LoaiBao.HetGio, l0.Xet(G("2026-12-28 17:00:00"), new TrangThai()), "bo nhac truoc van bao het gio");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=45" }), "nhac truoc khac 60 va 30");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Chuong=co" }), "chuong sai");

        // Lưu từ cửa sổ đặt giờ: giữ chú thích và ngày nghỉ, thêm mục còn thiếu
        string[] sua = LichLam.DatMuc(new[] { "; dau", "ketthuc = 17:00  ; tan lam", "Nghi=01/01/2027 ; Tet" }, "KetThuc", "16:30");
        Bang("; dau|KetThuc=16:30 ; tan lam|Nghi=01/01/2027 ; Tet", string.Join("|", sua), "sua muc giu chu thich");
        Bang("A=1|Chuong=0", string.Join("|", LichLam.DatMuc(new[] { "A=1" }, "Chuong", "0")), "them muc thieu");
        Bang(true, LichLam.Doc(LichLam.DatMuc(ini, "NgayLam", "2,7")).LaNgayLam(G("2027-01-09 00:00:00")), "sua file that");

        // File cài đặt
        Bang(new TimeSpan(16, 30, 0), LichLam.Doc(new[] { "KetThuc=16:30", "NgayLam=2,8" }).KetThuc, "doi gio");
        Bang(LoaiBao.HetGio, LichLam.Doc(new[] { "KetThuc=16:30", "NgayLam=2,8" }).Xet(G("2027-01-10 16:30:00"), new TrangThai()), "8 la Chu nhat");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=25:00", "NgayLam=2" }), "gio sai");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=23:45", "NgayLam=2" }), "gio sat nua dem");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=9" }), "thu sai");
        PhaiLoi(() => LichLam.Doc(new[] { "NgayLam=2" }), "thieu KetThuc");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00" }), "thieu NgayLam");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Nghi=31/02/2027" }), "ngay khong ton tai");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Nghi=10/02/2027-04/02/2027" }), "khoang nguoc");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Ngi=01/01/2027" }), "go sai ten muc");

        // Gói tin NTP: 3976214400 giây từ 1900 là 2026-01-01 00:00:00 UTC
        byte[] hoi = GioMang.TaoGoiHoi();
        Bang(G("2026-01-01 00:00:00").AddMilliseconds(500), GioMang.DocGoiTra(hoi, GoiNtp(hoi, 3976214400)), "doc gio NTP");
        Bang(G("2036-02-07 06:28:16").AddMilliseconds(500), GioMang.DocGoiTra(hoi, GoiNtp(hoi, 0)), "NTP quay vong nam 2036");
        PhaiLoi(() => GioMang.DocGoiTra(hoi, GoiNtp(GioMang.TaoGoiHoi(), 3976214400)), "goi tra khong khop goi hoi");
        PhaiLoi(() => GioMang.DocGoiTra(hoi, new byte[10]), "goi tra qua ngan");
        PhaiLoi(() => { var b = GoiNtp(hoi, 3976214400); b[0] = 0xE4; GioMang.DocGoiTra(hoi, b); }, "may chu chua dong bo");
        PhaiLoi(() => { var b = GoiNtp(hoi, 3976214400); b[1] = 0; GioMang.DocGoiTra(hoi, b); }, "may chu tu choi");

        // Giờ dự phòng từ tiêu đề Date của HTTPS
        Bang(G("2026-12-28 10:00:05"), GioMang.DocNgayHttp("Mon, 28 Dec 2026 10:00:05 GMT"), "doc tieu de Date");
        PhaiLoi(() => GioMang.DocNgayHttp(null), "khong co tieu de Date");
        PhaiLoi(() => GioMang.DocNgayHttp("hom nay"), "tieu de Date sai");

        // Bản cập nhật: chỉ nhận đúng chữ ký, đúng phần mềm
        using (var khoa = new RSACryptoServiceProvider(2048) { PersistKeyInCsp = false })
        using (var khoaLa = new RSACryptoServiceProvider(2048) { PersistKeyInCsp = false })
        {
            string cong = khoa.ToXmlString(false), bam = new string('a', 64);
            string tot = "{\"phanMem\":\"nhac-het-gio\",\"phienBan\":\"1.2.0\",\"ghiChu\":\"Thử\",\"sha256\":\"" + bam + "\"}";
            BanMoi b = CapNhat.DocThongTin(Ky(tot, khoa), cong);
            Bang("1.2.0|Thử|" + bam, b.PhienBan + "|" + b.GhiChu + "|" + b.Sha256, "ban cap nhat hop le");
            PhaiLoi(() => CapNhat.DocThongTin(Ky(tot, khoaLa), cong), "ky bang khoa la");
            PhaiLoi(() => CapNhat.DocThongTin(Ky(tot, khoa).Replace("\"noiDung\":\"", "\"noiDung\":\"AAAA"), cong), "noi dung bi sua");
            PhaiLoi(() => CapNhat.DocThongTin(Ky(tot.Replace("nhac-het-gio", "quan-ly-van-ban-den"), khoa), cong), "ban cua phan mem khac");
            PhaiLoi(() => CapNhat.DocThongTin(Ky(tot.Replace("1.2.0", "../x"), khoa), cong), "so phien ban la");
            PhaiLoi(() => CapNhat.DocThongTin(Ky(tot.Replace(bam, "12"), khoa), cong), "ma bam sai do dai");
            PhaiLoi(() => CapNhat.DocThongTin(Ky("{}", khoa), cong), "thieu muc");
            PhaiLoi(() => CapNhat.DocThongTin("<html>", cong), "khong phai JSON");
        }
        Bang(CapNhat.PhienBan, File.ReadAllLines(args[1])[0].Split(' ')[0], "phien-ban.txt khop so trong file exe");
        // Bản cũ còn bị giữ (đang chạy) thì chọn tên khác thay vì báo lỗi
        string tam = Path.Combine(Path.GetTempPath(), "nhg-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tam);
        string exe = Path.Combine(tam, "a.exe");
        File.WriteAllText(exe + ".cu", "");
        Bang(exe + ".cu", CapNhat.ChonTenCu(exe), "xoa duoc ban cu thi dung lai ten do");
        File.WriteAllText(exe + ".cu", "");
        File.SetAttributes(exe + ".cu", FileAttributes.ReadOnly); // khi xoa cung bao UnauthorizedAccessException
        Bang(exe + ".cu1", CapNhat.ChonTenCu(exe), "khong xoa duoc ban cu thi dung ten khac");
        File.SetAttributes(exe + ".cu", FileAttributes.Normal);
        Directory.Delete(tam, true);
        Bang(true, CapNhat.MoiHon("1.10.0", "1.9.0"), "1.10 moi hon 1.9");
        Bang(false, CapNhat.MoiHon("1.1.0", "1.1.0"), "cung phien ban");

        // Nút TẮT khóa lâu dần: 5, 10 rồi 15 giây
        Bang(5, BaoDong.GiayKhoa(LoaiBao.Truoc60), "khoa khi nhac truoc 60 phut");
        Bang(10, BaoDong.GiayKhoa(LoaiBao.Truoc30), "khoa khi nhac truoc 30 phut");
        Bang(15, BaoDong.GiayKhoa(LoaiBao.HetGio), "khoa khi het gio");
        Bang(5, BaoDong.GiayConKhoa(5, 0), "5 giay: vua hien");
        Bang(0, BaoDong.GiayConKhoa(5, 5000), "5 giay: het");
        Bang(15, BaoDong.GiayConKhoa(15, 0), "vua hien");
        Bang(15, BaoDong.GiayConKhoa(15, 999), "chua het giay dau");
        Bang(14, BaoDong.GiayConKhoa(15, 1000), "sau 1 giay");
        Bang(1, BaoDong.GiayConKhoa(15, 14999), "sat 15 giay");
        Bang(0, BaoDong.GiayConKhoa(15, 15000), "dung 15 giay");
        Bang(0, BaoDong.GiayConKhoa(15, 3600000), "qua lau");

        Console.WriteLine(loi == 0 ? "DAT " + tong + "/" + tong : "HONG " + loi + "/" + tong);
        return loi;
    }
}
