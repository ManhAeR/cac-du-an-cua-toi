using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Media;
using System.Windows.Forms;

// Viền đỏ quanh một màn hình; chuột bấm xuyên qua được.
class VienDo : Form
{
    const int Day = 14;
    // Không dùng 1.0: WinForms bỏ qua giá trị đó với cửa sổ LAYERED nên viền sẽ không nháy.
    const double Ro = 0.99, Mo = 0.1;

    public VienDo(Rectangle manHinh)
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        BackColor = Color.Red;
        Bounds = manHinh;
        var vung = new Region(new Rectangle(Point.Empty, manHinh.Size));
        vung.Exclude(new Rectangle(Day, Day, manHinh.Width - 2 * Day, manHinh.Height - 2 * Day));
        Region = vung;
        Opacity = Ro;
    }

    public void Nhay(bool sang) { Opacity = sang ? Ro : Mo; }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams p = base.CreateParams;
            // TOPMOST | TRANSPARENT | TOOLWINDOW | LAYERED | NOACTIVATE
            p.ExStyle |= 0x8 | 0x20 | 0x80 | 0x80000 | 0x8000000;
            return p;
        }
    }
}

// Cửa sổ thông báo có nút TẮT, chỉ bấm được sau khi đếm ngược xong. Hiện lên nhưng không cướp bàn phím của việc đang làm.
class CuaSoBao : Form
{
    const int Day = 10;

    readonly bool coHoan;
    readonly Label gio;
    readonly Button tat, hoan;

    public bool HoanLai { get; private set; }

    public CuaSoBao(string tieuDe, bool coHoan)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(520 + 2 * Day, (coHoan ? 310 : 270) + 2 * Day);
        Text = "Nhắc hết giờ";
        Icon = Hinh.PhanMem();
        FormBorderStyle = FormBorderStyle.None;
        Padding = new Padding(Day); // phần nền lộ ra quanh khung trắng chính là viền nháy
        StartPosition = FormStartPosition.CenterScreen;
        Nhay(true);
        var khung = new Panel { Dock = DockStyle.Fill, BackColor = Color.White };

        var chu = new Label
        {
            Text = tieuDe,
            Font = new Font("Segoe UI", 20, FontStyle.Bold),
            ForeColor = Color.FromArgb(192, 0, 0),
            TextAlign = ContentAlignment.MiddleCenter,
            Bounds = new Rectangle(10, 20, 500, 60)
        };
        gio = new Label
        {
            Font = new Font("Segoe UI", 16),
            ForeColor = Color.Black,
            TextAlign = ContentAlignment.MiddleCenter,
            Bounds = new Rectangle(10, 85, 500, 45)
        };
        tat = new Button
        {
            Enabled = false,
            Font = new Font("Segoe UI", 16, FontStyle.Bold),
            BackColor = Color.Gainsboro,
            FlatStyle = FlatStyle.Flat,
            Bounds = new Rectangle(160, 150, 200, 60)
        };
        tat.Click += delegate { Close(); };
        CancelButton = tat;
        hoan = new Button
        {
            Text = "Nhắc lại sau 10 phút",
            Font = new Font("Segoe UI", 10),
            Visible = false, // hiện cùng lúc với nút TẮT
            Bounds = new Rectangle(160, 222, 200, 36)
        };
        hoan.Click += delegate { HoanLai = true; Close(); };
        this.coHoan = coHoan;
        // Chặn cả Alt+F4 và lệnh đóng từ thanh tác vụ khi còn đếm ngược; tắt máy hay đăng xuất Windows thì vẫn đóng được.
        FormClosing += (s, e) => e.Cancel = !tat.Enabled && e.CloseReason != CloseReason.WindowsShutDown;
        khung.Controls.AddRange(new Control[] { chu, gio, tat, hoan, new ChanTrang { Bounds = new Rectangle(300, coHoan ? 266 : 226, 210, 38) } });
        Controls.Add(khung);
        ResumeLayout();
    }

    public void Nhay(bool sang) { BackColor = sang ? Color.Red : Color.FromArgb(250, 225, 225); }

    // Không có thanh tiêu đề nên cho kéo cửa sổ bằng viền.
    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg == 0x84 && (int)m.Result == 1) m.Result = (IntPtr)2; // WM_NCHITTEST: HTCLIENT -> HTCAPTION
    }

    public void CapNhat(DateTime g, int giayConKhoa)
    {
        gio.Text = g.ToString("HH:mm:ss") + " (GMT+7)";
        if (tat.Enabled) return;
        if (giayConKhoa > 0) { tat.Text = giayConKhoa + "s"; return; }
        tat.Text = "TẮT";
        tat.BackColor = Color.FromArgb(192, 0, 0);
        tat.ForeColor = Color.White;
        tat.Enabled = true;
        hoan.Visible = coHoan;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get { CreateParams p = base.CreateParams; p.ExStyle |= 0x8; return p; } // TOPMOST
    }
}

// Hai dòng phiên bản và bản quyền, canh phải. Tự vẽ vì Label không trộn được chữ thường với chữ đậm.
class ChanTrang : Control
{
    static readonly string[] CacDoan = { "© 2026 ", "MạnhNT", "." }; // đoạn giữa in đậm

    public ChanTrang()
    {
        Font = new Font("Segoe UI", 9);
        ForeColor = Color.FromArgb(75, 85, 99);
        TabStop = false;
        AccessibleName = DongTren + ", " + string.Concat(CacDoan);
    }

    static string DongTren { get { return "Phiên bản " + CapNhat.PhienBan; } }

    protected override void OnPaint(PaintEventArgs e)
    {
        const TextFormatFlags kieu = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
        var vo = new Size(int.MaxValue, int.MaxValue);
        int cao = Height / 2;
        TextRenderer.DrawText(e.Graphics, DongTren, Font,
            new Point(Width - TextRenderer.MeasureText(e.Graphics, DongTren, Font, vo, kieu).Width, 0), ForeColor, kieu);
        using (var dam = new Font(Font, FontStyle.Bold))
            for (int i = CacDoan.Length - 1, x = Width; i >= 0; i--)
            {
                Font f = i == 1 ? dam : Font;
                x -= TextRenderer.MeasureText(e.Graphics, CacDoan[i], f, vo, kieu).Width;
                TextRenderer.DrawText(e.Graphics, CacDoan[i], f, new Point(x, cao), ForeColor, kieu);
            }
    }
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

    public readonly LoaiBao Loai;
    public bool DaTat { get; private set; }
    public bool HoanLai { get { return cuaSo.HoanLai; } }

    public BaoDong(LoaiBao loai, string tieuDe, bool coChuong, DateTime gio)
    {
        Loai = loai;
        lienTuc = loai == LoaiBao.HetGio;
        this.coChuong = coChuong;
        foreach (Screen s in Screen.AllScreens) vien.Add(new VienDo(s.Bounds));
        foreach (VienDo v in vien) v.Show();
        cuaSo = new CuaSoBao(tieuDe, lienTuc);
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

    // Càng gần giờ tan làm thì càng phải chờ lâu mới tắt được.
    public static int GiayKhoa(LoaiBao loai) { return loai == LoaiBao.HetGio ? 15 : loai == LoaiBao.Truoc30 ? 10 : 5; }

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
