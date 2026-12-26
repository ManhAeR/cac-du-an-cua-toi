using System;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[Flags]
enum Man { Khong = 0, LinhVat = 1, DongChu = 2, PhaoHoa = 4 }

enum TamTrang { BuonNgu, DoiBung, BinhThuong, HaoHung, PhanKhich }

// Phần giải trí. Chon() là chỗ duy nhất quyết định lúc này hiện gì, nên các phần không giẫm lên nhau hay lên cửa sổ nhắc.
class GiaiTri
{
    public const int MsDongChu = 15000, MsPhaoHoa = 6000;

    readonly TrangThai tt;
    readonly Action luu;
    CuaSoLinhVat linhVat;
    CuaSoDongChu dongChu;
    CuaSoPhaoHoa phaoHoa;
    ulong hetPhaoHoa;
    bool hong;
    DateTime homNay;
    Rectangle manHinh;

    public GiaiTri(TrangThai tt, Action luu) { this.tt = tt; this.luu = luu; }

    // ---------- Luật ----------

    // Ưu tiên: cửa sổ nhắc, pháo hoa, dòng chữ, linh vật. Linh vật vẫn đứng đó khi có dòng chữ nhưng không nói.
    public static Man Chon(DateTime gio, LichLam lich, TrangThai tt, bool dangNhac, bool toanManHinh, bool dangBanPhao)
    {
        if (dangNhac || toanManHinh) return Man.Khong;
        if (dangBanPhao && lich.PhaoHoa) return Man.PhaoHoa;
        DateTime? tan = lich.GioTan(gio, tt);
        if (tan == null || gio >= tan) return Man.Khong;
        Man kq = Man.Khong;
        if (lich.LinhVat && tt.AnLinhVat != lich.NgayCa(gio, tt)) kq |= Man.LinhVat;
        if (lich.DongChu && SoTieng(tan.Value - gio) > 0) kq |= Man.DongChu;
        return kq;
    }

    // Vừa chạm mốc còn 5, 4, 3 hay 2 tiếng thì trả về số tiếng, ngoài ra là 0. Không có mốc 1 tiếng vì lúc đó cửa sổ nhắc hiện.
    static int SoTieng(TimeSpan con)
    {
        int tieng = (int)Math.Ceiling(con.TotalHours);
        return tieng >= 2 && tieng <= 5 && TimeSpan.FromHours(tieng) - con < TimeSpan.FromMilliseconds(MsDongChu) ? tieng : 0;
    }

    public static TamTrang Xet(DateTime gio, TimeSpan con)
    {
        if (con <= TimeSpan.FromMinutes(30)) return TamTrang.PhanKhich;
        if (con <= TimeSpan.FromHours(2)) return TamTrang.HaoHung;
        if (gio.Hour == 11 || gio.Hour == 12) return TamTrang.DoiBung;
        return con > TimeSpan.FromHours(6) ? TamTrang.BuonNgu : TamTrang.BinhThuong;
    }

    // Kéo vị trí về trong vùng nhìn thấy, phòng khi đổi độ phân giải hay rút màn hình phụ.
    public static Point Kep(Point p, Size co, Rectangle vung)
    {
        return new Point(Math.Max(vung.Left, Math.Min(p.X, vung.Right - co.Width)), Math.Max(vung.Top, Math.Min(p.Y, vung.Bottom - co.Height)));
    }

    // ---------- Điều khiển ----------

    public void AnMung() { hetPhaoHoa = DongHo.Tick() + MsPhaoHoa; }

    // Gọi mỗi 0,5 giây. Không vẽ được (thiếu bộ nhớ, trình điều khiển lỗi) thì nghỉ tới lần mở sau, không được làm hỏng phần nhắc.
    public void Nhip(DateTime gio, LichLam lich, bool dangNhac)
    {
        if (hong) return;
        try { CapNhat(gio, lich, dangNhac); }
        catch (Exception) { hong = true; An(); }
    }

    void CapNhat(DateTime gio, LichLam lich, bool dangNhac)
    {
        homNay = lich.NgayCa(gio, tt);
        if (manHinh != Screen.PrimaryScreen.WorkingArea) An(); // vừa đổi độ phân giải hay cắm rút màn hình: dựng lại theo cỡ mới
        manHinh = Screen.PrimaryScreen.WorkingArea;
        // Pháo hoa phủ kín màn hình nên Windows cũng báo là toàn màn hình; đang bắn thì bỏ qua, nếu không nó tự ẩn rồi hiện liên tục.
        Man m = Chon(gio, lich, tt, dangNhac, phaoHoa == null && ToanManHinh(), DongHo.Tick() < hetPhaoHoa);
        TimeSpan con = (lich.GioTan(gio, tt) ?? gio) - gio;
        Hien(ref phaoHoa, (m & Man.PhaoHoa) != 0, () => new CuaSoPhaoHoa());
        Hien(ref dongChu, (m & Man.DongChu) != 0, () => new CuaSoDongChu(SoTieng(con)));
        Hien(ref linhVat, (m & Man.LinhVat) != 0, () => new CuaSoLinhVat(tt.ViTri, DaKeo, AnHomNay));
        if (linhVat != null) linhVat.CapNhat(gio, con, dongChu != null);
    }

    public void An()
    {
        Hien(ref phaoHoa, false, null);
        Hien(ref dongChu, false, null);
        Hien(ref linhVat, false, null);
    }

    static void Hien<T>(ref T c, bool can, Func<T> tao) where T : CuaSoNoi
    {
        if (can == (c != null)) return;
        if (can) { c = tao(); c.Show(); }
        else { c.Dispose(); c = null; }
    }

    void DaKeo(Point p) { tt.ViTri = p; luu(); }

    void AnHomNay() { tt.AnLinhVat = homNay; luu(); }

    [DllImport("shell32.dll")]
    static extern int SHQueryUserNotificationState(out int trangThai);

    // Windows báo đang xem phim, chơi game hay trình chiếu toàn màn hình (2, 3, 4)
    static bool ToanManHinh()
    {
        int t;
        return SHQueryUserNotificationState(out t) == 0 && t >= 2 && t <= 4;
    }
}

// Cửa sổ không khung, nền trong suốt từng điểm ảnh, luôn nổi và không cướp bàn phím. Lớp con vẽ lên G rồi gọi Day().
class CuaSoNoi : CuaSoPhu
{
    [StructLayout(LayoutKind.Sequential)]
    struct Diem { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    struct Tron { public byte Kieu, Co, DoDam, DinhDang; }

    [StructLayout(LayoutKind.Sequential)]
    struct DauAnh
    {
        public int Co, Rong, Cao;
        public short Lop, Bit;
        public int Nen, CoAnh, X, Y, Mau, MauChinh;
    }

    [DllImport("gdi32.dll", SetLastError = true)]
    static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)]
    static extern IntPtr CreateDIBSection(IntPtr dc, ref DauAnh dau, uint kieu, out IntPtr diemAnh, IntPtr file, uint cho);
    [DllImport("gdi32.dll")]
    static extern IntPtr SelectObject(IntPtr dc, IntPtr vat);
    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr vat);
    [DllImport("gdi32.dll")]
    static extern bool DeleteDC(IntPtr dc);
    [DllImport("user32.dll")]
    static extern bool UpdateLayeredWindow(IntPtr cuaSo, IntPtr dcDich, IntPtr viTri, ref Diem co, IntPtr dcNguon, ref Diem goc, int mau, ref Tron tron, int kieu);

    IntPtr dc, anhGdi, anhCu;
    readonly Bitmap anh;
    protected readonly Graphics G;
    protected readonly int Rong, Cao; // kích thước vẽ, tính ở màn hình 100%

    protected CuaSoNoi(Rectangle o, bool xuyenQua) : base(o, xuyenQua)
    {
        Text = ThongTin.Ten + " - giải trí";

        var dau = new DauAnh { Co = 40, Rong = o.Width, Cao = -o.Height, Lop = 1, Bit = 32 };
        IntPtr diemAnh;
        dc = CreateCompatibleDC(IntPtr.Zero);
        anhGdi = CreateDIBSection(dc, ref dau, 0, out diemAnh, IntPtr.Zero, 0);
        if (anhGdi == IntPtr.Zero) throw new Win32Exception();
        anhCu = SelectObject(dc, anhGdi);
        anh = new Bitmap(o.Width, o.Height, o.Width * 4, PixelFormat.Format32bppPArgb, diemAnh); // chung vùng nhớ với anhGdi nên không phải chép
        G = Graphics.FromImage(anh);
        G.SmoothingMode = SmoothingMode.AntiAlias;
        G.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        G.ScaleTransform(Hinh.TiLe, Hinh.TiLe);
        Rong = (int)(o.Width / Hinh.TiLe);
        Cao = (int)(o.Height / Hinh.TiLe);
    }

    protected void Day()
    {
        G.Flush(FlushIntention.Sync);
        var co = new Diem { X = anh.Width, Y = anh.Height };
        var goc = new Diem();
        var tron = new Tron { DoDam = 255, DinhDang = 1 }; // AC_SRC_ALPHA
        UpdateLayeredWindow(Handle, IntPtr.Zero, IntPtr.Zero, ref co, dc, ref goc, 0, ref tron, 2); // ULW_ALPHA
    }

    protected static readonly StringFormat Giua = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };

    // Chỉ GiaiTri được đóng (bằng Dispose). Lỡ bấm Alt+F4 thì bỏ qua.
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        e.Cancel = e.CloseReason != CloseReason.WindowsShutDown;
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (dc == IntPtr.Zero) return;
        if (disposing && G != null) { G.Dispose(); anh.Dispose(); }
        if (anhGdi != IntPtr.Zero) { SelectObject(dc, anhCu); DeleteObject(anhGdi); }
        DeleteDC(dc);
        dc = anhGdi = IntPtr.Zero;
    }
}

// Cửa sổ có hình chuyển động: tự vẽ lại khoảng 30 lần mỗi giây trong thời gian ngắn.
abstract class CuaSoDong : CuaSoNoi
{
    readonly Timer nhip = new Timer { Interval = 33 };
    readonly ulong batDau = DongHo.Tick();

    protected CuaSoDong(Rectangle o) : base(o, true)
    {
        nhip.Tick += delegate { VeLai(); };
        Shown += delegate { nhip.Start(); VeLai(); };
    }

    void VeLai()
    {
        try
        {
            G.Clear(Color.Transparent);
            Ve((DongHo.Tick() - batDau) / 1000f);
            Day();
        }
        catch (Exception) { nhip.Dispose(); Hide(); } // chạy ngoài khối try của GiaiTri.Nhip nên phải tự chặn
    }

    protected abstract void Ve(float giay);

    protected override void Dispose(bool disposing)
    {
        if (disposing) nhip.Dispose();
        base.Dispose(disposing);
    }
}

// Hình linh vật, tâm ở gốc tọa độ, cao khoảng 90. Dùng chung cho góc màn hình, cửa sổ nhắc, cửa sổ Ngày nghỉ lễ và Giới thiệu.
static class NguoiLinhVat
{
    static readonly Color Vien1 = Color.FromArgb(59, 130, 246);
    public static readonly Color Vien2 = Color.FromArgb(139, 92, 246), Muc = Color.FromArgb(31, 41, 55);

    public static void Ve(Graphics G, TamTrang tam, ulong nhip)
    {
        using (var but = new Pen(Muc, 3.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round })
        using (var mau = new LinearGradientBrush(new Rectangle(-50, -50, 100, 100), Vien1, Vien2, 45f))
        {
            // chân, tay, hai quả chuông
            G.DrawLine(but, -18, 34, -23, 45);
            G.DrawLine(but, 18, 34, 23, 45);
            int tay = tam == TamTrang.PhanKhich ? -22 : tam == TamTrang.HaoHung ? -8 : 16;
            G.DrawLine(but, -38, 6, -52, tay);
            G.DrawLine(but, 38, 6, 52, tay);
            G.FillEllipse(mau, -40, -44, 26, 24);
            G.FillEllipse(mau, 14, -44, 26, 24);
            G.FillEllipse(mau, -40, -40, 80, 80);
            G.FillEllipse(Brushes.White, -32, -32, 64, 64);
        }
        VeMat(G, tam, nhip);
    }

    static void VeMat(Graphics G, TamTrang tam, ulong nhip)
    {
        using (var but = new Pen(Muc, 3) { StartCap = LineCap.Round, EndCap = LineCap.Round })
        using (var muc = new SolidBrush(Muc))
        using (var hong = new SolidBrush(Color.FromArgb(120, 251, 113, 133)))
        using (var luoi = new SolidBrush(Color.FromArgb(244, 63, 94)))
        {
            G.FillEllipse(hong, -27, 2, 11, 7);
            G.FillEllipse(hong, 16, 2, 11, 7);
            foreach (int x in new[] { -12, 12 })
            {
                if (tam == TamTrang.BuonNgu) G.DrawArc(but, x - 5, -10, 10, 8, 20, 140);        // nhắm
                else if (tam == TamTrang.PhanKhich) G.DrawArc(but, x - 5, -8, 10, 10, 200, 140); // híp vì cười
                else if (nhip % 8 == 0) G.DrawLine(but, x - 4, -5, x + 4, -5);                   // chớp mắt
                else G.FillEllipse(muc, x - 4, -10, 8, 10);
            }
            if (tam == TamTrang.BuonNgu)
            {
                G.DrawEllipse(but, -3, 10, 6, 6);
                using (var chu = new Font("Segoe UI", 15, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var tim = new SolidBrush(Vien2)) G.DrawString(nhip % 4 < 2 ? "z" : "zZ", chu, tim, 42, -58);
            }
            else if (tam == TamTrang.BinhThuong) G.DrawArc(but, -10, 0, 20, 16, 20, 140);
            else
            {
                G.FillPie(muc, -12, -2, 24, 26, 0, 180); // cười há miệng
                if (tam == TamTrang.DoiBung) G.FillEllipse(luoi, 0, 13, 10, 14); // thè lưỡi
                else G.FillEllipse(luoi, -6, 16, 12, 6);
            }
        }
    }
}

// Đồng hồ có mặt cười đứng ở góc màn hình, dưới chân là đồng hồ đếm ngược.
class CuaSoLinhVat : CuaSoNoi
{
    const int RongVe = 190, CaoVe = 200, PhutMoiCau = 10, GiayNoi = 10;

    static readonly string[][] CacCau =
    {
        new[] { "Sáng rồi à... cho ngủ thêm 5 phút!", "Cà phê đâu, cà phê đâu?", "Mắt mở rồi, não thì chưa.", "Làm từ từ, đừng vội." }, // BuonNgu
        new[] { "Đói quá, trưa nay ăn gì?", "Nghe mùi cơm rồi đó!", "Ăn no rồi tính tiếp.", "Nghỉ trưa một chút nhé!" },               // DoiBung
        new[] { "Đứng dậy vươn vai nào!", "Uống nước chưa bạn ơi?", "Nhìn ra xa cho đỡ mỏi mắt.", "Bạn đang làm tốt lắm!" },            // BinhThuong
        new[] { "Cố lên, sắp được về!", "Chiều rồi, vui lên nào!", "Tối nay ăn gì ngon nhỉ?", "Sắp tới giờ G rồi!" },                    // HaoHung
        new[] { "Nhớ lưu file nhé!", "Dọn bàn dần thôi!", "Sắp về rồi, sắp về rồi!", "Đếm ngược thôi nào!" }                             // PhanKhich
    };

    readonly Action<Point> daKeo;
    readonly MenuBo menu = new MenuBo();
    readonly ulong hienTu = DongHo.Tick();
    Point batDauKeo, goc;
    bool dangKeo;

    public CuaSoLinhVat(Point? viTri, Action<Point> daKeo, Action an) : base(Khung(viTri), false)
    {
        this.daKeo = daKeo;
        menu.Items.Add("Ẩn hôm nay", null, delegate { an(); });
    }

    static Rectangle Khung(Point? viTri)
    {
        var co = new Size(Hinh.TheoManHinh(RongVe), Hinh.TheoManHinh(CaoVe));
        Rectangle vung = Screen.PrimaryScreen.WorkingArea;
        Point p = viTri ?? new Point(vung.Right - co.Width - Hinh.TheoManHinh(12), vung.Bottom - co.Height - Hinh.TheoManHinh(12));
        return new Rectangle(TrongManHinh(p, co), co);
    }

    static Point TrongManHinh(Point p, Size co) { return GiaiTri.Kep(p, co, Screen.GetWorkingArea(new Rectangle(p, co))); }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        dangKeo = true;
        batDauKeo = Cursor.Position;
        goc = Location;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (dangKeo && e.Button != MouseButtons.Left) ThaKeo(); // đã thả ở nơi khác, ví dụ màn hình khóa
        if (dangKeo) Location = new Point(goc.X + Cursor.Position.X - batDauKeo.X, goc.Y + Cursor.Position.Y - batDauKeo.Y);
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Right)
        {
            Activate(); // có vậy menu mới tự đóng khi bấm ra chỗ khác
            menu.Show(Cursor.Position);
        }
        if (e.Button == MouseButtons.Left && dangKeo) ThaKeo();
    }

    void ThaKeo()
    {
        dangKeo = false;
        Location = TrongManHinh(Location, Size);
        if (Location != goc) daKeo(Location);
    }

    // Gọi mỗi 0,5 giây
    public void CapNhat(DateTime gio, TimeSpan con, bool imLang)
    {
        if (!dangKeo)
        {
            Point p = TrongManHinh(Location, Size);
            if (p != Location) Location = p;
        }
        ulong tick = DongHo.Tick();
        TamTrang tam = GiaiTri.Xet(gio, con);
        bool noi = gio.Minute % PhutMoiCau == 0 && gio.Second < GiayNoi || tick - hienTu < GiayNoi * 1000;
        G.Clear(Color.Transparent);
        if (noi && !imLang) VeCau(CacCau[(int)tam][(gio.Hour * 60 + gio.Minute) / PhutMoiCau % 4]);
        VeNguoi(tam, tick / 500);
        VeDemNguoc(con);
        Day();
    }

    void VeCau(string cau)
    {
        var o = new RectangleF(4, 3, RongVe - 8, 44);
        using (GraphicsPath p = NetVe.BoGoc(o, 12))
        using (var but = new Pen(NguoiLinhVat.Vien2, 1.5f))
        using (var chu = new Font("Segoe UI", 13, FontStyle.Regular, GraphicsUnit.Pixel))
        using (var muc = new SolidBrush(NguoiLinhVat.Muc))
        {
            G.FillPath(Brushes.White, p);
            G.DrawPath(but, p);
            // đuôi bong bóng
            G.FillPolygon(Brushes.White, new[] { new PointF(88, 45), new PointF(102, 45), new PointF(95, 55) });
            G.DrawLines(but, new[] { new PointF(88, 47), new PointF(95, 55), new PointF(102, 47) });
            G.DrawString(cau, chu, muc, RectangleF.Inflate(o, -6, -3), Giua);
        }
    }

    void VeNguoi(TamTrang tam, ulong nhip)
    {
        GraphicsState cu = G.Save();
        G.TranslateTransform(95, 112 + (nhip % 2 == 0 ? 0 : tam == TamTrang.PhanKhich ? -5 : -1)); // nhún; sắp về thì nhảy
        NguoiLinhVat.Ve(G, tam, nhip);
        G.Restore(cu);
    }

    // Đầu ngày của ca đêm còn hơn 24 tiếng, "hh" sẽ bỏ mất phần ngày
    public static string DemNguoc(TimeSpan con) { return ((int)con.TotalHours).ToString("00") + con.ToString(@"\:mm\:ss"); }

    void VeDemNguoc(TimeSpan con)
    {
        var o = new RectangleF(42, 166, 106, 28);
        NetVe.To(G, o, 13.5f, Color.FromArgb(225, NguoiLinhVat.Muc));
        using (var chu = new Font("Segoe UI", 17, FontStyle.Bold, GraphicsUnit.Pixel))
            G.DrawString(DemNguoc(con), chu, Brushes.White, o, Giua);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) menu.Dispose();
        base.Dispose(disposing);
    }
}

// Câu vui chạy ngang mép trên màn hình chính.
class CuaSoDongChu : CuaSoDong
{
    static readonly string[] CacCau =
    {
        "Còn 2 tiếng nữa thôi, về đích tới nơi rồi!",
        "Còn 3 tiếng nữa, đứng dậy đi lại một chút nào!",
        "Còn 4 tiếng nữa, uống nước đi bạn ơi!",
        "Còn 5 tiếng nữa, nghỉ trưa cho khỏe rồi làm tiếp nhé!"
    };

    readonly string cau;
    readonly Font chu = new Font("Segoe UI", 20, FontStyle.Bold, GraphicsUnit.Pixel);
    readonly float rongCau;

    public CuaSoDongChu(int tieng) : base(Khung())
    {
        cau = CacCau[tieng - 2];
        rongCau = G.MeasureString(cau, chu).Width + 40;
    }

    static Rectangle Khung()
    {
        Rectangle vung = Screen.PrimaryScreen.WorkingArea;
        return new Rectangle(vung.X, vung.Y + Hinh.TheoManHinh(8), vung.Width, Hinh.TheoManHinh(44));
    }

    protected override void Ve(float giay)
    {
        // chạy xong sớm hơn lúc cửa sổ đóng một chút để không bị cắt ngang
        float x = Rong - (Rong + rongCau) * giay / (GiaiTri.MsDongChu / 1000f - 1);
        if (x < -rongCau) return;
        var o = new RectangleF(x, 2, rongCau, 40);
        using (GraphicsPath p = NetVe.BoGoc(o, 19))
        using (var nen = new LinearGradientBrush(RectangleF.Inflate(o, 1, 1), Color.FromArgb(37, 99, 235), Color.FromArgb(124, 58, 237), 0f))
        {
            G.FillPath(nen, p);
            G.DrawString(cau, chu, Brushes.White, o, Giua);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) chu.Dispose();
        base.Dispose(disposing);
    }
}

// Pháo hoa, giấy màu và câu chúc trên màn hình chính. Không chớp sáng toàn màn hình.
class CuaSoPhaoHoa : CuaSoDong
{
    const int SoTia = 36, SoGiay = 90;
    const float Dai = GiaiTri.MsPhaoHoa / 1000f;

    static readonly Color[] CacMau =
    {
        Color.FromArgb(244, 63, 94), Color.FromArgb(245, 158, 11), Color.FromArgb(34, 197, 94),
        Color.FromArgb(59, 130, 246), Color.FromArgb(168, 85, 247), Color.FromArgb(236, 72, 153)
    };

    struct Bong { public float Luc, X, Y, Manh; public Color Mau; }
    struct Giay { public float X, Roi, Lac, Pha; public Color Mau; }

    readonly Bong[] cacBong = new Bong[14];
    readonly Giay[] cacGiay = new Giay[SoGiay];

    public CuaSoPhaoHoa() : base(Screen.PrimaryScreen.Bounds)
    {
        var r = new Random();
        for (int i = 0; i < cacBong.Length; i++)
            cacBong[i] = new Bong
            {
                Luc = i * 0.32f,
                X = Rong * (0.12f + 0.76f * (float)r.NextDouble()),
                Y = Cao * (0.12f + 0.38f * (float)r.NextDouble()),
                Manh = 200 + r.Next(140),
                Mau = CacMau[r.Next(CacMau.Length)]
            };
        for (int i = 0; i < SoGiay; i++)
            cacGiay[i] = new Giay { X = Rong * (float)r.NextDouble(), Roi = 160 + r.Next(220), Lac = 10 + r.Next(30), Pha = (float)r.NextDouble() * 6, Mau = CacMau[r.Next(CacMau.Length)] };
    }

    protected override void Ve(float t)
    {
        float mo = Math.Max(0, Math.Min(1, (Dai - 0.3f - t) / 0.7f)); // mờ dần ở cuối
        foreach (Giay g in cacGiay) VeGiay(g, t, mo);
        foreach (Bong b in cacBong) VeBong(b, t - b.Luc, mo);
        VeChuc(Math.Min(1, t / 0.4f) * mo);
    }

    void VeBong(Bong b, float t, float mo)
    {
        const float song = 1.6f;
        if (t < 0 || t >= song) return;
        float con = 1 - t / song, dau = Xa(b.Manh, t), duoi = Xa(b.Manh, Math.Max(0, t - 0.12f)), roi = 60 * t * t;
        using (var but = new Pen(Color.FromArgb((int)(255 * mo * Math.Min(1, 2 * con)), b.Mau), 2 + 5 * con) { StartCap = LineCap.Round, EndCap = LineCap.Round })
            for (int i = 0; i < SoTia; i++)
            {
                double goc = Math.PI * 2 * i / SoTia;
                float vong = i % 2 == 0 ? 1 : 0.6f, c = vong * (float)Math.Cos(goc), s = vong * (float)Math.Sin(goc); // hai vòng tia
                G.DrawLine(but, b.X + duoi * c, b.Y + duoi * s + roi, b.X + dau * c + 0.1f, b.Y + dau * s + roi); // 0.1: nét dài bằng 0 thì GDI+ không vẽ
            }
    }

    static float Xa(float manh, float t) { return manh * (1 - (float)Math.Exp(-2.5 * t)); }

    void VeGiay(Giay g, float t, float mo)
    {
        float y = g.Roi * t - 20;
        if (y > Cao) return;
        GraphicsState cu = G.Save();
        G.TranslateTransform(g.X + g.Lac * (float)Math.Sin(2 * t + g.Pha), y);
        G.RotateTransform((g.Pha * 60 + 150 * t) % 360);
        using (var mau = new SolidBrush(Color.FromArgb((int)(230 * mo), g.Mau))) G.FillRectangle(mau, -8, -4, 16, 8);
        G.Restore(cu);
    }

    // Chữ vàng cam, viền đỏ đậm, ngoài cùng viền trắng: nổi trên cả nền sáng lẫn nền tối.
    void VeChuc(float ro)
    {
        int a = (int)(255 * ro);
        using (var p = new GraphicsPath())
        using (FontFamily ho = PhongChuc())
        {
            float co = Math.Min(120, Rong / 14f);
            p.AddString("HẾT GIỜ RỒI, VỀ THÔI!", ho, (int)FontStyle.Bold, co, new RectangleF(0, Cao * 0.55f, Rong, co * 1.6f), Giua);
            RectangleF khung = p.GetBounds();
            khung.Inflate(0, 1); // dải màu trùm hết mép chữ
            using (var trang = new Pen(Color.FromArgb(a, Color.White), co * 0.28f) { LineJoin = LineJoin.Round })
            using (var dam = new Pen(Color.FromArgb(a, 150, 10, 40), co * 0.15f) { LineJoin = LineJoin.Round })
            using (var mau = new LinearGradientBrush(khung, Color.FromArgb(a, 255, 238, 88), Color.FromArgb(a, 255, 120, 0), 90f))
            {
                G.DrawPath(trang, p);
                G.DrawPath(dam, p);
                G.FillPath(mau, p);
            }
        }
    }

    // Phông dày nhất có đủ dấu tiếng Việt; máy thiếu thì dùng Segoe UI đậm.
    static FontFamily PhongChuc()
    {
        try { return new FontFamily("Segoe UI Black"); }
        catch (ArgumentException) { return new FontFamily("Segoe UI"); }
    }
}
