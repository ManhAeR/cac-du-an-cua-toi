using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Media;
using System.Windows.Forms;

// Cửa sổ phủ: không khung, luôn nổi, không cướp bàn phím và không hiện ở thanh tác vụ.
class CuaSoPhu : Form
{
    readonly bool xuyen;

    // o: khung thật trên màn hình; xuyenQua: chuột bấm xuyên qua được
    protected CuaSoPhu(Rectangle o, bool xuyenQua)
    {
        xuyen = xuyenQua;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        Bounds = o;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams p = base.CreateParams;
            // TOPMOST | TOOLWINDOW | LAYERED | NOACTIVATE, thêm TRANSPARENT nếu cho bấm xuyên qua
            p.ExStyle |= 0x8 | 0x80 | 0x80000 | 0x8000000 | (xuyen ? 0x20 : 0);
            return p;
        }
    }
}

// Viền đỏ quanh một màn hình; chuột bấm xuyên qua được.
class VienDo : CuaSoPhu
{
    const int Day = 14;
    // Không dùng 1.0: WinForms bỏ qua giá trị đó với cửa sổ LAYERED nên viền sẽ không nháy.
    const double Ro = 0.99, Mo = 0.1;

    public VienDo(Rectangle manHinh) : base(manHinh, true)
    {
        BackColor = Color.Red;
        var vung = new Region(new Rectangle(Point.Empty, manHinh.Size));
        vung.Exclude(new Rectangle(Day, Day, manHinh.Width - 2 * Day, manHinh.Height - 2 * Day));
        Region = vung;
        Opacity = Ro;
    }

    public void Nhay(bool sang) { Opacity = sang ? Ro : Mo; }
}

// Cửa sổ thông báo có nút TẮT, chỉ bấm được sau khi đếm ngược xong. Hiện lên nhưng không cướp bàn phím của việc đang làm.
class CuaSoBao : CuaSoVua
{
    const int Day = 10, Rong = 540;

    readonly bool coHoan;
    readonly DongGio gio;
    readonly NutBam tat, hoan;
    Color vien = Color.Red;
    bool tuCatGoc;

    public bool HoanLai { get; private set; }

    public CuaSoBao(string tieuDe, string slogan, bool coHoan) : base(ThongTin.Ten, Rong, 396, Day)
    {
        FormBorderStyle = FormBorderStyle.None;
        DoubleBuffered = true;

        gio = Them(new DongGio(), 10, 14, Rong - 20, 38);
        Them(new Label
        {
            Text = tieuDe,
            Font = new Font("Segoe UI", 20, FontStyle.Bold),
            ForeColor = Color.FromArgb(192, 0, 0),
            TextAlign = ContentAlignment.MiddleCenter
        }, 10, 52, Rong - 20, 44);
        Them(new LinhVatNoi(slogan, coHoan ? TamTrang.PhanKhich : TamTrang.HaoHung), 0, 100, Rong, 150);
        tat = Them(new NutBam(Mau.Do, Mau.DoDam, Color.White) { Enabled = false, Font = new Font("Segoe UI", 16, FontStyle.Bold) }, (Rong - 210) / 2, 260, 210, 54);
        tat.Click += delegate { Close(); };
        CancelButton = tat;
        hoan = Them(NutBam.Thuong("Nhắc lại sau 10 phút"), (Rong - 180) / 2, 324, 180, 38);
        hoan.Font = new Font("Segoe UI", 10);
        hoan.Visible = false; // hiện cùng lúc với nút TẮT
        hoan.Click += delegate { HoanLai = true; Close(); };
        this.coHoan = coHoan;
        Them(new DongPhienBan("Phiên bản ", 1) { Font = new Font("Segoe UI", 9), ForeColor = Mau.ChuPhu }, 12, 370, Rong - 24, 20);
        // Chặn cả Alt+F4 và lệnh đóng từ thanh tác vụ khi còn đếm ngược; tắt máy hay đăng xuất Windows thì vẫn đóng được.
        FormClosing += (s, e) => e.Cancel = !tat.Enabled && e.CloseReason != CloseReason.WindowsShutDown;
        ResumeLayout();
    }

    public void Nhay(bool sang)
    {
        vien = sang ? Color.Red : Color.FromArgb(250, 225, 225);
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        float t = NetVe.TiLe(this);
        g.Clear(vien);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        NetVe.To(g, new RectangleF(Day * t, Day * t, Width - 2 * Day * t, Height - 2 * Day * t), 12 * t, Color.White);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        tuCatGoc = !NetVe.BoGocCuaSo(Handle); // Windows 10
        CatGoc();
    }

    protected override void OnSizeChanged(EventArgs e)
    {
        base.OnSizeChanged(e);
        CatGoc();
    }

    void CatGoc()
    {
        if (!tuCatGoc) return;
        using (GraphicsPath p = NetVe.BoGoc(ClientRectangle, 14 * NetVe.TiLe(this))) Region = new Region(p);
    }

    // Không có thanh tiêu đề nên cho kéo cửa sổ bằng viền và chỗ trống.
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0xA3) return; // WM_NCLBUTTONDBLCLK: bấm đúp thanh tiêu đề là phóng to
        base.WndProc(ref m);
        if (m.Msg == 0x84 && (int)m.Result == 1) m.Result = (IntPtr)2; // WM_NCHITTEST: HTCLIENT -> HTCAPTION
    }

    public void CapNhat(DateTime g, int giayConKhoa)
    {
        gio.Dat(g);
        if (tat.Enabled) return;
        if (giayConKhoa > 0) { tat.Text = giayConKhoa + "s"; return; }
        tat.Text = "TẮT";
        tat.Enabled = true;
        hoan.Visible = coHoan;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get { CreateParams p = base.CreateParams; p.ExStyle |= 0x8; return p; } // TOPMOST
    }
}

// Vẽ một dòng gồm nhiều đoạn, cứ một đoạn thường lại một đoạn in đậm. Tự vẽ vì Label không trộn được chữ thường với chữ đậm.
static class ChuTron
{
    const TextFormatFlags Kieu = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;

    public static int Rong(Graphics g, string s, Font f) { return TextRenderer.MeasureText(g, s, f, new Size(int.MaxValue, int.MaxValue), Kieu).Width; }

    // canh: 0 là canh trái, 0.5 là giữa, 1 là phải
    public static void Ve(Graphics g, string[] cacDoan, Control c, float canh)
    {
        using (var dam = new Font(c.Font, FontStyle.Bold))
        {
            var rong = new int[cacDoan.Length];
            int tong = 0;
            for (int i = 0; i < rong.Length; i++) tong += rong[i] = Rong(g, cacDoan[i], i % 2 == 1 ? dam : c.Font);
            int x = (int)((c.Width - tong) * canh);
            for (int i = 0; i < rong.Length; x += rong[i++])
                TextRenderer.DrawText(g, cacDoan[i], i % 2 == 1 ? dam : c.Font, new Point(x, (c.Height - c.Font.Height) / 2), c.ForeColor, Kieu);
        }
    }
}

// Dòng giờ trên cùng cửa sổ nhắc, phần giờ in đậm.
class DongGio : Control
{
    readonly string[] cacDoan = { "Cấp báo cấp báo bây giờ đã là ", "", " rồi" };

    public DongGio()
    {
        Font = new Font("Segoe UI", 16);
        ForeColor = Color.Black;
        TabStop = false;
        DoubleBuffered = true;
    }

    public void Dat(DateTime g)
    {
        cacDoan[1] = g.ToString("HH:mm:ss");
        Text = AccessibleName = string.Concat(cacDoan);
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e) { ChuTron.Ve(e.Graphics, cacDoan, this, 0.5f); }
}

// Một dòng phiên bản và bản quyền, số phiên bản và tên tác giả in đậm. Dùng ở cửa sổ nhắc và cửa sổ Giới thiệu.
class DongPhienBan : Control
{
    readonly string[] cacDoan;
    readonly float canh;

    public DongPhienBan(string dau, float canh)
    {
        cacDoan = new[] { dau, CapNhat.PhienBan, " - " + ThongTin.NamBanQuyen, ThongTin.TacGia, "." };
        this.canh = canh;
        TabStop = false;
        Text = AccessibleName = string.Concat(cacDoan);
    }

    protected override void OnPaint(PaintEventArgs e) { ChuTron.Ve(e.Graphics, cacDoan, this, canh); }
}

// Một lần báo: viền nháy, cửa sổ và âm thanh, đến khi bấm TẮT hoặc hết hạn.
class BaoDong
{
    const ulong TuAn = 60 * 1000;

    readonly List<VienDo> vien = new List<VienDo>();
    readonly CuaSoBao cuaSo;
    readonly bool lienTuc, coChuong;
    readonly ulong batDau = DongHo.Tick();
    SoundPlayer chuong;
    bool sang = true;
    Rectangle[] manHinh;

    public readonly LoaiBao Loai;
    public bool DaTat { get; private set; }
    public bool HoanLai { get { return cuaSo.HoanLai; } }

    public BaoDong(LoaiBao loai, string tieuDe, string slogan, bool coChuong, DateTime gio)
    {
        Loai = loai;
        lienTuc = loai == LoaiBao.HetGio;
        this.coChuong = coChuong;
        DatVien();
        cuaSo = new CuaSoBao(tieuDe, slogan, lienTuc);
        cuaSo.CapNhat(gio, GiayKhoa(loai));
        cuaSo.FormClosed += delegate { Tat(); };
        cuaSo.Show();

        if (!coChuong) return;
        if (!lienTuc) { SystemSounds.Exclamation.Play(); return; }
        try
        {
            chuong = new SoundPlayer(Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"Media\Alarm01.wav"));
            chuong.PlayLooping();
        }
        catch (Exception) { chuong = null; } // thiếu file chuông: Nhip() dùng âm hệ thống
    }

    static Rectangle[] CacManHinh() { return Array.ConvertAll(Screen.AllScreens, s => s.Bounds); }

    void DatVien()
    {
        foreach (VienDo v in vien) v.Dispose();
        vien.Clear();
        manHinh = CacManHinh();
        foreach (Rectangle r in manHinh) vien.Add(new VienDo(r));
        foreach (VienDo v in vien) v.Show();
    }

    // Càng gần giờ tan làm thì càng phải chờ lâu mới tắt được.
    public static int GiayKhoa(LoaiBao loai) { return loai == LoaiBao.HetGio ? 15 : loai == LoaiBao.Truoc60 ? 5 : 10; }

    public static int GiayConKhoa(int giayKhoa, ulong msDaHien)
    {
        ulong khoa = (ulong)giayKhoa * 1000;
        return msDaHien >= khoa ? 0 : (int)((khoa - msDaHien + 999) / 1000);
    }

    int ConKhoa { get { return GiayConKhoa(GiayKhoa(Loai), DongHo.Tick() - batDau); } }
    public bool DangKhoa { get { return !DaTat && ConKhoa > 0; } }

    // Gọi mỗi 0,5 giây: viền nháy 1 lần mỗi giây, dưới ngưỡng gây hại cho người nhạy cảm ánh sáng.
    public void Nhip(DateTime gio)
    {
        if (DaTat) return;
        if (!lienTuc && DongHo.Tick() - batDau >= TuAn) { Tat(); return; }
        if (!manHinh.SequenceEqual(CacManHinh())) DatVien(); // vừa đổi độ phân giải hay cắm rút màn hình
        sang = !sang;
        foreach (VienDo v in vien) v.Nhay(sang);
        cuaSo.Nhay(sang);
        cuaSo.CapNhat(gio, ConKhoa);
        if (lienTuc && coChuong && chuong == null && sang) SystemSounds.Hand.Play();
    }

    public void Tat()
    {
        if (DaTat) return;
        DaTat = true;
        if (chuong != null) { chuong.Stop(); chuong.Dispose(); }
        foreach (VienDo v in vien) v.Dispose();
        cuaSo.Dispose();
    }
}
