using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;

// Bảng màu và các nút bo góc dùng chung cho mọi cửa sổ. Nút vẫn là Button, CheckBox, RadioButton của Windows,
// chỉ vẽ lại bề mặt nên bàn phím và trình đọc màn hình dùng như thường.
static class Mau
{
    public static readonly Color Chu = Color.FromArgb(27, 35, 51), ChuPhu = Color.FromArgb(82, 93, 113),
        Nen = Color.FromArgb(238, 241, 248), NenDam = Color.FromArgb(220, 226, 239), Ke = Color.FromArgb(230, 234, 242),
        Chinh = Color.FromArgb(53, 87, 224), ChinhDam = Color.FromArgb(38, 66, 184), ChinhNhat = Color.FromArgb(232, 237, 253),
        Do = Color.FromArgb(200, 16, 46), DoDam = Color.FromArgb(160, 10, 34),
        Tim = Color.FromArgb(243, 240, 255), CongTacTat = Color.FromArgb(124, 134, 154);
}

static class NetVe
{
    const TextFormatFlags KieuChu = TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine;

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr h, int muc, ref int giaTri, int co);

    public static GraphicsPath BoGoc(RectangleF r, float bk)
    {
        var p = new GraphicsPath();
        float d = bk * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    public static void To(Graphics g, RectangleF r, float bk, Color mau)
    {
        using (GraphicsPath p = BoGoc(r, bk))
        using (var b = new SolidBrush(mau)) g.FillPath(b, p);
    }

    // Mức phóng của Windows; ô nằm trong cửa sổ đã thu cho vừa màn hình thì nhỏ theo
    public static float TiLe(Control c)
    {
        var f = c.FindForm() as CuaSoVua;
        return Hinh.TiLe * (f == null ? 1 : f.Thu);
    }

    public static void Vien(Graphics g, RectangleF r, float bk, Color mau, float day)
    {
        using (GraphicsPath p = BoGoc(r, bk))
        using (var but = new Pen(mau, day)) g.DrawPath(but, p);
    }

    public static void BatDau(Graphics g, Control c)
    {
        g.Clear(c.Parent.BackColor);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
    }

    // Vòng báo ô đang chọn bằng bàn phím
    public static void VongChon(Graphics g, Control c, float bk, Color mau)
    {
        float t = TiLe(c);
        Vien(g, new RectangleF(3 * t, 3 * t, c.Width - 6 * t, c.Height - 6 * t), Math.Max(1, bk * t - 3 * t), mau, 1.6f * t);
    }

    public static void Chu(Graphics g, string s, Font f, Rectangle o, Color mau, bool giua)
    {
        TextRenderer.DrawText(g, s, f, o, mau, KieuChu | (giua ? TextFormatFlags.HorizontalCenter : TextFormatFlags.NoPadding));
    }

    public static bool DangTro(Control c) { return c.Enabled && c.ClientRectangle.Contains(c.PointToClient(Cursor.Position)); }

    // Windows 11 tự bo góc mịn. Trả về false trên Windows 10, nơi không có tính năng này.
    public static bool BoGocCuaSo(IntPtr h) { return Dat(h, 33, 2); }

    public static void MauThanhTieuDe(IntPtr h)
    {
        Dat(h, 35, ColorTranslator.ToWin32(Color.White));
        Dat(h, 36, ColorTranslator.ToWin32(Mau.Chu));
    }

    static bool Dat(IntPtr h, int muc, int giaTri) { return DwmSetWindowAttribute(h, muc, ref giaTri, 4) == 0; }
}

// Mảng nền bo góc đặt dưới các ô khác
class NenBo : Control
{
    readonly Color mau;

    public NenBo(Color mau)
    {
        this.mau = mau;
        TabStop = false;
        DoubleBuffered = true;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        NetVe.BatDau(e.Graphics, this);
        NetVe.To(e.Graphics, ClientRectangle, 10 * NetVe.TiLe(this), mau);
    }
}

class NutBam : Button
{
    readonly Color nen, nenDam, chu;

    public NutBam(Color nen, Color nenDam, Color chu)
    {
        this.nen = nen;
        this.nenDam = nenDam;
        this.chu = chu;
    }

    public static NutBam Thuong(string chu) { return new NutBam(Mau.Nen, Mau.NenDam, Mau.Chu) { Text = chu }; }
    public static NutBam Chinh(string chu) { return new NutBam(Mau.Chinh, Mau.ChinhDam, Color.White) { Text = chu }; }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        NetVe.BatDau(g, this);
        Color mauChu = Enabled ? chu : Mau.ChuPhu;
        NetVe.To(g, ClientRectangle, 10 * NetVe.TiLe(this), !Enabled ? Mau.Nen : NetVe.DangTro(this) ? nenDam : nen);
        NetVe.Chu(g, Text, Font, ClientRectangle, mauChu, true);
        if (Focused && ShowFocusCues) NetVe.VongChon(g, this, 10, mauChu);
    }
}

// Một dòng: chữ bên trái, công tắc bên phải. Bấm chỗ nào trên dòng cũng được.
class CongTac : CheckBox
{
    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        float t = NetVe.TiLe(this), x = Width - 41 * t, y = (Height - 22 * t) / 2;
        NetVe.BatDau(g, this);
        NetVe.Chu(g, Text, Font, ClientRectangle, Enabled ? Mau.Chu : Mau.ChuPhu, false);
        NetVe.To(g, new RectangleF(x, y, 40 * t, 22 * t), 11 * t, !Enabled ? Mau.NenDam : Checked ? NetVe.DangTro(this) ? Mau.ChinhDam : Mau.Chinh : Mau.CongTacTat);
        g.FillEllipse(Brushes.White, x + (Checked ? 21 : 3) * t, y + 3 * t, 16 * t, 16 * t);
        if (Focused && ShowFocusCues)
            NetVe.Vien(g, new RectangleF(x - 3 * t, y - 3 * t, 43 * t, 28 * t), 13 * t, Mau.Chu, 1.6f * t);
    }
}

// Ô bật tắt dạng nút: ngày làm, nhắc trước
class NutBat : CheckBox
{
    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        bool tro = NetVe.DangTro(this);
        NetVe.BatDau(g, this);
        NetVe.To(g, ClientRectangle, 9 * NetVe.TiLe(this), Checked ? tro ? Mau.ChinhDam : Mau.Chinh : tro ? Mau.NenDam : Mau.Nen);
        Color mauChu = Checked ? Color.White : Mau.ChuPhu;
        using (var f = new Font(Font, Checked ? FontStyle.Bold : FontStyle.Regular)) NetVe.Chu(g, Text, f, ClientRectangle, mauChu, true);
        if (Focused && ShowFocusCues) NetVe.VongChon(g, this, 9, mauChu);
    }
}

// Nút chọn một trong hai: "Mọi ngày làm việc" hoặc "Chỉ hôm nay"
class NutDoan : RadioButton
{
    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        float t = NetVe.TiLe(this);
        NetVe.BatDau(g, this);
        bool tro = NetVe.DangTro(this);
        Color nen = tro ? Mau.ChinhNhat : Color.White, vien = Mau.Chinh, net = Mau.Chinh; // net: chữ và chấm tròn
        if (!Enabled) { nen = Mau.Nen; vien = Mau.NenDam; net = Mau.ChuPhu; }
        else if (Checked) { nen = vien = tro ? Mau.ChinhDam : Mau.Chinh; net = Color.White; }
        var khung = new RectangleF(t, t, Width - 2 * t, Height - 2 * t);
        NetVe.To(g, khung, 10 * t, nen);
        NetVe.Vien(g, khung, 10 * t, vien, 1.6f * t);

        // Chấm tròn và chữ nằm giữa nút
        int cham = (int)(16 * t), cach = (int)(8 * t), x = (Width - cham - cach - ChuTron.Rong(g, Text, Font)) / 2;
        var o = new RectangleF(x, (Height - cham) / 2f, cham, cham);
        using (var but = new Pen(net, 2 * t)) g.DrawEllipse(but, o);
        if (Checked) using (var b = new SolidBrush(net)) g.FillEllipse(b, RectangleF.Inflate(o, -4 * t, -4 * t));
        NetVe.Chu(g, Text, Font, new Rectangle(x + cham + cach, 0, Width, Height), net, false);
        if (Focused && ShowFocusCues) NetVe.VongChon(g, this, 11, net);
    }
}

// Ô gõ giờ tan làm. Phím lên, xuống và hai nút - + đổi theo nấc 15 phút.
class OGio : TextBox
{
    public OGio()
    {
        BorderStyle = BorderStyle.None;
        BackColor = Mau.Nen;
        TextAlign = HorizontalAlignment.Center;
        MaxLength = 5;
    }

    // null khi chữ đang gõ chưa phải giờ hợp lệ
    public TimeSpan? Gio
    {
        get { return Doc(Text); }
        set { Text = value.Value.ToString(@"hh\:mm"); }
    }

    public static TimeSpan? Doc(string s)
    {
        Match m = Regex.Match(s.Trim(), "^([0-9]{1,2})(?:[:hH]?([0-9]{2}))?$");
        if (!m.Success) return null;
        int gio = int.Parse(m.Groups[1].Value), phut = m.Groups[2].Success ? int.Parse(m.Groups[2].Value) : 0;
        TimeSpan kq = TimeSpan.FromMinutes(gio * 60 + phut);
        return phut > 59 || gio > 23 ? (TimeSpan?)null : kq;
    }

    // Tới mốc 15 phút kế tiếp, đi vòng qua nửa đêm
    public static TimeSpan Buoc(TimeSpan gio, int chieu)
    {
        const int Ngay = 24 * 60;
        int phut = (int)gio.TotalMinutes;
        return TimeSpan.FromMinutes(chieu > 0 ? (phut / 15 + 1) * 15 % Ngay : (phut + Ngay - 1) % Ngay / 15 * 15);
    }

    public void Doi(int chieu) { if (Gio != null) Gio = Buoc(Gio.Value, chieu); }

    string chuTruoc = "";

    protected override void OnTextChanged(EventArgs e)
    {
        // Gõ đủ bốn số thì tự thêm dấu hai chấm. Vừa xóa dấu đó để sửa giờ thì để yên.
        bool vuaXoaDau = Text == chuTruoc.Replace(":", "");
        chuTruoc = Text;
        if (!vuaXoaDau && Regex.IsMatch(Text, "^[0-9]{4}$") && Gio != null)
        {
            Gio = Gio;
            SelectionStart = Text.Length;
            return;
        }
        base.OnTextChanged(e);
        ForeColor = Gio == null ? Mau.Do : Mau.Chu;
    }

    // Bấm vào là chọn hết để gõ đè luôn giờ mới
    protected override void OnEnter(EventArgs e)
    {
        base.OnEnter(e);
        if (IsHandleCreated) BeginInvoke(new Action(SelectAll));
    }

    protected override void OnLeave(EventArgs e)
    {
        base.OnLeave(e);
        if (Gio != null) Gio = Gio;
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.KeyCode != Keys.Up && e.KeyCode != Keys.Down) return;
        Doi(e.KeyCode == Keys.Up ? 1 : -1);
        e.Handled = true;
    }
}

// Linh vật đứng yên, dùng ở dải đầu cửa sổ Ngày nghỉ lễ và Giới thiệu
class HinhLinhVat : Control
{
    public HinhLinhVat() { TabStop = false; }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(BackColor);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TranslateTransform(Width / 2f, Height / 2f);
        g.ScaleTransform(Height / 100f, Height / 100f);
        NguoiLinhVat.Ve(g, TamTrang.PhanKhich, 1);
    }
}

// Linh vật giơ tay nhún nhảy, câu slogan nằm trong bong bóng: dải màu chạy qua chữ và sao lấp lánh quanh bong bóng.
class LinhVatNoi : Control
{
    // Mọi số đo ở màn hình 100%, lúc vẽ mới phóng theo Windows
    static readonly RectangleF BongBong = new RectangleF(182, 10, 342, 130);
    public static readonly RectangleF VungChu = RectangleF.Inflate(BongBong, -14, -8);

    // Màu nào cũng đủ đậm để đọc được trên nền tím nhạt
    static readonly ColorBlend DaiMau = new ColorBlend
    {
        Colors = new[]
        {
            Color.FromArgb(220, 38, 38), Color.FromArgb(194, 65, 12), Color.FromArgb(21, 128, 61),
            Color.FromArgb(37, 99, 235), Color.FromArgb(147, 51, 234), Color.FromArgb(220, 38, 38)
        },
        Positions = new[] { 0f, 0.2f, 0.4f, 0.6f, 0.8f, 1f }
    };

    // Vị trí, cỡ và nhịp lệch của từng ngôi sao
    static readonly float[][] CacSao =
    {
        new[] { 184f, 10, 10, 0 }, new[] { 520f, 14, 11, 2.1f }, new[] { 514f, 136, 8, 4.2f },
        new[] { 15f, 30, 8, 1 }, new[] { 170f, 128, 7, 3.1f }
    };

    readonly TamTrang tam;
    readonly Timer nhip = new Timer { Interval = 50 };
    readonly ulong batDau = DongHo.Tick();
    GraphicsPath chu;

    public LinhVatNoi(string cau, TamTrang tam)
    {
        this.tam = tam;
        Text = AccessibleName = cau;
        AccessibleRole = AccessibleRole.StaticText;
        TabStop = false;
        DoubleBuffered = true;
        nhip.Tick += delegate { Invalidate(); };
        nhip.Start();
    }

    // Hình của câu chữ: cỡ lớn nhất vừa bong bóng, rồi thu hẹp bề ngang để các dòng dài gần bằng nhau
    public GraphicsPath HinhChu()
    {
        using (var anh = new Bitmap(1, 1))
        using (Graphics g = Graphics.FromImage(anh))
        using (var ho = new FontFamily("Segoe UI"))
        using (var giua = new StringFormat(StringFormat.GenericTypographic) { FormatFlags = 0, Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
        {
            g.TextRenderingHint = TextRenderingHint.AntiAlias;
            float co = 25, rong = VungChu.Width;
            int soDong;
            while ((soDong = SoDong(g, ho, co, rong, giua)) > (co > 22 ? 2 : 3) && co > 16) co--;
            while (rong > 120 && SoDong(g, ho, co, rong - 6, giua) == soDong) rong -= 6;
            var p = new GraphicsPath();
            p.AddString(Text, ho, (int)FontStyle.Bold, co, new RectangleF(VungChu.X + (VungChu.Width - rong) / 2, VungChu.Y, rong, VungChu.Height), giua);
            return p;
        }
    }

    int SoDong(Graphics g, FontFamily ho, float co, float rong, StringFormat kieu)
    {
        using (var f = new Font(ho, co, FontStyle.Bold, GraphicsUnit.Pixel))
        {
            // Có từ nào dài hơn cả dòng thì coi như không vừa
            foreach (string tu in Text.Split(' ')) if (g.MeasureString(tu, f, int.MaxValue, kieu).Width > rong) return 99;
            return (int)Math.Round(g.MeasureString(Text, f, new SizeF(rong, 9999), kieu).Height / f.GetHeight(g));
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        float giay = (DongHo.Tick() - batDau) / 1000f, tile = Width / 540f;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.ScaleTransform(tile, tile);

        using (var nen = new SolidBrush(Mau.Tim))
        {
            NetVe.To(g, BongBong, 18, Mau.Tim);
            g.FillPolygon(nen, new[] { new PointF(183, 62), new PointF(163, 75), new PointF(183, 88) }); // đuôi bong bóng
        }
        if (chu == null) chu = HinhChu();
        using (var mau = new LinearGradientBrush(new RectangleF(0, 0, 420, 150), Color.Red, Color.Red, 0f) { InterpolationColors = DaiMau })
        {
            mau.TranslateTransform(giay * 140 % 420, 0);
            g.FillPath(mau, chu);
        }
        for (int i = 0; i < CacSao.Length; i++) VeSao(g, CacSao[i], giay * 3, i);

        GraphicsState cu = g.Save();
        g.TranslateTransform(84, 80 - 6 * (float)Math.Abs(Math.Sin(giay * 4)));
        g.ScaleTransform(1.3f, 1.3f);
        NguoiLinhVat.Ve(g, tam, DongHo.Tick() / 500);
        g.Restore(cu);
    }

    // Sao bốn cánh, to nhỏ theo nhịp
    static void VeSao(Graphics g, float[] s, float pha, int mau)
    {
        float co = s[2] * (0.35f + 0.65f * (float)Math.Abs(Math.Sin(pha + s[3])));
        var dinh = new PointF[8];
        for (int i = 0; i < 8; i++)
        {
            float r = i % 2 == 0 ? co : co * 0.32f;
            dinh[i] = new PointF(s[0] + r * (float)Math.Sin(i * Math.PI / 4), s[1] - r * (float)Math.Cos(i * Math.PI / 4));
        }
        using (var b = new SolidBrush(mau % 2 == 0 ? Color.FromArgb(245, 158, 11) : Color.FromArgb(236, 72, 153))) g.FillPolygon(b, dinh);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            nhip.Dispose();
            if (chu != null) chu.Dispose();
        }
        base.Dispose(disposing);
    }
}

// Menu chuột phải của khay và của linh vật
class MenuBo : ContextMenuStrip
{
    public MenuBo()
    {
        Renderer = new KieuMenu();
        Font = new Font("Segoe UI", 10);
        BackColor = Color.White;
        ForeColor = Mau.Chu;
        int co = Hinh.TheoManHinh(18);
        ImageScalingSize = new Size(co, co);
        Padding = new Padding(Hinh.TheoManHinh(5));
    }

    protected override void OnItemAdded(ToolStripItemEventArgs e)
    {
        base.OnItemAdded(e);
        bool vach = e.Item is ToolStripSeparator;
        int doc = Hinh.TheoManHinh(vach ? 2 : 7);
        var dem = new Padding(0, doc, 0, doc);
        e.Item.Margin = vach ? dem : Padding.Empty;
        if (!vach) e.Item.Padding = dem;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ((KieuMenu)Renderer).DaBoGoc = NetVe.BoGocCuaSo(Handle);
    }

    class KieuMenu : ToolStripProfessionalRenderer
    {
        public bool DaBoGoc;

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e) { e.Graphics.Clear(Color.White); }
        protected override void OnRenderImageMargin(ToolStripRenderEventArgs e) { }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            if (DaBoGoc) return; // Windows 11 đã tự vẽ viền
            using (var but = new Pen(Mau.NenDam)) e.Graphics.DrawRectangle(but, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            if (!e.Item.Selected || !e.Item.Enabled) return;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            float t = Hinh.TiLe;
            NetVe.To(e.Graphics, new RectangleF(5 * t, 0, e.Item.Width - 9 * t, e.Item.Height - 1), 7 * t, Mau.ChinhNhat);
        }

        // Lùi vào cho nằm gọn trong nền bo góc của mục đang chọn
        protected override void OnRenderItemImage(ToolStripItemImageRenderEventArgs e)
        {
            Rectangle o = e.ImageRectangle;
            o.X += Hinh.TheoManHinh(6);
            e.Graphics.DrawImage(e.Image, o);
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            // Lớp gốc luôn tô chữ mục bị khóa bằng màu xám nhạt khó đọc
            var o = new Rectangle(e.TextRectangle.X, 0, e.TextRectangle.Width, e.Item.Height);
            TextRenderer.DrawText(e.Graphics, e.Text, e.TextFont, o, e.Item.Enabled ? Mau.Chu : Mau.ChuPhu, e.TextFormat & ~TextFormatFlags.Bottom | TextFormatFlags.VerticalCenter);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            int le = Hinh.TheoManHinh(8), y = e.Item.Height / 2;
            using (var but = new Pen(Mau.Ke)) e.Graphics.DrawLine(but, le, y, e.Item.Width - le, y);
        }
    }
}
