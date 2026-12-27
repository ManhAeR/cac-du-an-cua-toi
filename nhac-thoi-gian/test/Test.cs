using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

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

    // 28/12/2026 là thứ Hai, tan làm 17:00
    static Man Hien(LichLam lich, string gio, TrangThai tt = null, bool nhac = false, bool toanManHinh = false, bool ban = false)
    {
        return GiaiTri.Chon(G("2026-12-28 " + gio), lich, tt ?? new TrangThai(), nhac, toanManHinh, ban);
    }

    static void ThuGiaiTri(LichLam lich)
    {
        const Man ca = Man.LinhVat | Man.DongChu;
        Bang(Man.LinhVat, Hien(lich, "09:10:00"), "ngay lam: co linh vat");
        Bang(Man.Khong, Hien(lich, "17:00:00"), "het gio: linh vat nghi");
        Bang(Man.Khong, GiaiTri.Chon(G("2026-12-27 09:10:00"), lich, new TrangThai(), false, false, false), "chu nhat: khong hien gi");
        Bang(Man.Khong, Hien(lich, "09:10:00", new TrangThai { AnLinhVat = G("2026-12-28 00:00:00") }), "da an linh vat hom nay");
        Bang(Man.LinhVat, Hien(lich, "09:10:00", new TrangThai { AnLinhVat = G("2026-12-27 00:00:00") }), "an hom qua thi hom nay hien lai");

        foreach (string g in new[] { "12:00:00", "13:00:00", "14:00:00", "15:00:00", "15:00:14" }) Bang(ca, Hien(lich, g), "dong chu luc " + g);
        foreach (string g in new[] { "11:00:00", "11:59:59", "12:00:15", "15:00:15", "16:00:00", "16:30:00" }) Bang(Man.LinhVat, Hien(lich, g), "khong co dong chu luc " + g);
        // Không giây nào trong ngày vừa có dòng chữ vừa tới lần nhắc
        int trung = 0;
        for (DateTime g = G("2026-12-28 00:00:00"); g.Day == 28; g = g.AddSeconds(1))
            if ((GiaiTri.Chon(g, lich, new TrangThai(), false, false, false) & Man.DongChu) != 0 && lich.Xet(g, new TrangThai()) != LoaiBao.Khong) trung++;
        Bang(0, trung, "dong chu khong trung lan nhac nao");

        Bang(Man.Khong, Hien(lich, "15:00:00", nhac: true, ban: true), "dang nhac thi moi thu an");
        Bang(Man.Khong, Hien(lich, "15:00:00", toanManHinh: true, ban: true), "toan man hinh thi moi thu an");
        Bang(Man.PhaoHoa, Hien(lich, "17:00:20", ban: true), "tat xong thi ban phao hoa");
        Bang(Man.PhaoHoa, Hien(lich, "15:00:00", ban: true), "phao hoa thay cho dong chu va linh vat");

        Bang(TamTrang.BuonNgu, GiaiTri.Xet(G("2026-12-28 08:00:00"), TimeSpan.FromHours(9)), "sang: buon ngu");
        Bang(TamTrang.DoiBung, GiaiTri.Xet(G("2026-12-28 11:30:00"), TimeSpan.FromHours(5.5)), "trua: doi bung");
        Bang(TamTrang.BinhThuong, GiaiTri.Xet(G("2026-12-28 13:30:00"), TimeSpan.FromHours(3.5)), "dau gio chieu");
        Bang(TamTrang.HaoHung, GiaiTri.Xet(G("2026-12-28 15:00:00"), TimeSpan.FromHours(2)), "con 2 tieng");
        Bang(TamTrang.PhanKhich, GiaiTri.Xet(G("2026-12-28 16:30:00"), TimeSpan.FromMinutes(30)), "con 30 phut");
        Bang(TamTrang.PhanKhich, GiaiTri.Xet(G("2026-12-28 11:45:00"), TimeSpan.FromMinutes(15)), "lam nua ngay: sap ve quan trong hon doi bung");

        var man = new Rectangle(0, 0, 1920, 1040);
        var co = new Size(190, 200);
        Bang(new Point(500, 300), GiaiTri.Kep(new Point(500, 300), co, man), "vi tri hop le giu nguyen");
        Bang(new Point(1730, 840), GiaiTri.Kep(new Point(5000, 3000), co, man), "rut man hinh phu: keo ve trong man hinh");
        Bang(new Point(0, 0), GiaiTri.Kep(new Point(-900, -50), co, man), "khong lot ra mep trai va tren");

        // Cài đặt: file của bản cũ chưa có ba mục này thì coi như bật
        string[] cu = { "KetThuc=17:00", "NgayLam=2,3,4,5,6" };
        LichLam l = LichLam.Doc(cu);
        Bang(true, l.LinhVat && l.DongChu && l.PhaoHoa, "file cu: bat san ca ba");
        Bang(true, lich.LinhVat && lich.DongChu && lich.PhaoHoa, "file mac dinh: bat san ca ba");
        l = LichLam.Doc(new[] { cu[0], cu[1], "LinhVat=0", "DongChu=0", "PhaoHoa=0" });
        Bang(Man.Khong, Hien(l, "15:00:00", ban: true), "tat ca ba thi khong hien gi");
        l = LichLam.Doc(new[] { cu[0], cu[1], "LinhVat=0" });
        Bang(Man.DongChu, Hien(l, "15:00:00"), "tat rieng linh vat van con dong chu");
        PhaiLoi(delegate { LichLam.Doc(new[] { cu[0], cu[1], "PhaoHoa=co" }); }, "PhaoHoa sai gia tri");

        // Trạng thái: nhớ chỗ đặt linh vật (màn hình bên trái có tọa độ âm) và ngày đã ẩn
        TrangThai tt = TrangThai.Doc(new TrangThai { ViTri = new Point(-1200, 35), AnLinhVat = G("2026-12-28 00:00:00") }.Ghi());
        Bang(new Point(-1200, 35), tt.ViTri, "nho vi tri linh vat");
        Bang(G("2026-12-28 00:00:00"), tt.AnLinhVat, "nho ngay an linh vat");
        Bang(null, TrangThai.Doc(new TrangThai().Ghi()).ViTri, "chua keo thi khong co vi tri");
        Bang(null, TrangThai.Doc(new[] { "ViTri=abc,1", "ViTri=5" }).ViTri, "vi tri hong thi bo qua");
    }

    static string Cau(LoaiBao loai, TrangThai tt, bool maiNghi = false) { return Slogan.Lay(loai, 30, maiNghi, tt); }

    static void ThuSlogan()
    {
        foreach (LoaiBao loai in new[] { LoaiBao.Truoc60, LoaiBao.HetGio })
        {
            var tt = new TrangThai();
            var daHien = new HashSet<string>();
            string dau = Cau(loai, tt);
            daHien.Add(dau);
            for (int i = 1; i < 20; i++)
            {
                tt = TrangThai.Doc(tt.Ghi()); // tắt mở phần mềm giữa hai lần nhắc
                daHien.Add(Cau(loai, tt));
            }
            Bang(20, daHien.Count, loai + ": 20 lan nhac la 20 cau khac nhau, ke ca khi mo lai phan mem");
            Bang(dau, Cau(loai, tt), loai + ": het 20 cau thi quay lai cau dau");
        }

        // Nhắc trước 60 và 30 phút dùng chung một danh sách; hết giờ có danh sách riêng
        var chung = new TrangThai { SloganTruoc = 0, SloganHetGio = 0 };
        Bang("Còn 30 phút nữa để giả vờ bận rộn!", Cau(LoaiBao.Truoc60, chung), "cau dau danh sach nhac truoc");
        Bang("Nhanh tay Ctrl+S kẻo mất hết công sức cả ngày!", Cau(LoaiBao.Truoc30, chung), "nhac 30 phut lay cau ke tiep");
        Bang("Tan làm thôi! Ai ở lại nhớ tắt đèn.", Cau(LoaiBao.HetGio, chung), "het gio khong lam nhay danh sach nhac truoc");

        // Số phút là số thật, không còn chỗ trống nào
        int coPhut = 0, conCho = 0;
        for (int i = 0; i < 20; i++)
        {
            string c = Slogan.Lay(LoaiBao.Truoc30, 12, false, new TrangThai { SloganTruoc = i });
            if (c.Contains("12 phút")) coPhut++;
            if (c.Contains("…")) conCho++;
        }
        Bang(8, coPhut, "tam cau co so phut");
        Bang(0, conCho, "khong con cho trong");

        // Hôm sau nghỉ: bỏ qua đúng ba câu nói về ngày mai
        var nghi = new TrangThai { SloganHetGio = 0 };
        var lan = new HashSet<string>();
        for (int i = 0; i < 17; i++) lan.Add(Cau(LoaiBao.HetGio, nghi, true));
        Bang(17, lan.Count, "hom sau nghi: 17 cau khac nhau");
        foreach (string c in lan) Bang(false, c.Contains(" mai"), "hom sau nghi khong hen mai: " + c);
        Bang("Tan làm thôi! Ai ở lại nhớ tắt đèn.", Cau(LoaiBao.HetGio, nghi, true), "bo qua cau cuoi roi quay lai cau dau");

        Bang(null, TrangThai.Doc(new[] { "SloganTruoc=-3", "SloganHetGio=abc" }).SloganTruoc, "vi tri cau hong thi chon lai tu dau");
        Bang("Nhanh tay Ctrl+S kẻo mất hết công sức cả ngày!", Cau(LoaiBao.Truoc60, new TrangThai { SloganTruoc = 21 }), "vi tri vuot danh sach thi vong lai");
    }

    // Cửa sổ đặt giờ mở lúc vừa chạy phần mềm, chưa có giờ mạng nên chưa biết hôm nay là ngày nào
    static void ThuCuaSoDatGio(LichLam lich)
    {
        DateTime nay = G("2026-12-28 09:00:00");
        using (var c = new CuaSoDatGio(lich, new TrangThai { RiengHomNay = G("2026-12-28 19:30:00") }, null, false))
        {
            c.DatBayGio(nay);
            Bang("True 19:30:00", c.ChiHomNay + " " + c.TanLam, "co gio mang thi hien lai Chi hom nay va gio rieng");
            foreach (Control x in c.Controls) if (x.Text == "Mọi ngày làm việc") ((RadioButton)x).Checked = true;
            c.DatBayGio(nay.AddSeconds(1));
            Bang("False 17:00:00", c.ChiHomNay + " " + c.TanLam, "nguoi dung da doi thi nhip sau khong dat lai");
        }
        using (var c = new CuaSoDatGio(lich, new TrangThai { KhongNhac = nay.Date }, null, false))
        {
            c.DatBayGio(nay);
            Bang(true, c.KhongNhac, "co gio mang thi hien lai Khong nhac hom nay");
        }
        using (var c = new CuaSoDatGio(lich, new TrangThai { RiengHomNay = G("2026-12-28 19:30:00") }, null, false))
        {
            c.Controls.OfType<OGio>().First().Text = "18:00";
            c.DatBayGio(nay);
            Bang("False 18:00:00", c.ChiHomNay + " " + c.TanLam, "dang go gio moi thi gio mang ve khong ghi de");
        }
        using (var c = new CuaSoDatGio(lich, new TrangThai { RiengHomNay = G("2026-12-27 19:30:00"), KhongNhac = G("2026-12-27 00:00:00") }, null, false))
        {
            c.DatBayGio(nay);
            Bang("False False 17:00:00", c.ChiHomNay + " " + c.KhongNhac + " " + c.TanLam, "lua chon cua hom qua khong con hieu luc");
        }
        using (var c = new CuaSoDatGio(lich, new TrangThai { RiengHomNay = G("2026-12-28 19:30:00") }, nay, false))
            Bang("True 19:30:00", c.ChiHomNay + " " + c.TanLam, "mo khi da co gio mang");

        // Bốn nút nhắc trước: hiện đúng cài đặt và lưu đúng những nút đang bật
        foreach (string moc in new[] { "60,30,15,5", "60,5", "15", "0" })
        {
            string[] d = { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=" + moc };
            using (var c = new CuaSoDatGio(LichLam.Doc(d), new TrangThai(), nay, false))
                Bang("NhacTruoc=" + moc, c.GhiVao(d).Single(s => s.StartsWith("NhacTruoc")), "luu lai cac moc nhac " + moc);
        }
    }

    static void ThuGiaoDien()
    {
        Bang(false, TrangThai.Doc(new[] { "HomNay=26/12/2026 17:00" }).DaDatTuChay, "file cu chua co dau da dat tu chay");
        Bang(true, TrangThai.Doc(new TrangThai { DaDatTuChay = true }.Ghi()).DaDatTuChay, "nho la da dat tu chay");
        Bang(false, TrangThai.Doc(new TrangThai().Ghi()).DaDatTuChay, "chua dat thi ghi ra doc lai van la chua");
        foreach (string s in new[] { "17:30", "17h30", "1730", " 17:30 " }) Bang("17:30:00", "" + OGio.Doc(s), "go gio kieu " + s);
        Bang("07:30:00", "" + OGio.Doc("730"), "go 730");
        Bang("17:00:00", "" + OGio.Doc("17"), "chi go so gio");
        Bang("00:00:00 23:59:00", OGio.Doc("0:00") + " " + OGio.Doc("23:59"), "hai dau khoang cho phep");
        foreach (string s in new[] { "", "abc", "17:3", "17:60", "24:00", "17:300" }) Bang("", "" + OGio.Doc(s), "gio khong hop le: " + s);
        // Gõ đủ bốn số thì tự thêm dấu hai chấm; xóa dấu hai chấm để sửa thì không chen lại
        using (var o = new OGio())
        {
            foreach (string s in new[] { "2", "22", "224" }) { o.Text = s; Bang(s, o.Text, "dang go do thi giu nguyen: " + s); }
            o.Text = "2245";
            Bang("22:45 5", o.Text + " " + o.SelectionStart, "go 2245 thanh 22:45, con tro o cuoi");
            o.Text = "2245";
            Bang("2245", o.Text, "xoa dau hai cham thi de yen");
            o.Text = "0030";
            Bang("00:30", o.Text, "go 0030 thanh 00:30");
            o.Text = "2560";
            Bang("2560", o.Text, "gio khong hop le thi giu nguyen");
        }
        Bang("17:15:00 16:45:00", OGio.Buoc(new TimeSpan(17, 0, 0), 1) + " " + OGio.Buoc(new TimeSpan(17, 0, 0), -1), "nut + va - tu gio chan");
        Bang("17:15:00 17:00:00", OGio.Buoc(new TimeSpan(17, 7, 0), 1) + " " + OGio.Buoc(new TimeSpan(17, 7, 0), -1), "nut + va - tu gio le");
        Bang("00:00:00 23:45:00", OGio.Buoc(new TimeSpan(23, 50, 0), 1) + " " + OGio.Buoc(TimeSpan.Zero, -1), "nut + va - di qua nua dem");

        // Câu nào cũng phải nằm gọn trong bong bóng của linh vật
        int dem = 0;
        foreach (LoaiBao loai in new[] { LoaiBao.Truoc60, LoaiBao.HetGio })
        {
            var tt = new TrangThai();
            for (int i = 0; i < 20; i++, dem++)
            {
                string cau = Slogan.Lay(loai, 60, false, tt);
                using (var c = new LinhVatNoi(cau, TamTrang.PhanKhich))
                using (var p = c.HinhChu())
                    Bang(true, LinhVatNoi.VungChu.Contains(p.GetBounds()), "vua bong bong: " + cau);
            }
        }
        Bang(40, dem, "du 40 cau");
    }

    static string Dong(IEnumerable<NgayNghi> ds) { return string.Join("|", ds.Select(n => n.Tu.ToString("dd/MM/yyyy") + "-" + n.Den.ToString("dd/MM/yyyy") + " " + n.Ten)); }

    static void ThuNgayNghi(string[] ini)
    {
        LichLam lich = LichLam.Doc(ini);
        List<NgayNghi> ds = NgayNghi.DocFile(ini);
        Bang(7, ds.Count, "bay ky nghi nam 2027");
        Bang(true, ds.All(n => n.Tu.Year == 2027), "khong con nam 2026");
        // Số ngày nghỉ liền theo Thông báo 11483/TB-BNV và thông báo của các tỉnh
        Bang("3,7,3,4,1,4,1", string.Join(",", ds.Select(n => lich.SoNgayNghiLien(n))), "so ngay nghi lien");

        string[] f = { "KetThuc=16:30 ; gio", "Nghi=24/11/2026 ; cu", "; ghi chu", "Nghi=20/06/2027 ; Ky niem co quan", "NgayLam=2,3" };
        Bang("01/01/2027-01/01/2027 A|20/06/2027-22/06/2027 B; C", Dong(NgayNghi.DocFile(NgayNghi.GhiFile(f, new List<NgayNghi> {
            NgayNghi.Doc("20/06/2027-22/06/2027", "B; C"), NgayNghi.Doc("01/01/2027", "A") }))), "ghi roi doc lai, xep theo ngay");
        Bang("KetThuc=16:30 ; gio|; ghi chu|NgayLam=2,3", string.Join("|", NgayNghi.GhiFile(f, new List<NgayNghi>())), "ghi ngay nghi giu nguyen cac muc khac");
        Bang(1, NgayNghi.DocFile(NgayNghi.GhiFile(new[] { "KetThuc=17:00" }, ds.Take(1).ToList())).Count, "file chua co dong nao thi them");

        // Máy đang dùng bản cũ: bỏ năm 2026, thay ngày lễ cũ bằng lịch mới, giữ ngày người dùng tự thêm
        string[] cu = { "KetThuc=16:30", "NgayLam=2,3,4,5,6", "Nghi=24/11/2026 ; Van hoa", "Nghi=30/04/2027 ; x", "Nghi=03/05/2027 ; bu", "Nghi=20/06/2027 ; Ky niem co quan" };
        DateTime nay = G("2026-12-26 00:00:00");
        string[] moi = NgayNghi.Gop(cu, ini, nay);
        Bang(Dong(ds.Concat(new[] { NgayNghi.Doc("20/06/2027", "Ky niem co quan") }).OrderBy(n => n.Tu)), Dong(NgayNghi.DocFile(moi)), "gop lich moi");
        Bang("16:30:00", LichLam.Doc(moi).KetThuc.ToString(), "gop khong doi gio tan lam");
        Bang(string.Join("|", moi), string.Join("|", NgayNghi.Gop(moi, ini, nay)), "gop hai lan nhu mot");
        string[] sapToi = { cu[0], cu[1], "Nghi=24/11/2026 ; Van hoa", "Nghi=31/12/2026 ; Nghi rieng" };
        Bang("31/12/2026-31/12/2026 Nghi rieng|" + Dong(ds), Dong(NgayNghi.DocFile(NgayNghi.Gop(sapToi, ini, nay))), "ngay nghi rieng con sap toi trong nam 2026 thi giu");
        try { NgayNghi.DocFile(new[] { "Nghi=31/02/2027 ; sai" }); Bang(true, false, "ngay sai phai bao loi"); }
        catch (FormatException e) { Bang(true, e.Message.Contains("Nghi=31/02/2027"), "bao loi neu ro dong nao sai"); }
        Bang("1.0.5", TrangThai.Doc(new TrangThai { BanDaChay = "1.0.5" }.Ghi()).BanDaChay, "nho ban da chay");
        Bang("", TrangThai.Doc(new string[0]).BanDaChay, "file cu chua ghi ban nao");
        Bang(2027, TrangThai.Doc(new TrangThai { LichNghi = 2027 }.Ghi()).LichNghi, "nho da gop lich nam nao");

        using (var c = new CuaSoNgayNghi(ds, lich))
        {
            c.Them("Hop", G("2027-03-01 00:00:00"), G("2027-03-02 00:00:00"));
            Bang(8, c.DanhSach.Count, "them mot ngay nghi");
            c.Xoa(c.DanhSach.FindIndex(n => n.Ten == "Hop"));
            Bang(Dong(ds), Dong(c.DanhSach), "xoa dung ngay vua them");

            Bang("True 7", c.ChotDangNhap() + " " + c.DanhSach.Count, "o ten trong thi luu nhu cu");
            c.Controls.OfType<TextBox>().First().Text = "Quen bam Them";
            Bang("True 8", c.ChotDangNhap() + " " + c.DanhSach.Count, "bam Luu khi chua bam Them van giu ngay vua nhap");
            Bang("True 8", c.ChotDangNhap() + " " + c.DanhSach.Count, "khong them hai lan");
        }

        // Nhập nhiều ngày liên tiếp: "Đến hết ngày" đi theo "Từ ngày", trừ khi đã tự chọn ngày cuối
        using (var c = new CuaSoNgayNghi(ds, lich))
        {
            DateTimePicker[] o = c.Controls.OfType<DateTimePicker>().ToArray();
            DateTime homNay = o[0].Value.Date;
            o[0].Value = G("2028-06-18 00:00:00");
            Bang("True 8", c.ChotDangNhap() + " " + c.DanhSach.Count, "chon ngay, de trong ten, bam Luu van giu");
            Bang("True 8", c.ChotDangNhap() + " " + c.DanhSach.Count, "ngay da them roi thi khong them nua");
            o[0].Value = G("2028-03-05 00:00:00");
            Bang(G("2028-03-05 00:00:00"), o[1].Value.Date, "chon ngay dau som hon lan truoc: ngay cuoi di theo");
            o[1].Value = G("2028-03-07 00:00:00");
            o[0].Value = G("2028-03-04 00:00:00");
            Bang(G("2028-03-07 00:00:00"), o[1].Value.Date, "da tu chon ngay cuoi thi giu");
            o[0].Value = G("2028-03-09 00:00:00");
            Bang(G("2028-03-09 00:00:00"), o[1].Value.Date, "ngay cuoi khong dung truoc ngay dau");
            Bang("True 9", c.ChotDangNhap() + " " + c.DanhSach.Count, "them lan hai");
        }
        using (var c = new CuaSoNgayNghi(ds, lich))
        {
            DateTimePicker o = c.Controls.OfType<DateTimePicker>().First();
            DateTime cu2 = o.Value;
            o.Value = cu2.AddDays(3);
            o.Value = cu2;
            Bang("True 7", c.ChotDangNhap() + " " + c.DanhSach.Count, "doi ngay roi doi lai nhu cu thi khong them");
        }
    }

    static void ThuTenGoi(string[] ini, LichLam lich)
    {
        string duoi = " - Phiên bản " + CapNhat.PhienBan;
        using (var c = new CuaSoDatGio(lich, new TrangThai(), null, false)) Bang("Nhắc thời gian" + duoi, c.Text, "tieu de cua so chinh");
        using (var c = new CuaSoNgayNghi(NgayNghi.DocFile(ini), lich)) Bang("Ngày nghỉ lễ trong năm" + duoi, c.Text, "tieu de cua so ngay nghi");
        using (var c = new CuaSoGioiThieu("", new[] { "1.0.9 - moi", "- a", "- b", "", "1.0.8 - cu", "- c" }))
        {
            Bang("Giới thiệu & Hướng dẫn" + duoi, c.Text, "tieu de cua so gioi thieu");
            Bang("1.0.9 - moi|- a|- b", string.Join("|", c.Controls.OfType<TextBox>().Single().Lines), "lich su chi hien ban gan nhat");
        }

        // Máy đã cài còn tên cũ trong gio-lam.ini
        string[] cu = { "Nghi=27/07/2027 ; Ngày Tổ quốc tri ân", "Nghi=02/09/2027-03/09/2027 ; Quốc khánh", "Nghi=20/10/2027 ; Quốc khánh cơ quan" };
        const string moi = "Ngày Thương binh liệt sĩ|Ngày Quốc khánh nước CHXHCN Việt Nam";
        Bang(moi + "|Quốc khánh cơ quan", string.Join("|", NgayNghi.DocFile(cu).Select(n => n.Ten)), "doi ten ngay le cu, giu ten tu dat");
        Bang(moi, string.Join("|", NgayNghi.DocFile(ini).Where(n => n.Tu.Month == 7 || n.Tu.Month == 9).Select(n => n.Ten)), "ten ngay le dung san");
    }

    // Màn hình thấp hoặc hẹp thì cả cửa sổ thu nhỏ theo, không mất nút, không cắt chữ
    static void ThuVuaManHinh(string[] ini, LichLam lich)
    {
        float tile = Hinh.TiLe;
        var cacCuaSo = new Dictionary<string, Func<CuaSoVua>>
        {
            { "dat gio", () => new CuaSoDatGio(lich, new TrangThai(), G("2026-12-28 09:00:00"), true) },
            { "ngay nghi", () => new CuaSoNgayNghi(NgayNghi.DocFile(ini), lich) },
            { "gioi thieu", () => new CuaSoGioiThieu("time.google.com, lúc 09:00:00 28/12/2026", new[] { "1.0.5" }) },
            { "nhac", () => new CuaSoBao("CÒN 30 PHÚT LÀ HẾT GIỜ LÀM VIỆC", "thử", true) }
        };
        // Vùng làm việc tính ở tỉ lệ 100%: 1920x1080; 1366x768 phóng 125%; 1920x1080 phóng 200%; 800x600; màn hình dọc hẹp; nhỏ hơn mọi cửa sổ
        foreach (Size co in new[] { new Size(1920, 1032), new Size(1093, 566), new Size(960, 492), new Size(800, 552), new Size(540, 900), new Size(500, 380) })
            foreach (KeyValuePair<string, Func<CuaSoVua>> k in cacCuaSo)
                using (CuaSoVua c = k.Value())
                {
                    string ten = k.Key + " o " + co.Width + "x" + co.Height + ": ";
                    Size goc = c.Size;
                    var vung = new Size((int)(co.Width * tile), (int)(co.Height * tile));
                    bool vua = goc.Width <= vung.Width && goc.Height <= vung.Height;
                    c.ThuVua(vung);
                    Bang(true, c.Width <= vung.Width && c.Height <= vung.Height, ten + "nam gon, " + c.Size);
                    if (vua) Bang(goc + " 1", c.Size + " " + c.Thu, ten + "du cho thi giu nguyen co");
                    else Bang(true, c.Height >= vung.Height - 4 || c.Width >= vung.Width - 4, ten + "khong nho qua muc can, " + c.Size);
                    foreach (Control x in c.Controls)
                    {
                        Bang(true, c.ClientRectangle.Contains(x.Bounds), ten + "khong bi cat: " + x.GetType().Name + " " + x.Text);
                        if (!(x is Label) || x.Text == "") continue;
                        Size chu = TextRenderer.MeasureText(x.Text, x.Font, new Size(x.Width, 0), TextFormatFlags.WordBreak);
                        Bang(true, chu.Height <= x.Height + 2, ten + "du cho cho chu: " + x.Text + " " + chu + " " + x.Size);
                    }
                    foreach (ListView b in c.Controls.OfType<ListView>())
                        Bang(true, b.Columns.Cast<ColumnHeader>().Sum(h => h.Width) <= b.Width, ten + "cot nam trong bang");
                }
    }

    // Ghi dở thì file cũ phải còn nguyên
    static void ThuGhiTep()
    {
        string f = Path.Combine(Path.GetTempPath(), "nhac-het-gio-" + Guid.NewGuid() + ".ini"), tam = f + ".tam";
        try
        {
            LichLam.GhiTep(f, new[] { "KetThuc=16:30" });
            LichLam.GhiTep(f, new[] { "KetThuc=17:15 ; giờ" });
            Bang("KetThuc=17:15 ; giờ False", File.ReadAllLines(f)[0] + " " + File.Exists(tam), "ghi moi, ghi de, khong de lai file tam");
            Directory.CreateDirectory(tam); // không ghi được file tạm
            try { LichLam.GhiTep(f, new[] { "" }); Bang(true, false, "phai bao loi khi khong ghi duoc"); }
            catch (UnauthorizedAccessException) { }
            Bang("KetThuc=17:15 ; giờ", File.ReadAllLines(f)[0], "ghi loi thi file cu con nguyen");
        }
        finally { File.Delete(f); if (Directory.Exists(tam)) Directory.Delete(tam); }
    }

    class VeHong : CuaSoDong
    {
        public VeHong() : base(new Rectangle(0, 0, 10, 10)) { }
        protected override void Ve(float giay) { throw new OutOfMemoryException(); }
    }

    static void Goi(object c, string ham, MouseButtons nut)
    {
        c.GetType().GetMethod(ham, System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
            .Invoke(c, new object[] { new MouseEventArgs(nut, 1, 5, 5, 0) });
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);

    static void ThuCuaSoNoi()
    {
        using (var c = new VeHong())
        {
            c.Show();
            Application.DoEvents();
            Bang(false, c.Visible, "ve loi thi tu an, khong nem loi ra ngoai");
        }

        Point? luu = null;
        using (var c = new CuaSoLinhVat(null, p => luu = p, delegate { }))
        {
            Goi(c, "OnMouseDown", MouseButtons.Left);
            Point keoToi = c.Location - new Size(60, 60);
            c.Location = keoToi;
            Goi(c, "OnMouseMove", MouseButtons.None); // đã thả chuột ở nơi khác, ví dụ màn hình khóa
            Bang(keoToi, luu, "mat quyen giu chuot thi dung keo va luu cho moi");
            Bang(keoToi, c.Location, "khong chay theo chuot nua");
        }

        using (var c = new CuaSoBao("THU", "thu", false))
        {
            c.Show();
            SendMessage(c.Handle, 0xA3, (IntPtr)2, IntPtr.Zero); // WM_NCLBUTTONDBLCLK trên HTCAPTION
            Bang(FormWindowState.Normal, c.WindowState, "bam dup khong phong to cua so nhac");
        }

        // Màn hình đổi khi cửa sổ đang mở: còn nằm gọn thì đứng yên, lọt ra ngoài thì kéo vào vùng làm việc
        using (var c = new CuaSoBao("THU", "thu", false))
        {
            c.Show();
            Rectangle vung = Screen.FromControl(c).WorkingArea;
            Point cho = vung.Location + new Size(7, 9);
            c.Location = cho;
            SendMessage(c.Handle, 0x7E, IntPtr.Zero, IntPtr.Zero); // WM_DISPLAYCHANGE
            Application.DoEvents();
            Bang(cho, c.Location, "doi man hinh ma cua so van nam gon thi dung yen");
            c.Location = new Point(vung.Right - 100, vung.Bottom - 100);
            SendMessage(c.Handle, 0x1A, (IntPtr)0x2F, IntPtr.Zero); // WM_SETTINGCHANGE, SPI_SETWORKAREA
            Application.DoEvents();
            Bang(true, vung.Contains(c.Bounds), "vung lam viec doi thi keo cua so vao trong, " + c.Bounds);
        }
    }

    // Ca đêm: ngày làm, ngày nghỉ và các lựa chọn "hôm nay" tính theo ngày bắt đầu ca. 28/12/2026 là thứ Hai.
    static void ThuCaDem(string[] ini, LichLam ngay)
    {
        var tt = new TrangThai();
        LichLam dem = LichLam.Doc(LichLam.DatMuc(ini, "KetThuc", "00:30"));
        Bang(LoaiBao.Khong, dem.Xet(G("2026-12-28 23:29:59"), tt), "tan 00:30: truoc 23:30");
        Bang(LoaiBao.Truoc60, dem.Xet(G("2026-12-28 23:30:00"), tt), "tan 00:30: nhac 60 phut tu toi hom truoc");
        Bang(LoaiBao.Truoc30, dem.Xet(G("2026-12-29 00:00:00"), tt), "tan 00:30: nhac 30 phut dung nua dem");
        Bang(LoaiBao.Truoc15, dem.Xet(G("2026-12-29 00:15:00"), tt), "tan 00:30: nhac 15 phut");
        Bang(LoaiBao.Truoc5, dem.Xet(G("2026-12-29 00:25:00"), tt), "tan 00:30: nhac 5 phut");
        Bang(LoaiBao.HetGio, dem.Xet(G("2026-12-29 00:30:00"), tt), "tan 00:30: het gio");
        Bang(LoaiBao.HetGio, dem.Xet(G("2026-12-29 00:59:59"), tt), "tan 00:30: may thuc day tre 29 phut");
        Bang(LoaiBao.Khong, dem.Xet(G("2026-12-29 01:00:00"), tt), "tan 00:30: tre 30 phut thi thoi");
        Bang(LoaiBao.Khong, dem.Xet(G("2026-12-28 00:30:00"), tt), "ca toi Chu nhat khong nhac");
        Bang(LoaiBao.HetGio, dem.Xet(G("2027-01-09 00:30:00"), tt), "ca toi thu Sau nhac rang sang thu Bay");
        Bang(LoaiBao.HetGio, dem.Xet(G("2027-01-01 00:30:00"), tt), "ca bat dau truoc ngay le van nhac");
        Bang(LoaiBao.Khong, dem.Xet(G("2027-01-02 00:30:00"), tt), "ca bat dau ngay le khong nhac");

        LichLam khuya = LichLam.Doc(LichLam.DatMuc(ini, "KetThuc", "23:45"));
        Bang(LoaiBao.Truoc60, khuya.Xet(G("2026-12-28 22:45:00"), tt), "tan 23:45: nhac truoc");
        Bang(LoaiBao.HetGio, khuya.Xet(G("2026-12-29 00:10:00"), tt), "tan 23:45: thuc day sau nua dem van bao");
        Bang(LoaiBao.Khong, khuya.Xet(G("2026-12-28 00:10:00"), tt), "tan 23:45: ca Chu nhat khong bao");
        Bang(LoaiBao.HetGio, LichLam.Doc(LichLam.DatMuc(ini, "KetThuc", "08:59")).Xet(G("2027-01-09 08:59:00"), tt), "tan 08:59 la ca dem tu hom truoc");
        Bang(LoaiBao.Khong, LichLam.Doc(LichLam.DatMuc(ini, "KetThuc", "09:00")).Xet(G("2027-01-09 09:00:00"), tt), "tan 09:00 la ca trong ngay");

        // Giờ hành chính không đổi: ngày của ca luôn là ngày trên lịch
        int lech = 0;
        for (DateTime g = G("2026-12-28 00:00:00"); g.Day == 28; g = g.AddMinutes(1)) if (ngay.NgayCa(g, tt) != g.Date) lech++;
        Bang(0, lech, "gio hanh chinh: ngay cua ca la ngay tren lich");

        // Mỗi lần báo một lần; TẮT rồi mở lại, nhắc lại sau 10 phút đều qua được nửa đêm
        var nhac = new BoNhac(dem, tt);
        Bang(LoaiBao.Truoc60, nhac.Kiem(G("2026-12-28 23:30:00")), "ca dem: nhac 60");
        Bang(LoaiBao.Truoc30, nhac.Kiem(G("2026-12-29 00:00:00")), "ca dem: nhac 30");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-29 00:30:00")), "ca dem: het gio");
        nhac.HoanLai(G("2026-12-29 00:55:00"));
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-29 01:04:59")), "ca dem: chua du 10 phut");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-29 01:05:00")), "ca dem: nhac lai ke ca khi da sang ca sau");
        nhac.DaTat(LoaiBao.HetGio);
        Bang(LoaiBao.Khong, new BoNhac(dem, TrangThai.Doc(tt.Ghi())).Kiem(G("2026-12-29 00:40:00")), "ca dem: da TAT, mo lai khong bao");
        Bang(LoaiBao.HetGio, new BoNhac(dem, tt).Kiem(G("2026-12-30 00:30:00")), "ca dem: ca sau van bao");
        nhac = new BoNhac(khuya, new TrangThai());
        nhac.Kiem(G("2026-12-28 23:45:00")); nhac.HoanLai(G("2026-12-28 23:55:00"));
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 23:59:59")), "nhac lai qua nua dem: chua den");
        Bang(LoaiBao.HetGio, nhac.Kiem(G("2026-12-29 00:05:00")), "nhac lai qua nua dem: den");

        // Không nhắc hôm nay, ẩn linh vật: còn hiệu lực tới hết ca
        tt = new TrangThai { KhongNhac = G("2026-12-28 00:00:00"), AnLinhVat = G("2026-12-28 00:00:00") };
        Bang(LoaiBao.Khong, dem.Xet(G("2026-12-29 00:30:00"), tt), "khong nhac hom nay: qua nua dem van khong nhac");
        Bang(G("2026-12-28 00:00:00"), dem.NgayCa(G("2026-12-29 00:10:00"), tt), "khong nhac: van dang trong ca do");
        Bang(LoaiBao.HetGio, dem.Xet(G("2026-12-30 00:30:00"), tt), "khong nhac hom nay: ca sau nhac lai");
        tt.KhongNhac = DateTime.MinValue;
        Bang(Man.Khong, GiaiTri.Chon(G("2026-12-29 00:10:00"), dem, tt, false, false, false), "an linh vat: qua nua dem van an");
        tt.AnLinhVat = DateTime.MinValue;
        Bang(Man.LinhVat, GiaiTri.Chon(G("2026-12-29 00:10:00"), dem, tt, false, false, false), "ca dem: linh vat con dem nguoc sau nua dem");
        Bang(Man.LinhVat | Man.DongChu, GiaiTri.Chon(G("2026-12-28 22:30:00"), dem, tt, false, false, false), "ca dem: dong chu khi con 2 tieng");

        // Chỉ hôm nay: từ giờ gõ vào ra đúng lần tan làm sắp tới
        tt = new TrangThai();
        LichLam sang = LichLam.Doc(LichLam.DatMuc(ini, "KetThuc", "06:00"));
        Bang(G("2026-12-28 19:30:00"), ngay.DatRieng(G("2026-12-28 09:00:00"), new TimeSpan(19, 30, 0), tt), "rieng: trong ngay");
        Bang(G("2026-12-28 15:00:00"), ngay.DatRieng(G("2026-12-28 16:00:00"), new TimeSpan(15, 0, 0), tt), "rieng: gio da qua van la hom nay");
        Bang(G("2026-12-29 00:30:00"), ngay.DatRieng(G("2026-12-28 09:00:00"), new TimeSpan(0, 30, 0), tt), "rieng: tang ca qua nua dem");
        Bang(G("2026-12-29 02:00:00"), ngay.DatRieng(G("2026-12-29 00:20:00"), new TimeSpan(2, 0, 0), tt), "rieng: dat khi da qua nua dem");
        Bang(G("2026-12-29 00:10:00"), dem.DatRieng(G("2026-12-29 00:20:00"), new TimeSpan(0, 10, 0), tt), "rieng: ve som hon trong ca dem");
        Bang(G("2026-12-29 10:00:00"), sang.DatRieng(G("2026-12-28 22:00:00"), new TimeSpan(10, 0, 0), tt), "rieng: ca dem lam them toi 10 gio sang");
        Bang(G("2026-12-28 23:00:00"), sang.DatRieng(G("2026-12-28 21:00:00"), new TimeSpan(23, 0, 0), tt), "rieng: ca dem ve truoc nua dem");

        tt.RiengHomNay = G("2026-12-29 00:30:00");
        Bang(LoaiBao.Khong, ngay.Xet(G("2026-12-28 17:00:00"), tt), "tang ca qua dem: 17:00 khong bao");
        Bang(LoaiBao.HetGio, ngay.Xet(G("2026-12-29 00:30:00"), tt), "tang ca qua dem: bao luc 00:30");
        Bang(LoaiBao.HetGio, ngay.Xet(G("2026-12-29 17:00:00"), tt), "tang ca qua dem: hom sau ve gio cu");
        tt.RiengHomNay = G("2026-12-29 10:00:00");
        Bang(LoaiBao.Khong, sang.Xet(G("2026-12-29 06:00:00"), tt), "ca dem lam them: 06:00 khong bao");
        Bang(LoaiBao.HetGio, sang.Xet(G("2026-12-29 10:00:00"), tt), "ca dem lam them: bao luc 10:00");

        // Cửa sổ đặt giờ mở lúc 00:10, giữa ca
        tt = new TrangThai { RiengHomNay = G("2026-12-29 01:15:00") };
        using (var c = new CuaSoDatGio(dem, tt, G("2026-12-29 00:10:00"), false))
        {
            Bang("True 01:15:00", c.ChiHomNay + " " + c.TanLam, "mo giua ca dem: van thay Chi hom nay");
            Bang(true, c.Controls.OfType<Label>().Any(l => l.Text.Contains("ngày bắt đầu ca")), "ca dem: noi ro cach tinh ngay lam");
            c.Controls.OfType<OGio>().First().Text = "17:00";
            Bang(false, c.Controls.OfType<Label>().Any(l => l.Text.Contains("ngày bắt đầu ca")), "gio hanh chinh: khong hien ghi chu ca dem");
        }
        using (var c = new CuaSoDatGio(dem, new TrangThai { KhongNhac = G("2026-12-28 00:00:00") }, G("2026-12-29 00:10:00"), false))
            Bang(true, c.KhongNhac, "mo giua ca dem: van thay Khong nhac hom nay");
        Bang("09:05:03", CuaSoLinhVat.DemNguoc(new TimeSpan(9, 5, 3)), "dem nguoc trong ngay");
        Bang("30:00:00", CuaSoLinhVat.DemNguoc(TimeSpan.FromHours(30)), "dem nguoc qua 24 tieng khong mat ngay");
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    static extern uint SetErrorMode(uint c);

    // Thay file .exe thật trong thư mục tạm. Bản mới là chính Test.exe, chạy với tham số riêng: xem đầu Main.
    static void ThuThayBan()
    {
        string tam = Path.Combine(Path.GetTempPath(), "nhg-" + Guid.NewGuid().ToString("N")), exe = Path.Combine(tam, "a.exe"), moi = exe + ".moi";
        Directory.CreateDirectory(tam);
        try
        {
            File.WriteAllText(exe, "ban cu");
            File.WriteAllText(moi, "khong phai exe");
            GiuBanCu(exe, "", "ban moi khong phai file exe");

            File.Copy(Application.ExecutablePath, moi);
            SetErrorMode(0); // như lúc người dùng mở bằng Explorer: Windows giữ bản bị sập lại vài giây
            GiuBanCu(exe, "--sap", "ban moi sap ngay khi mo");

            File.WriteAllText(moi, "");
            string toi = Environment.UserDomainName + "\\" + Environment.UserName;
            var camFile = new FileSystemAccessRule(toi, FileSystemRights.Delete, AccessControlType.Deny);
            var camThuMuc = new FileSystemAccessRule(toi, FileSystemRights.DeleteSubdirectoriesAndFiles, AccessControlType.Deny);
            FileSecurity f = File.GetAccessControl(moi);
            DirectorySecurity d = Directory.GetAccessControl(tam);
            f.AddAccessRule(camFile); File.SetAccessControl(moi, f);
            d.AddAccessRule(camThuMuc); Directory.SetAccessControl(tam, d);
            try { GiuBanCu(exe, "", "Windows khong cho dua ban moi vao"); }
            finally
            {
                d.RemoveAccessRule(camThuMuc); Directory.SetAccessControl(tam, d);
                f.RemoveAccessRule(camFile); File.SetAccessControl(moi, f);
            }

            File.Copy(Application.ExecutablePath, moi, true);
            Bang(true, CapNhat.ThayVaChay(exe, "--cho"), "ban moi chay duoc");
            Bang("ban cu", File.ReadAllText(exe + ".cu"), "ban moi chay duoc: ban cu cat o .cu");
        }
        finally
        {
            File.WriteAllText(Path.Combine(tam, "xong"), ""); // cho bản "--cho" thoát
            for (int i = 0; ; i++)
            {
                try { File.Delete(exe); break; } // còn chạy thì chưa xóa được
                catch (Exception) { if (i == 50) throw; Thread.Sleep(100); }
            }
            Directory.Delete(tam, true);
        }
    }

    static void ThuTuCapNhat(LichLam lich)
    {
        // Đang hẹn nhắc lại thì chưa được khởi động lại, kẻo mất lần hẹn
        var nhac = new BoNhac(lich, new TrangThai());
        nhac.Kiem(G("2026-12-28 17:00:00"));
        Bang(false, nhac.ChoNhacLai, "chua hen nhac lai");
        nhac.HoanLai(G("2026-12-28 17:01:00"));
        Bang(true, nhac.ChoNhacLai, "dang hen nhac lai");
        nhac.Kiem(G("2026-12-28 17:11:00"));
        Bang(false, nhac.ChoNhacLai, "da nhac lai xong");

        // File mang số khác số đã đăng mà vẫn cài thì cập nhật lặp mãi
        CapNhat.KiemFile(Application.ExecutablePath, CapNhat.PhienBan);
        PhaiLoi(delegate { CapNhat.KiemFile(Application.ExecutablePath, "9.9.9"); }, "file khac so ban da dang");
    }

    static void GiuBanCu(string exe, string thamSo, string ten)
    {
        try { Bang(false, CapNhat.ThayVaChay(exe, thamSo), ten + ": bao khong thay duoc"); }
        catch (Exception e) { Bang("", e.GetType().Name, ten + ": khong duoc nem loi"); }
        Bang("ban cu", File.Exists(exe) && new FileInfo(exe).Length < 100 ? File.ReadAllText(exe) : "khong con", ten + ": ban cu con nguyen");
        // Trả về như trước để trường hợp sau không bị ảnh hưởng
        for (int i = 0; i < 50; i++)
        {
            try { File.WriteAllText(exe, "ban cu"); File.Delete(exe + ".cu"); return; }
            catch (Exception) { Thread.Sleep(100); }
        }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateWindowEx(int them, string lop, string ten, int kieu, int x, int y, int rong, int cao, IntPtr cha, IntPtr menu, IntPtr goc, IntPtr p);

    class GhiChuot : NativeWindow
    {
        public readonly List<Point> Diem = new List<Point>();
        public GhiChuot(IntPtr h) { AssignHandle(h); }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x200) Diem.Add(new Point((int)m.LParam & 0xFFFF, (int)m.LParam >> 16));
            base.WndProc(ref m);
        }
    }

    // Dựng khay giống Windows 10: thanh icon nằm trong một khung con, bên cạnh cửa sổ khác loại
    static void ThuDonKhay()
    {
        const int Con = 0x40000000;
        using (var khay = new Form())
        using (var khung = new Panel { Size = new Size(300, 60) })
        {
            khay.Controls.Add(khung);
            GC.KeepAlive(khay.Handle);
            var thanh = new GhiChuot(CreateWindowEx(0, "ToolbarWindow32", "", Con | 0x4C, 0, 0, 96, 40, khung.Handle, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero)); // CCS_NORESIZE | CCS_NOPARENTALIGN | CCS_NODIVIDER
            var khac = new GhiChuot(CreateWindowEx(0, "Static", "", Con, 100, 0, 96, 40, khung.Handle, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero));
            Bang(true, thanh.Handle != IntPtr.Zero && khac.Handle != IntPtr.Zero, "dung duoc khay thu");
            DonKhay.Quet(khay.Handle);
            int sot = 0;
            for (int x = 0; x < 96; x += 16)
                for (int y = 0; y < 40; y += 20)
                    if (!thanh.Diem.Any(d => new Rectangle(x, y, 16, 20).Contains(d))) sot++;
            Bang(0, sot, "chuot luot qua moi icon trong khay");
            Bang(true, thanh.Diem.All(d => d.X < 96 && d.Y < 40), "khong gui diem ngoai khay");
            Bang(0, khac.Diem.Count, "khong dong toi cua so khac");
            int truoc = thanh.Diem.Count;
            DonKhay.Quet(IntPtr.Zero); // Windows 11 không có cửa sổ này
            Bang(truoc, thanh.Diem.Count, "khong co khay thi khong quet gi");
            thanh.ReleaseHandle();
            khac.ReleaseHandle();
        }
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args[0] == "--sap") throw new InvalidOperationException("Co y sap de thu cap nhat, khong phai loi.");
        if (args[0] == "--cho")
        {
            string xong = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "xong");
            for (int i = 0; i < 300 && !File.Exists(xong); i++) Thread.Sleep(100);
            return 0;
        }
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        string[] ini = File.ReadAllLines(args[0]);
        LichLam lich = LichLam.Doc(ini);
        ThuGiaiTri(lich);
        ThuSlogan();
        ThuCuaSoDatGio(lich);
        ThuGiaoDien();
        ThuNgayNghi(ini);
        ThuGhiTep();
        ThuThayBan();
        ThuDonKhay();
        ThuTuCapNhat(lich);
        ThuTenGoi(ini, lich);
        ThuCuaSoNoi();
        ThuVuaManHinh(ini, lich);
        ThuCaDem(ini, lich);

        // Mốc nhắc trong ngày làm việc (28/12/2026 là thứ Hai)
        Bang(LoaiBao.Khong, lich.Xet(G("2026-12-28 15:59:59"), new TrangThai()), "truoc 16:00");
        Bang(LoaiBao.Truoc60, lich.Xet(G("2026-12-28 16:00:00"), new TrangThai()), "dung 16:00");
        Bang(LoaiBao.Truoc60, lich.Xet(G("2026-12-28 16:29:59"), new TrangThai()), "sat 16:30");
        Bang(LoaiBao.Truoc30, lich.Xet(G("2026-12-28 16:30:00"), new TrangThai()), "dung 16:30");
        Bang(LoaiBao.Truoc30, lich.Xet(G("2026-12-28 16:44:59"), new TrangThai()), "sat 16:45");
        Bang(LoaiBao.Truoc15, lich.Xet(G("2026-12-28 16:45:00"), new TrangThai()), "dung 16:45");
        Bang(LoaiBao.Truoc15, lich.Xet(G("2026-12-28 16:54:59"), new TrangThai()), "sat 16:55");
        Bang(LoaiBao.Truoc5, lich.Xet(G("2026-12-28 16:55:00"), new TrangThai()), "dung 16:55");
        Bang(LoaiBao.Truoc5, lich.Xet(G("2026-12-28 16:59:59"), new TrangThai()), "sat 17:00");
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
        Bang(LoaiBao.Khong, LichLam.Doc(LichLam.DatMuc(ini, "NgayLam", "2,3,4,5,6,7")).Xet(G("2027-05-01 17:00:00"), new TrangThai()), "lam thu Bay van nghi 1/5");
        Bang(true, lich.CoNgayNghiNam(2026), "cuoi nam 2026 khong bao thieu lich");
        Bang(true, lich.CoNgayNghiNam(2027), "co lich nghi 2027");
        Bang(false, lich.CoNgayNghiNam(2028), "chua co lich nghi 2028");

        // Mỗi loại chỉ kích hoạt một lần mỗi ngày
        var tt = new TrangThai();
        var nhac = new BoNhac(lich, tt);
        Bang(LoaiBao.Truoc60, nhac.Kiem(G("2026-12-28 16:00:00")), "nhac lan dau");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 16:00:01")), "khong nhac lai");
        Bang(LoaiBao.Truoc30, nhac.Kiem(G("2026-12-28 16:30:00")), "nhac truoc 30 phut");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 16:30:01")), "khong nhac lai 30 phut");
        Bang(LoaiBao.Truoc15, nhac.Kiem(G("2026-12-28 16:45:00")), "nhac truoc 15 phut");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 16:45:01")), "khong nhac lai 15 phut");
        Bang(LoaiBao.Truoc5, nhac.Kiem(G("2026-12-28 16:55:00")), "nhac truoc 5 phut");
        Bang(LoaiBao.Khong, nhac.Kiem(G("2026-12-28 16:55:01")), "khong nhac lai 5 phut");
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
        nhac = new BoNhac(lich, tt);
        Bang(LoaiBao.Truoc15, nhac.Kiem(G("2026-12-29 16:50:00")), "mo may muon: chi nhac moc gan nhat");
        nhac.DaTat(LoaiBao.Truoc15);
        nhac.Kiem(G("2026-12-29 16:56:00")); nhac.DaTat(LoaiBao.Truoc5);
        tt = TrangThai.Doc(tt.Ghi());
        Bang(LoaiBao.Khong, new BoNhac(lich, tt).Kiem(G("2026-12-29 16:52:00")), "da TAT moc 15, mo lai khong nhac");
        Bang(LoaiBao.Khong, new BoNhac(lich, tt).Kiem(G("2026-12-29 16:57:00")), "da TAT moc 5, mo lai khong nhac");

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
        Bang(true, new[] { 60, 30, 15, 5 }.All(cu.CoNhac), "file cu khong co NhacTruoc thi nhac ca bon moc");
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
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=45" }), "nhac truoc khac bon moc");
        LichLam le = LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "NhacTruoc=5, 60" });
        Bang(LoaiBao.Truoc60, le.Xet(G("2026-12-28 16:50:00"), new TrangThai()), "bo moc 15: van tinh moc 60");
        Bang(LoaiBao.Truoc5, le.Xet(G("2026-12-28 16:55:00"), new TrangThai()), "bat rieng moc 5");

        // Máy đã cài: đang bật cả 60 và 30 phút thì thêm hai mốc mới, đã bớt mốc nào thì giữ nguyên
        Func<string, string> them = d => string.Join("|", LichLam.ThemMoc(new[] { "KetThuc=17:00", "NgayLam=2", d }).Skip(2));
        Bang("NhacTruoc=60,30,15,5 ; ghi chu", them("NhacTruoc=60,30 ; ghi chu"), "bat ca hai moc cu thi them 15 va 5");
        Bang("NhacTruoc=60,30,15,5", them("NhacTruoc=30, 60"), "thu tu khac van la bat ca hai");
        foreach (string d in new[] { "NhacTruoc=60", "NhacTruoc=30", "NhacTruoc=0" }) Bang(d, them(d), "giu nguyen lua chon " + d);
        Bang(false, TrangThai.Doc(new TrangThai().Ghi()).DaThemMoc, "chua them moc");
        Bang(true, TrangThai.Doc(new TrangThai { DaThemMoc = true }.Ghi()).DaThemMoc, "nho la da them moc");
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
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=24:00", "NgayLam=2" }), "24:00 phai viet la 00:00");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=9" }), "thu sai");
        PhaiLoi(() => LichLam.Doc(new[] { "NgayLam=2" }), "thieu KetThuc");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00" }), "thieu NgayLam");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Nghi=31/02/2027" }), "ngay khong ton tai");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Nghi=10/02/2027-04/02/2027" }), "khoang nguoc");
        PhaiLoi(() => LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Nghi=01/01/2101" }), "nam qua xa");
        Bang(true, LichLam.Doc(new[] { "KetThuc=17:00", "NgayLam=2", "Nghi=31/12/2100" }).CoNgayNghiNam(2100), "nam xa nhat con nhan");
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
        Bang(10, BaoDong.GiayKhoa(LoaiBao.Truoc15), "khoa khi nhac truoc 15 phut");
        Bang(10, BaoDong.GiayKhoa(LoaiBao.Truoc5), "khoa khi nhac truoc 5 phut");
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
