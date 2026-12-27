using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

enum LoaiBao { Khong, Truoc60, Truoc30, Truoc15, Truoc5, HetGio }

// Một kỳ nghỉ, ứng với một dòng "Nghi=từ-đến ; tên" trong gio-lam.ini
class NgayNghi
{
    // Xa hơn chắc chắn là gõ nhầm; năm 9999 còn làm vòng lặp cộng ngày bị tràn.
    public static readonly DateTime XaNhat = new DateTime(2100, 12, 31);

    public DateTime Tu, Den;
    public string Ten = "";

    public static NgayNghi Doc(string s, string ten)
    {
        const string loi = "ngày phải có dạng 01/01/2027 hoặc 04/02/2027-10/02/2027";
        string[] hai = s.Split('-');
        if (hai.Length > 2) throw new FormatException(loi);
        DateTime tu = LichLam.DocTheoMau(hai[0].Trim(), "d/M/yyyy", loi);
        DateTime den = hai.Length == 2 ? LichLam.DocTheoMau(hai[1].Trim(), "d/M/yyyy", loi) : tu;
        if (den < tu) throw new FormatException("ngày cuối đứng trước ngày đầu");
        if (den > XaNhat) throw new FormatException("ngày không được sau năm " + XaNhat.Year);
        return new NgayNghi { Tu = tu, Den = den, Ten = ten };
    }

    // Tên ngày lễ dựng sẵn đã đổi, máy đã cài còn tên cũ trong gio-lam.ini
    static string TenMoi(string ten)
    {
        return ten == "Ngày Tổ quốc tri ân" ? "Ngày Thương binh liệt sĩ" : ten == "Quốc khánh" ? "Ngày Quốc khánh nước CHXHCN Việt Nam" : ten;
    }

    static bool LaDongNghi(string dong) { return dong.Split(';')[0].Split('=')[0].Trim().Equals("Nghi", StringComparison.OrdinalIgnoreCase); }

    public static List<NgayNghi> DocFile(string[] cacDong)
    {
        var kq = new List<NgayNghi>();
        foreach (string dong in cacDong.Where(LaDongNghi))
        {
            string[] phan = dong.Split(new[] { ';' }, 2);
            try { kq.Add(Doc(phan[0].Substring(phan[0].IndexOf('=') + 1), phan.Length == 2 ? TenMoi(phan[1].Trim()) : "")); }
            catch (FormatException e) { throw new FormatException("Dòng \"" + phan[0].Trim() + "\": " + e.Message); }
        }
        return kq.OrderBy(n => n.Tu).ToList();
    }

    // Thay mọi dòng Nghi trong file bằng danh sách mới, giữ nguyên các dòng khác
    public static string[] GhiFile(string[] cacDong, List<NgayNghi> ds)
    {
        int cho = Array.FindIndex(cacDong, LaDongNghi);
        List<string> kq = cacDong.Where(d => !LaDongNghi(d)).ToList();
        kq.InsertRange(cho < 0 ? kq.Count : cho, ds.OrderBy(n => n.Tu).Select(n => n.Dong()));
        return kq.ToArray();
    }

    string Dong()
    {
        string s = Ngay(Tu) + (Den == Tu ? "" : "-" + Ngay(Den));
        return "Nghi=" + s.PadRight(25) + "; " + Ten;
    }

    static string Ngay(DateTime n) { return n.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture); }

    // Đưa lịch dựng sẵn vào file của máy đang dùng: bỏ ngày đã qua của các năm trước và các ngày lịch đó đã gồm, giữ ngày tự thêm.
    public static string[] Gop(string[] cacDong, string[] macDinh, DateTime homNay)
    {
        List<NgayNghi> moi = DocFile(macDinh);
        var dau = new DateTime(moi[0].Tu.Year, 1, 1);
        if (homNay < dau) dau = homNay.Date;
        IEnumerable<NgayNghi> rieng = DocFile(cacDong).Where(c => c.Den >= dau && !moi.Any(m => c.Tu >= m.Tu && c.Den <= m.Den));
        return GhiFile(cacDong, moi.Concat(rieng).ToList());
    }
}

// Lịch làm việc đọc từ gio-lam.ini. Mọi thời điểm truyền vào đều là giờ Việt Nam.
class LichLam
{
    static readonly TimeSpan ChoPhepTre = TimeSpan.FromMinutes(30);

    public TimeSpan KetThuc { get; private set; }
    public bool Chuong { get; private set; }
    public bool LinhVat { get; private set; }
    public bool DongChu { get; private set; }
    public bool PhaoHoa { get; private set; }
    readonly HashSet<DayOfWeek> ngayLam = new HashSet<DayOfWeek>();
    readonly HashSet<DateTime> ngayNghi = new HashSet<DateTime>();
    public static readonly int[] CacMoc = { 60, 30, 15, 5 }; // số phút nhắc trước
    HashSet<int> nhacTruoc = new HashSet<int>(CacMoc);

    public static LichLam Doc(string[] cacDong)
    {
        var lich = new LichLam { Chuong = true, LinhVat = true, DongChu = true, PhaoHoa = true };
        bool coKetThuc = false;
        for (int i = 0; i < cacDong.Length; i++)
        {
            string dong = cacDong[i].Split(';')[0].Trim();
            if (dong == "") continue;
            string[] phan = dong.Split(new[] { '=' }, 2);
            string ten = phan[0].Trim().ToLowerInvariant();
            string giaTri = phan.Length == 2 ? phan[1].Trim() : "";
            try
            {
                if (ten == "ketthuc") { lich.KetThuc = DocGio(giaTri); coKetThuc = true; }
                else if (ten == "ngaylam") foreach (string thu in giaTri.Split(',')) lich.ngayLam.Add(DocThu(thu.Trim()));
                else if (ten == "nghi") lich.ThemNghi(new[] { NgayNghi.Doc(giaTri, "") });
                else if (ten == "nhactruoc") lich.nhacTruoc = DocNhacTruoc(giaTri);
                else if (ten == "chuong") lich.Chuong = DocBat(giaTri);
                else if (ten == "linhvat") lich.LinhVat = DocBat(giaTri);
                else if (ten == "dongchu") lich.DongChu = DocBat(giaTri);
                else if (ten == "phaohoa") lich.PhaoHoa = DocBat(giaTri);
                else throw new FormatException("không có mục này");
            }
            catch (FormatException e)
            {
                throw new FormatException("Dòng " + (i + 1) + " \"" + dong + "\": " + e.Message);
            }
        }
        if (!coKetThuc) throw new FormatException("Thiếu mục KetThuc.");
        if (lich.ngayLam.Count == 0) throw new FormatException("Thiếu mục NgayLam.");
        return lich;
    }

    public static DateTime DocTheoMau(string s, string mau, string loi)
    {
        DateTime kq;
        if (!DateTime.TryParseExact(s, mau, CultureInfo.InvariantCulture, DateTimeStyles.None, out kq))
            throw new FormatException(loi);
        return kq;
    }

    static TimeSpan DocGio(string s)
    {
        return DocTheoMau(s, "H:mm", "giờ phải có dạng 17:00, từ 00:00 đến 23:59").TimeOfDay;
    }

    static DayOfWeek DocThu(string s)
    {
        return (DayOfWeek)((DocSo(s, 2, 8, "thứ phải từ 2 đến 8") - 1) % 7);
    }

    static HashSet<int> DocNhacTruoc(string s)
    {
        var kq = new HashSet<int>();
        if (s == "0") return kq;
        foreach (string p in s.Split(','))
        {
            const string loi = "chỉ nhận các số 60, 30, 15, 5 cách nhau bằng dấu phẩy, hay 0 để bỏ nhắc trước";
            int phut = DocSo(p, 5, 60, loi);
            if (!CacMoc.Contains(phut)) throw new FormatException(loi);
            kq.Add(phut);
        }
        return kq;
    }

    static int DocSo(string s, int tu, int den, string loi)
    {
        int so;
        if (!int.TryParse(s, out so) || so < tu || so > den) throw new FormatException(loi);
        return so;
    }

    static bool DocBat(string s) { return DocSo(s, 0, 1, "phải là 1 (bật) hoặc 0 (tắt)") == 1; }

    // Ghi ra file tạm rồi mới thay, để hết ổ đĩa hay mất điện giữa chừng thì file cũ còn nguyên.
    public static void GhiTep(string file, string[] cacDong)
    {
        string tam = file + ".tam";
        File.WriteAllLines(tam, cacDong, Encoding.UTF8);
        if (File.Exists(file)) File.Replace(tam, file, null);
        else File.Move(tam, file);
    }

    // Đổi giá trị một mục trong nội dung file, giữ nguyên chú thích và các dòng khác; chưa có thì thêm vào cuối.
    public static string[] DatMuc(string[] cacDong, string ten, string giaTri)
    {
        var kq = new List<string>(cacDong);
        bool daCo = false;
        for (int i = 0; i < kq.Count; i++)
        {
            string[] phan = kq[i].Split(new[] { ';' }, 2);
            if (!phan[0].Split('=')[0].Trim().Equals(ten, StringComparison.OrdinalIgnoreCase)) continue;
            kq[i] = ten + "=" + giaTri + (phan.Length == 2 ? " ;" + phan[1] : "");
            daCo = true;
        }
        if (!daCo) kq.Add(ten + "=" + giaTri);
        return kq.ToArray();
    }

    // Máy đã cài đang bật cả hai mốc cũ thì bật luôn hai mốc mới; đã bớt mốc nào thì giữ nguyên.
    public static string[] ThemMoc(string[] cacDong)
    {
        LichLam lich = Doc(cacDong);
        return lich.CoNhac(60) && lich.CoNhac(30) ? DatMuc(cacDong, "NhacTruoc", string.Join(",", CacMoc)) : cacDong;
    }

    public bool CoNhac(int phut) { return nhacTruoc.Contains(phut); }

    public bool LamThu(DayOfWeek thu) { return ngayLam.Contains(thu); }

    // Tan làm trước 09:00 là ca đêm, bắt đầu từ hôm trước.
    public static bool LaCaDem(TimeSpan tan) { return tan < TimeSpan.FromHours(9); }

    // Người làm ca đêm thì giờ riêng tới trước 12:00 vẫn là ca tối hôm trước làm thêm.
    bool SangHomSau(TimeSpan tan) { return LaCaDem(tan) || LaCaDem(KetThuc) && tan < TimeSpan.FromHours(12); }

    // Ngày bắt đầu của ca tan làm vào lúc đó
    public DateTime CaCua(DateTime tan)
    {
        return tan.Date != DateTime.MinValue && SangHomSau(tan.TimeOfDay) ? tan.Date.AddDays(-1) : tan.Date;
    }

    // Lúc tan làm của ca bắt đầu ngày đó, null nếu ngày đó nghỉ. Chưa xét "Không nhắc hôm nay".
    DateTime? TanCua(DateTime ca, TrangThai tt)
    {
        if (CaCua(tt.RiengHomNay) == ca) return tt.RiengHomNay;
        return LaNgayLam(ca) ? ca.AddDays(LaCaDem(KetThuc) ? 1 : 0) + KetThuc : (DateTime?)null;
    }

    // Ngày bắt đầu của ca đang tính, cũng là "hôm nay" trong các lựa chọn. Qua nửa đêm vẫn là ca hôm trước tới khi hết khoảng cho phép trễ.
    public DateTime NgayCa(DateTime gio, TrangThai tt)
    {
        DateTime homTruoc = gio.Date.AddDays(-1);
        return gio < TanCua(homTruoc, tt) + ChoPhepTre ? homTruoc : gio.Date;
    }

    // Lúc tan làm của ca đang tính, null nếu không phải nhắc.
    public DateTime? GioTan(DateTime gio, TrangThai tt) { return TanNhac(NgayCa(gio, tt), tt); }

    public DateTime? TanNhac(DateTime ca, TrangThai tt) { return tt.KhongNhac == ca ? null : TanCua(ca, tt); }

    // Lúc tan làm khi chọn "Chỉ hôm nay" với giờ đó
    public DateTime DatRieng(DateTime gio, TimeSpan tan, TrangThai tt)
    {
        bool mai = SangHomSau(tan) && gio.TimeOfDay >= tan && NgayCa(gio, tt) == gio.Date;
        return gio.Date.AddDays(mai ? 1 : 0) + tan;
    }

    public bool LaNgayLam(DateTime gio)
    {
        return ngayLam.Contains(gio.DayOfWeek) && !ngayNghi.Contains(gio.Date);
    }

    // Cùng ngày làm việc, thay danh sách ngày nghỉ
    public LichLam VoiNgayNghi(List<NgayNghi> ds)
    {
        var kq = new LichLam();
        kq.ngayLam.UnionWith(ngayLam);
        kq.ThemNghi(ds);
        return kq;
    }

    void ThemNghi(IEnumerable<NgayNghi> ds)
    {
        foreach (NgayNghi n in ds) for (DateTime d = n.Tu; d <= n.Den; d = d.AddDays(1)) ngayNghi.Add(d);
    }

    // Đã có lịch nghỉ của năm đó hoặc năm sau nữa. Lịch chỉ có từ 2027 nên cuối năm 2026 không bị coi là thiếu.
    public bool CoNgayNghiNam(int nam) { return ngayNghi.Any(n => n.Year >= nam); }

    // Tính cả ngày cuối tuần liền trước và liền sau
    public int SoNgayNghiLien(NgayNghi n)
    {
        DateTime tu = n.Tu, den = n.Den;
        while ((den - tu).Days < 60 && !LaNgayLam(tu.AddDays(-1))) tu = tu.AddDays(-1);
        while ((den - tu).Days < 60 && !LaNgayLam(den.AddDays(1))) den = den.AddDays(1);
        return (den - tu).Days + 1;
    }

    public LoaiBao Xet(DateTime gio, TrangThai tt)
    {
        DateTime? tan = GioTan(gio, tt);
        if (tan == null) return LoaiBao.Khong;
        if (gio >= tan) return gio < tan + ChoPhepTre ? LoaiBao.HetGio : LoaiBao.Khong;
        if (CoNhac(5) && gio >= tan - TimeSpan.FromMinutes(5)) return LoaiBao.Truoc5;
        if (CoNhac(15) && gio >= tan - TimeSpan.FromMinutes(15)) return LoaiBao.Truoc15;
        if (CoNhac(30) && gio >= tan - TimeSpan.FromMinutes(30)) return LoaiBao.Truoc30;
        if (CoNhac(60) && gio >= tan - TimeSpan.FromMinutes(60)) return LoaiBao.Truoc60;
        return LoaiBao.Khong;
    }
}

// Những gì phần mềm tự ghi nhớ giữa các lần mở. Lưu vào trang-thai.ini.
class TrangThai
{
    const string Mau = "dd/MM/yyyy HH:mm";
    static readonly LoaiBao[] CacLoai = { LoaiBao.Truoc60, LoaiBao.Truoc30, LoaiBao.Truoc15, LoaiBao.Truoc5, LoaiBao.HetGio };

    // RiengHomNay: lúc tan làm riêng. KhongNhac: ngày bắt đầu của ca được chọn không nhắc.
    // AnLinhVat: ngày bắt đầu của ca được chọn ẩn linh vật. ViTri: chỗ người dùng kéo linh vật tới, null là góc mặc định.
    public DateTime RiengHomNay, KhongNhac, AnLinhVat;
    public Point? ViTri;
    // Đã bật sẵn tự chạy cùng Windows một lần. Sau đó người dùng tắt thì không tự bật lại.
    public bool DaDatTuChay;
    // Năm của lịch nghỉ dựng sẵn đã đưa vào gio-lam.ini lần gần nhất, 0 là chưa lần nào.
    public int LichNghi;
    // Đã xét việc bật thêm mốc nhắc 15 và 5 phút cho máy này một lần.
    public bool DaThemMoc;
    // Phiên bản chạy lần gần nhất trên máy này.
    public string BanDaChay = "";
    // Số thứ tự câu slogan sẽ hiện ở lần nhắc tới, null là chưa hiện câu nào.
    public int? SloganTruoc, SloganHetGio;
    // Theo LoaiBao: giờ tan làm của lần nhắc đã bấm TẮT.
    public readonly DateTime[] DaTat = new DateTime[(int)LoaiBao.HetGio + 1];

    public static TrangThai Doc(string[] cacDong)
    {
        var tt = new TrangThai();
        foreach (string dong in cacDong)
        {
            string[] phan = dong.Split(new[] { '=' }, 2);
            if (phan.Length < 2) continue;
            string ten = phan[0], giaTri = phan[1].Trim();
            DateTime g;
            if (ten == "ViTri") tt.ViTri = DocViTri(giaTri);
            else if (ten == "DaDatTuChay") tt.DaDatTuChay = giaTri == "1";
            else if (ten == "DaThemMoc") tt.DaThemMoc = giaTri == "1";
            else if (ten == "BanDaChay") tt.BanDaChay = giaTri;
            else if (ten == "LichNghi") tt.LichNghi = DocThuTu(giaTri) ?? 0;
            else if (ten == "SloganTruoc") tt.SloganTruoc = DocThuTu(giaTri);
            else if (ten == "SloganHetGio") tt.SloganHetGio = DocThuTu(giaTri);
            else if (!DateTime.TryParseExact(giaTri, Mau, CultureInfo.InvariantCulture, DateTimeStyles.None, out g)) continue; // còn lại đều là ngày giờ
            else if (ten == "HomNay") tt.RiengHomNay = g;
            else if (ten == "KhongNhac") tt.KhongNhac = g;
            else if (ten == "AnLinhVat") tt.AnLinhVat = g;
            else foreach (LoaiBao loai in CacLoai) if (ten == "DaTat" + loai) tt.DaTat[(int)loai] = g;
        }
        return tt;
    }

    static Point? DocViTri(string s)
    {
        string[] p = s.Split(',');
        int x, y;
        return p.Length == 2 && int.TryParse(p[0], out x) && int.TryParse(p[1], out y) ? new Point(x, y) : (Point?)null;
    }

    static int? DocThuTu(string s)
    {
        int so;
        return int.TryParse(s, out so) && so >= 0 ? so : (int?)null;
    }

    public string[] Ghi()
    {
        var kq = new List<string> { Dong("HomNay", RiengHomNay), Dong("KhongNhac", KhongNhac), Dong("AnLinhVat", AnLinhVat) };
        if (ViTri != null) kq.Add("ViTri=" + ViTri.Value.X + "," + ViTri.Value.Y);
        if (DaDatTuChay) kq.Add("DaDatTuChay=1");
        if (BanDaChay != "") kq.Add("BanDaChay=" + BanDaChay);
        if (DaThemMoc) kq.Add("DaThemMoc=1");
        if (LichNghi != 0) kq.Add("LichNghi=" + LichNghi);
        if (SloganTruoc != null) kq.Add("SloganTruoc=" + SloganTruoc);
        if (SloganHetGio != null) kq.Add("SloganHetGio=" + SloganHetGio);
        foreach (LoaiBao loai in CacLoai) kq.Add(Dong("DaTat" + loai, DaTat[(int)loai]));
        return kq.ToArray();
    }

    static string Dong(string ten, DateTime g) { return ten + "=" + g.ToString(Mau, CultureInfo.InvariantCulture); }
}

// Mỗi loại báo chỉ kích hoạt một lần cho mỗi giờ tan làm; đổi giờ thì được báo lại theo giờ mới.
class BoNhac
{
    readonly TrangThai tt;
    readonly DateTime[] daBao = new DateTime[(int)LoaiBao.HetGio + 1]; // theo LoaiBao: giờ tan làm của lần đã báo
    DateTime? nhacLai;

    public LichLam Lich;

    public BoNhac(LichLam lich, TrangThai tt) { Lich = lich; this.tt = tt; }

    public LoaiBao Kiem(DateTime gio)
    {
        // Máy ngủ sang ngày khác, đổi giờ hoặc chọn không nhắc thì bỏ nhắc lại. Xét theo ca đã báo vì lúc này có thể đã tính sang ca sau.
        DateTime het = daBao[(int)LoaiBao.HetGio];
        if (nhacLai != null && (gio.Date > nhacLai.Value.Date || Lich.TanNhac(Lich.CaCua(het), tt) != het)) nhacLai = null;
        if (nhacLai != null && gio >= nhacLai) { nhacLai = null; return LoaiBao.HetGio; }

        DateTime? moc = Lich.GioTan(gio, tt);
        LoaiBao loai = Lich.Xet(gio, tt);
        if (loai == LoaiBao.Khong || daBao[(int)loai] == moc || tt.DaTat[(int)loai] == moc) return LoaiBao.Khong;
        daBao[(int)loai] = moc.Value;
        return loai;
    }

    public void DaTat(LoaiBao loai) { tt.DaTat[(int)loai] = daBao[(int)loai]; }

    public bool ChoNhacLai { get { return nhacLai != null; } }

    public void HoanLai(DateTime gio) { nhacLai = gio.AddMinutes(10); }
}
