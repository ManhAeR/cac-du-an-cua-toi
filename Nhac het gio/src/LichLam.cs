using System;
using System.Collections.Generic;
using System.Globalization;

enum LoaiBao { Khong, Truoc60, Truoc30, HetGio }

// Lịch làm việc đọc từ gio-lam.ini. Mọi thời điểm truyền vào đều là giờ Việt Nam.
class LichLam
{
    static readonly TimeSpan ChoPhepTre = TimeSpan.FromMinutes(30);

    public TimeSpan KetThuc { get; private set; }
    public bool Chuong { get; private set; }
    readonly HashSet<DayOfWeek> ngayLam = new HashSet<DayOfWeek>();
    readonly HashSet<DateTime> ngayNghi = new HashSet<DateTime>();
    HashSet<int> nhacTruoc = new HashSet<int> { 60, 30 };

    public static LichLam Doc(string[] cacDong)
    {
        var lich = new LichLam { Chuong = true };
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
                else if (ten == "nghi") lich.ThemNgayNghi(giaTri);
                else if (ten == "nhactruoc") lich.nhacTruoc = DocNhacTruoc(giaTri);
                else if (ten == "chuong") lich.Chuong = DocSo(giaTri, 0, 1, "phải là 1 (có chuông) hoặc 0 (tắt chuông)") == 1;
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

    static DateTime DocTheoMau(string s, string mau, string loi)
    {
        DateTime kq;
        if (!DateTime.TryParseExact(s, mau, CultureInfo.InvariantCulture, DateTimeStyles.None, out kq))
            throw new FormatException(loi);
        return kq;
    }

    static TimeSpan DocGio(string s)
    {
        TimeSpan gio = DocTheoMau(s, "H:mm", "giờ phải có dạng 17:00").TimeOfDay;
        // Giữ cả khoảng nhắc trước và khoảng cho phép trễ nằm trọn trong một ngày.
        if (gio < TimeSpan.FromHours(1) || gio + ChoPhepTre >= TimeSpan.FromDays(1))
            throw new FormatException("giờ phải từ 01:00 đến 23:29");
        return gio;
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
            string phut = p.Trim();
            if (phut != "60" && phut != "30") throw new FormatException("chỉ nhận 60,30 hoặc 60 hoặc 30, hay 0 để bỏ nhắc trước");
            kq.Add(int.Parse(phut));
        }
        return kq;
    }

    static int DocSo(string s, int tu, int den, string loi)
    {
        int so;
        if (!int.TryParse(s, out so) || so < tu || so > den) throw new FormatException(loi);
        return so;
    }

    void ThemNgayNghi(string s)
    {
        const string loi = "ngày phải có dạng 01/01/2027 hoặc 04/02/2027-10/02/2027";
        string[] hai = s.Split('-');
        if (hai.Length > 2) throw new FormatException(loi);
        DateTime tu = DocTheoMau(hai[0].Trim(), "d/M/yyyy", loi);
        DateTime den = hai.Length == 2 ? DocTheoMau(hai[1].Trim(), "d/M/yyyy", loi) : tu;
        if (den < tu) throw new FormatException("ngày cuối đứng trước ngày đầu");
        for (DateTime n = tu; n <= den; n = n.AddDays(1)) ngayNghi.Add(n);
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

    public bool CoNhac(int phut) { return nhacTruoc.Contains(phut); }

    public bool LamThu(DayOfWeek thu) { return ngayLam.Contains(thu); }

    // Giờ tan làm của ngày đó, null nếu không phải nhắc.
    public TimeSpan? GioTan(DateTime gio, TrangThai tt)
    {
        if (tt.KhongNhac == gio.Date) return null;
        if (tt.RiengHomNay.Date == gio.Date) return tt.RiengHomNay.TimeOfDay;
        return LaNgayLam(gio) ? KetThuc : (TimeSpan?)null;
    }

    public bool LaNgayLam(DateTime gio)
    {
        return ngayLam.Contains(gio.DayOfWeek) && !ngayNghi.Contains(gio.Date);
    }

    public bool CoNgayNghiNam(int nam)
    {
        foreach (DateTime n in ngayNghi) if (n.Year == nam) return true;
        return false;
    }

    public LoaiBao Xet(DateTime gio, TrangThai tt)
    {
        TimeSpan? tan = GioTan(gio, tt);
        if (tan == null) return LoaiBao.Khong;
        TimeSpan luc = gio.TimeOfDay;
        if (luc >= tan && luc < tan + ChoPhepTre) return LoaiBao.HetGio;
        if (luc >= tan) return LoaiBao.Khong;
        if (CoNhac(30) && luc >= tan - TimeSpan.FromMinutes(30)) return LoaiBao.Truoc30;
        if (CoNhac(60) && luc >= tan - TimeSpan.FromMinutes(60)) return LoaiBao.Truoc60;
        return LoaiBao.Khong;
    }
}

// Những gì chỉ có hiệu lực trong ngày. Lưu vào trang-thai.ini để mở lại phần mềm vẫn nhớ.
class TrangThai
{
    const string Mau = "dd/MM/yyyy HH:mm";
    static readonly LoaiBao[] CacLoai = { LoaiBao.Truoc60, LoaiBao.Truoc30, LoaiBao.HetGio };

    // RiengHomNay: ngày và giờ tan làm riêng. KhongNhac: ngày được chọn không nhắc.
    public DateTime RiengHomNay, KhongNhac;
    // Theo LoaiBao: giờ tan làm của lần nhắc đã bấm TẮT.
    public readonly DateTime[] DaTat = new DateTime[4];

    public static TrangThai Doc(string[] cacDong)
    {
        var tt = new TrangThai();
        foreach (string dong in cacDong)
        {
            string[] phan = dong.Split(new[] { '=' }, 2);
            DateTime g;
            if (phan.Length < 2 || !DateTime.TryParseExact(phan[1].Trim(), Mau, CultureInfo.InvariantCulture, DateTimeStyles.None, out g)) continue;
            if (phan[0] == "HomNay") tt.RiengHomNay = g;
            else if (phan[0] == "KhongNhac") tt.KhongNhac = g;
            else foreach (LoaiBao loai in CacLoai) if (phan[0] == "DaTat" + loai) tt.DaTat[(int)loai] = g;
        }
        return tt;
    }

    public string[] Ghi()
    {
        var kq = new List<string> { Dong("HomNay", RiengHomNay), Dong("KhongNhac", KhongNhac) };
        foreach (LoaiBao loai in CacLoai) kq.Add(Dong("DaTat" + loai, DaTat[(int)loai]));
        return kq.ToArray();
    }

    static string Dong(string ten, DateTime g) { return ten + "=" + g.ToString(Mau, CultureInfo.InvariantCulture); }
}

// Mỗi loại báo chỉ kích hoạt một lần cho mỗi giờ tan làm; đổi giờ thì được báo lại theo giờ mới.
class BoNhac
{
    readonly TrangThai tt;
    readonly DateTime[] daBao = new DateTime[4]; // theo LoaiBao: giờ tan làm của lần đã báo
    DateTime? nhacLai;

    public LichLam Lich;

    public BoNhac(LichLam lich, TrangThai tt) { Lich = lich; this.tt = tt; }

    public LoaiBao Kiem(DateTime gio)
    {
        TimeSpan? tan = Lich.GioTan(gio, tt);
        DateTime moc = gio.Date + (tan ?? TimeSpan.Zero);
        if (tan == null || moc != daBao[(int)LoaiBao.HetGio]) nhacLai = null; // qua ngày, đổi giờ hoặc chọn không nhắc
        if (nhacLai != null && gio >= nhacLai) { nhacLai = null; return LoaiBao.HetGio; }

        LoaiBao loai = Lich.Xet(gio, tt);
        if (loai == LoaiBao.Khong || daBao[(int)loai] == moc || tt.DaTat[(int)loai] == moc) return LoaiBao.Khong;
        daBao[(int)loai] = moc;
        return loai;
    }

    public void DaTat(LoaiBao loai) { tt.DaTat[(int)loai] = daBao[(int)loai]; }

    public void HoanLai(DateTime gio) { nhacLai = gio.AddMinutes(10); }
}
