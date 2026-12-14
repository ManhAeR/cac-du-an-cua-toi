// Hẹn giờ tắt máy: tab thường (mọi máy Windows) + tab Claude Code (chỉ khi máy có Claude).
// Biên dịch bằng build.bat (csc của .NET Framework 4, có sẵn trên Windows 10/11). Viết theo C# 5.
// Cùng một exe:  (không tham số) = giao diện | --hook = hook của Claude Code | --install / --uninstall = cài/gỡ hook | --selftest
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

static class Program
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        string a = args.Length > 0 ? args[0] : "";
        if (a == "--hook") { Claude.RunHook(); return 0; }
        if (a == "--selftest") return Claude.SelfTest();
        if (a == "--install" || a == "--uninstall")
        {
            try { Claude.SetHooks(a == "--install"); Console.WriteLine("OK, hook status: " + Claude.HookStatus()); return 0; }
            catch (Exception e) { Console.WriteLine("Lỗi: " + e.Message); return 1; }
        }
        RunGui();
        return 0;
    }

    static void RunGui()
    {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm());
    }
}

// ---------------- Windows: lệnh tắt máy + giữ máy thức ----------------
static class Power
{
    [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);

    // Giữ máy không ngủ (gọi trên luồng giao diện, luồng này sống suốt app).
    public static void KeepAwake(bool on) { SetThreadExecutionState(on ? 0x80000001u : 0x80000000u); }

    static int Run(string args)
    {
        var p = Process.Start(new ProcessStartInfo("shutdown.exe", args) { CreateNoWindow = true, UseShellExecute = false });
        p.WaitForExit();
        return p.ExitCode;
    }

    public static bool Schedule(int seconds, string message)
    {
        Run("/a"); // hủy lịch cũ (nếu có) để đặt lịch mới
        int code = Run("/s /t " + seconds + " /c \"" + message.Replace("\"", "'") + "\"");
        if (code != 0) MessageBox.Show("Không đặt được lịch tắt máy (mã lỗi " + code + ").", "Lỗi", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return code == 0;
    }

    public static void Cancel() { Run("/a"); }
}

// ---------------- Claude Code: phát hiện, hook, trạng thái phiên ----------------
class SessionState { public string Id, State; public DateTime Time; }

static class Claude
{
    static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    public static readonly string Dir = Path.Combine(Home, ".claude");
    static readonly string StateDir = Path.Combine(Dir, "shutdown-state");
    static readonly string SettingsFile = Path.Combine(Dir, "settings.json");
    static readonly string[] Events = { "UserPromptSubmit", "PreToolUse", "Stop", "Notification", "SessionEnd" };
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

    public static bool IsInstalled()
    {
        if (Directory.Exists(Dir)) return true;
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (Directory.Exists(Path.Combine(local, "AnthropicClaude"))) return true;
        foreach (var p in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try { if (p.Trim() != "" && File.Exists(Path.Combine(p.Trim(), "claude.exe"))) return true; } catch { }
        }
        return false;
    }

    // Claude Code chạy hook qua bash trên Windows: dùng dấu "/" để đường dẫn không bị hiểu sai.
    static string HookCommand()
    {
        return "\"" + System.Reflection.Assembly.GetExecutingAssembly().Location.Replace('\\', '/') + "\" --hook";
    }

    // Đọc sự kiện từ stdin, ghi busy / done / waiting vào ~/.claude/shutdown-state/<session_id>.
    public static void RunHook()
    {
        try
        {
            var d = Json.Deserialize<Dictionary<string, object>>(Console.In.ReadToEnd());
            Func<string, string> get = k => { object v; return d.TryGetValue(k, out v) && v != null ? v.ToString() : ""; };
            string sid = Regex.Replace(get("session_id"), @"[^\w-]", "");
            string file = Path.Combine(StateDir, sid == "" ? "unknown" : sid);
            string ev = get("hook_event_name");
            if (ev == "SessionEnd") { File.Delete(file); return; }
            string st = ev == "UserPromptSubmit" || ev == "PreToolUse" ? "busy" : ev == "Stop" ? "done" : null;
            if (ev == "Notification")
            {
                // Chỉ chờ duyệt quyền mới là "waiting"; thông báo "đang chờ bạn nhập" sau Stop thì bỏ qua.
                if (get("notification_type") != "permission_prompt" && !Regex.IsMatch(get("message"), "permission", RegexOptions.IgnoreCase)) return;
                st = "waiting";
            }
            if (st == null) return;
            Directory.CreateDirectory(StateDir);
            File.WriteAllText(file, st);
        }
        catch { } // không bao giờ làm hỏng phiên Claude vì lỗi của hook
    }

    public static List<SessionState> ReadStates()
    {
        var list = new List<SessionState>();
        if (!Directory.Exists(StateDir)) return list;
        foreach (var f in Directory.GetFiles(StateDir))
        {
            try
            {
                var t = File.GetLastWriteTime(f);
                if ((DateTime.Now - t).TotalDays > 1) { File.Delete(f); continue; } // phiên crash từ lâu
                list.Add(new SessionState { Id = Path.GetFileName(f), State = File.ReadAllText(f).Trim(), Time = t });
            }
            catch { }
        }
        return list;
    }

    // Lần ghi transcript gần nhất, dùng khi hook chưa chạy (phiên mở trước khi cài hook).
    public static DateTime? LastTranscript()
    {
        DateTime? best = null;
        var stack = new Stack<string>();
        stack.Push(Path.Combine(Dir, "projects"));
        while (stack.Count > 0)
        {
            string d = stack.Pop();
            try
            {
                foreach (var f in Directory.GetFiles(d, "*.jsonl")) { var t = File.GetLastWriteTime(f); if (best == null || t > best) best = t; }
                foreach (var s in Directory.GetDirectories(d)) stack.Push(s);
            }
            catch { } // thư mục đường dẫn quá dài / không đọc được: bỏ qua
        }
        return best;
    }

    // Số giây còn lại trước khi tắt (<= 0: tắt ngay), hoặc null nếu còn phiên đang làm.
    public static double? SecondsLeft(List<SessionState> states, DateTime? lastTranscript, DateTime start, DateTime now,
        double idleMin, double waitingMin, bool hooksOn, double staleMin = 60, double fallbackMin = 30)
    {
        foreach (var s in states)
        {
            double age = (now - s.Time).TotalMinutes;
            if (s.State == "busy" && age < staleMin) return null; // "busy" quá lâu không cập nhật = phiên đã crash
            if (s.State == "waiting" && (waitingMin < 0 || age < waitingMin)) return null;
        }
        var recent = states.Where(s => s.Time > start).ToList();
        if (recent.Count > 0) return idleMin * 60 - (now - recent.Max(s => s.Time)).TotalSeconds;
        // Hook đã cài nhưng chưa có sự kiện mới: mọi phiên đã rảnh từ trước lúc bắt đầu -> đếm từ lúc bắt đầu.
        if (hooksOn) return idleMin * 60 - (now - start).TotalSeconds;
        DateTime from = lastTranscript.HasValue && lastTranscript.Value > start ? lastTranscript.Value : start;
        return fallbackMin * 60 - (now - from).TotalSeconds;
    }

    // ---- settings.json ----
    static Dictionary<string, object> LoadSettings()
    {
        if (!File.Exists(SettingsFile)) return new Dictionary<string, object>();
        var o = Json.DeserializeObject(File.ReadAllText(SettingsFile)) as Dictionary<string, object>;
        if (o == null) throw new Exception("settings.json không phải một đối tượng JSON, không sửa để tránh mất dữ liệu.");
        return o;
    }

    static IEnumerable<string> Commands(object group)
    {
        var g = group as Dictionary<string, object>;
        object hs;
        if (g == null || !g.TryGetValue("hooks", out hs) || !(hs is object[])) yield break;
        foreach (var h in (object[])hs)
        {
            var hd = h as Dictionary<string, object>;
            object c;
            if (hd != null && hd.TryGetValue("command", out c) && c is string) yield return (string)c;
        }
    }

    // Hook của app này (cả bản cũ hook.js lẫn exe ở vị trí khác).
    static bool IsOurs(object group)
    {
        return Commands(group).Any(c => c.Contains("ClaudeShutdown") || c.Contains("claude-auto-shutdown"));
    }

    static object[] Groups(Dictionary<string, object> hooks, string ev)
    {
        object v;
        return hooks != null && hooks.TryGetValue(ev, out v) && v is object[] ? (object[])v : new object[0];
    }

    /// 2 = đã cài đúng, 1 = có nhưng trỏ tới vị trí/bản cũ, 0 = chưa cài.
    public static int HookStatus()
    {
        try
        {
            object h;
            var s = LoadSettings();
            var hooks = s.TryGetValue("hooks", out h) ? h as Dictionary<string, object> : null;
            string cmd = HookCommand();
            if (Events.All(ev => Groups(hooks, ev).Any(g => Commands(g).Contains(cmd)))) return 2;
            return Events.Any(ev => Groups(hooks, ev).Any(IsOurs)) ? 1 : 0;
        }
        catch { return 0; }
    }

    public static void SetHooks(bool install)
    {
        var s = LoadSettings();
        if (File.Exists(SettingsFile) && !File.Exists(SettingsFile + ".bak-autoshutdown"))
            File.Copy(SettingsFile, SettingsFile + ".bak-autoshutdown");
        object h;
        var hooks = (s.TryGetValue("hooks", out h) ? h as Dictionary<string, object> : null) ?? new Dictionary<string, object>();
        foreach (var ev in Events)
        {
            var list = Groups(hooks, ev).Where(g => !IsOurs(g)).ToList();
            if (install)
                list.Add(new Dictionary<string, object> {
                    { "hooks", new object[] { new Dictionary<string, object> { { "type", "command" }, { "command", HookCommand() }, { "timeout", 5 } } } } });
            if (list.Count > 0) hooks[ev] = list.ToArray(); else hooks.Remove(ev);
        }
        if (hooks.Count > 0) s["hooks"] = hooks; else s.Remove("hooks");
        Directory.CreateDirectory(Dir);
        var sb = new StringBuilder();
        WriteJson(sb, s, 0);
        File.WriteAllText(SettingsFile, sb.Append('\n').ToString(), new UTF8Encoding(false));
    }

    // JavaScriptSerializer chỉ ghi một dòng; tự thụt lề để settings.json vẫn dễ đọc.
    static void WriteJson(StringBuilder sb, object o, int depth)
    {
        string pad = new string(' ', depth * 2);
        var d = o as Dictionary<string, object>;
        var arr = o as object[];
        if (d != null && d.Count > 0)
        {
            sb.Append("{\n");
            int i = 0;
            foreach (var kv in d)
            {
                sb.Append(pad).Append("  ").Append(Json.Serialize(kv.Key)).Append(": ");
                WriteJson(sb, kv.Value, depth + 1);
                sb.Append(++i < d.Count ? ",\n" : "\n");
            }
            sb.Append(pad).Append('}');
        }
        else if (arr != null && arr.Length > 0)
        {
            sb.Append("[\n");
            for (int i = 0; i < arr.Length; i++)
            {
                sb.Append(pad).Append("  ");
                WriteJson(sb, arr[i], depth + 1);
                sb.Append(i + 1 < arr.Length ? ",\n" : "\n");
            }
            sb.Append(pad).Append(']');
        }
        else sb.Append(Json.Serialize(o));
    }

    public static int SelfTest()
    {
        var t0 = new DateTime(2026, 1, 1, 10, 0, 0);
        Func<string, int, SessionState> S = (st, m) => new SessionState { Id = "x", State = st, Time = t0.AddMinutes(m) };
        Func<SessionState[], DateTime?, int, double?> left = (ss, lt, m) => SecondsLeft(ss.ToList(), lt, t0, t0.AddMinutes(m), 2, -1, false);
        var checks = new Dictionary<string, bool> {
            { "busy chặn tắt",          left(new[] { S("done", 1), S("busy", 2) }, null, 30) == null },
            { "busy quá cũ bị bỏ qua",  left(new[] { S("busy", 1) }, null, 90) <= 0 },
            { "waiting chặn tắt",       left(new[] { S("waiting", 1) }, null, 500) == null },
            { "waiting có hạn -> tắt",  SecondsLeft(new[] { S("waiting", 1) }.ToList(), null, t0, t0.AddMinutes(20), 2, 15, false) <= 0 },
            { "hook cài, rảnh từ trước: chưa đủ 2p", SecondsLeft(new[] { S("done", -10) }.ToList(), null, t0, t0.AddMinutes(1), 2, -1, true) > 0 },
            { "hook cài, rảnh từ trước: đủ 2p -> tắt", SecondsLeft(new[] { S("done", -10) }.ToList(), null, t0, t0.AddMinutes(2), 2, -1, true) <= 0 },
            { "hook cài, busy từ trước chặn tắt", SecondsLeft(new[] { S("busy", -10) }.ToList(), null, t0, t0.AddMinutes(5), 2, -1, true) == null },
            { "done chưa đủ 2 phút",    left(new[] { S("done", 5) }, null, 6) > 0 },
            { "done đủ 2 phút -> tắt",  left(new[] { S("done", 5) }, null, 7) <= 0 },
            { "dự phòng chưa đủ 30p",   left(new SessionState[0], t0.AddMinutes(-5), 29) > 0 },
            { "dự phòng đủ 30p -> tắt", left(new[] { S("done", -10) }, null, 30) <= 0 },
        };
        foreach (var c in checks) Console.WriteLine((c.Value ? "ok   " : "FAIL ") + c.Key);
        return checks.Values.All(v => v) ? 0 : 1;
    }
}

// ---------------- Giao diện ----------------
// TabControl ẩn dải tab gốc (TCM_ADJUSTRECT); chuyển tab bằng thanh NavButton ở đầu cửa sổ.
class FlatTabs : TabControl
{
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x1328 && !DesignMode) { m.Result = (IntPtr)1; return; }
        base.WndProc(ref m);
    }
}

// Khung bo góc có viền; các control con nằm trên nền BackColor của khung.
class Card : FlowLayoutPanel
{
    public Color Edge = MainForm.Line;
    public Card()
    {
        FlowDirection = FlowDirection.TopDown;
        WrapContents = false;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Padding = new Padding(16, 12, 16, 12);
        Margin = new Padding(0, 0, 0, 12);
        BackColor = Color.White;
        DoubleBuffered = true;
        ResizeRedraw = true;
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var p = MainForm.Round(new Rectangle(0, 0, Width - 1, Height - 1), (int)(8 * g.DpiX / 96)))
        using (var b = new SolidBrush(BackColor))
        using (var pen = new Pen(Edge))
        {
            g.FillPath(b, p);
            g.DrawPath(pen, p);
        }
    }
}

// Một ô của thanh chuyển tab: ô đang chọn nền trắng, chữ đậm.
class NavButton : Control
{
    public bool Selected;
    bool hover;
    readonly Image img;

    public NavButton(string text, Image img)
    {
        Text = text;
        this.img = img;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        Margin = Padding.Empty;
        AccessibleRole = AccessibleRole.PageTab;
        AccessibleName = text;
    }

    protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        float s = g.DpiX / 96;
        g.Clear(Parent.BackColor);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (Selected || hover)
            using (var p = MainForm.Round(new Rectangle(0, 0, Width - 1, Height - 1), (int)(6 * s)))
            using (var b = new SolidBrush(Selected ? Color.White : Color.FromArgb(226, 229, 234)))
            {
                g.FillPath(b, p);
                if (Selected) using (var pen = new Pen(MainForm.Line)) g.DrawPath(pen, p);
            }
        using (var f = new Font(Selected ? "Segoe UI Semibold" : "Segoe UI", Font.Size))
        {
            var flags = TextFormatFlags.NoPadding | TextFormatFlags.SingleLine;
            var ts = TextRenderer.MeasureText(g, Text, f, Size.Empty, flags);
            int gap = (int)(8 * s), iw = img != null ? img.Width : 0;
            int x = (Width - iw - gap - ts.Width) / 2;
            if (img != null) g.DrawImage(img, x, (Height - img.Height) / 2, img.Width, img.Height);
            TextRenderer.DrawText(g, Text, f, new Point(x + iw + gap, (Height - ts.Height) / 2), Selected ? MainForm.Ink : MainForm.Muted, flags);
        }
    }
}

class MainForm : Form
{
    public static readonly Color Bg = Color.FromArgb(243, 244, 246), Line = Color.FromArgb(222, 226, 231),
        Ink = Color.FromArgb(17, 24, 39), Muted = Color.FromArgb(100, 108, 120),
        Accent = Color.FromArgb(37, 99, 235), AccentHover = Color.FromArgb(29, 78, 216),
        AccentSoft = Color.FromArgb(239, 246, 255), AccentEdge = Color.FromArgb(191, 219, 254), AccentInk = Color.FromArgb(30, 64, 175);
    const int ContentW = 548; // chiều rộng thẻ ở 96 DPI (ClientSize 580 trừ lề 16 hai bên)

    public static GraphicsPath Round(Rectangle r, int rad)
    {
        int d = Math.Max(2, rad * 2);
        var p = new GraphicsPath();
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    readonly Timer tick = new Timer { Interval = 1000 };
    int tickCount;

    // Tab 1: hẹn giờ thông thường
    RadioButton rbAfter, rbAt;
    NumericUpDown nHours, nMinutes;
    DateTimePicker dtAt;
    Label lblNormal;
    DateTime? normalTarget;

    // Tab 2: Claude Code
    Label lblHook, lblClaude;
    NumericUpDown nIdle, nWait;
    CheckBox cbWait;
    ListView lvSessions;
    Button btnStart, btnStop;
    bool monitoring;
    DateTime monitorStart;
    DateTime? claudeShutdownAt; // Claude đã xong, Windows đang đếm ngược 60 giây

    public MainForm()
    {
        SuspendLayout();
        // Kích thước dưới đây tính ở 96 DPI; WinForms tự phóng to trên màn hình 125-150%.
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Hẹn giờ tắt máy";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); // icon nhúng sẵn trong exe (app.ico, bộ Tabler Icons)
        Font = new Font("Segoe UI", 9.75f);
        ForeColor = Ink;
        BackColor = Bg;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(580, 610);

        var tabs = new FlatTabs { Dock = DockStyle.Fill, ImageList = TabIcons() };
        tabs.TabPages.Add(BuildNormalTab());
        tabs.TabPages.Add(BuildClaudeTab());
        tabs.TabPages[0].ImageIndex = 0;
        tabs.TabPages[1].ImageIndex = 1;

        // Thanh chuyển tab dạng segmented ở đầu cửa sổ.
        var header = new Panel { Dock = DockStyle.Top, Height = 64, BackColor = Color.White };
        header.Paint += (s, e) => { using (var pen = new Pen(Line)) e.Graphics.DrawLine(pen, 0, header.Height - 1, header.Width, header.Height - 1); };
        var seg = new Card { AutoSize = false, Location = new Point(16, 12), Size = new Size(ContentW, 40), Padding = new Padding(4), Margin = Padding.Empty,
            FlowDirection = FlowDirection.LeftToRight, BackColor = Color.FromArgb(238, 240, 243), Edge = Color.FromArgb(238, 240, 243) };
        var navs = new List<NavButton>();
        var navText = new[] { "Hẹn giờ thông thường", "Dành cho Claude Code" }; // tên tab đầy đủ quá dài khi in đậm
        for (int i = 0; i < tabs.TabPages.Count; i++)
        {
            int idx = i;
            var nb = new NavButton(navText[i], tabs.ImageList.Images[i]) { Size = new Size((ContentW - 8) / 2, 32), Selected = i == 0, AccessibleDescription = tabs.TabPages[i].Text };
            nb.Click += (s, e) => tabs.SelectedIndex = idx;
            navs.Add(nb);
            seg.Controls.Add(nb);
        }
        tabs.SelectedIndexChanged += (s, e) => { for (int i = 0; i < navs.Count; i++) { navs[i].Selected = i == tabs.SelectedIndex; navs[i].Invalidate(); } };
        header.Controls.Add(seg);

        Controls.Add(tabs);
        Controls.Add(header); // thêm sau cùng để được dock trước, tabs lấp phần còn lại
        ResumeLayout(false);

        tick.Tick += (s, e) => OnTick();
        tick.Start();
        FormClosing += OnClosing;
    }

    // Icon tab (bộ Tabler Icons: alarm, sparkles) nhúng trong exe bằng /resource khi biên dịch.
    ImageList TabIcons()
    {
        float dpi;
        using (var g = CreateGraphics()) dpi = g.DpiX;
        int px = (int)Math.Round(20 * dpi / 96);
        var il = new ImageList { ImageSize = new Size(px, px), ColorDepth = ColorDepth.Depth32Bit };
        foreach (var name in new[] { "tab-timer.png", "tab-claude.png" })
            using (var s = typeof(MainForm).Assembly.GetManifestResourceStream(name))
            using (var img = Image.FromStream(s))
                il.Images.Add(new Bitmap(img)); // chép ra để không phụ thuộc stream đã đóng
        return il;
    }

    bool Confirm(string msg)
    {
        return MessageBox.Show(msg, Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;
    }

    static TabPage Page(string title, out FlowLayoutPanel col)
    {
        var page = new TabPage(title) { BackColor = Bg, UseVisualStyleBackColor = false };
        col = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(16), AutoScroll = true, BackColor = Bg };
        page.Controls.Add(col);
        return page;
    }

    // Thẻ rộng hết cột; title = null thì không có tiêu đề.
    static Card CardOf(string title, params Control[] cs)
    {
        var c = new Card { MinimumSize = new Size(ContentW, 0), MaximumSize = new Size(ContentW, 0) };
        if (title != null) c.Controls.Add(Title(title));
        c.Controls.AddRange(cs);
        return c;
    }

    static FlowLayoutPanel Row(params Control[] cs)
    {
        var r = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0, 4, 0, 4) };
        r.Controls.AddRange(cs);
        return r;
    }

    static Label Text_(string t)
    {
        return new Label { Text = t, AutoSize = true, Margin = new Padding(3, 7, 3, 3), MaximumSize = new Size(ContentW - 32, 0) };
    }

    static Label Hint(string t)
    {
        var l = Text_(t);
        l.ForeColor = Muted;
        return l;
    }

    static Label Title(string t)
    {
        var l = Text_(t);
        l.Font = new Font("Segoe UI Semibold", 10.5f);
        l.Margin = new Padding(3, 0, 3, 4);
        return l;
    }

    // Nhãn trạng thái chữ lớn, nằm trong thẻ nền xanh nhạt.
    static Label Status(string t, out Card card)
    {
        var l = Text_(t);
        l.Font = new Font("Segoe UI Semibold", 12f);
        l.ForeColor = AccentInk;
        l.Margin = new Padding(3);
        card = CardOf(null, l);
        card.BackColor = AccentSoft;
        card.Edge = AccentEdge;
        return l;
    }

    static NumericUpDown Num(int min, int max, int value)
    {
        return new NumericUpDown { Minimum = min, Maximum = max, Value = value, Width = 64, Margin = new Padding(3, 4, 3, 3) };
    }

    static Button Btn(string t, EventHandler click, bool primary = false)
    {
        var b = new Button { Text = t, AutoSize = true, FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand,
            Padding = new Padding(12, 3, 12, 3), MinimumSize = new Size(0, 34), Margin = new Padding(0, 4, 8, 4) };
        b.FlatAppearance.MouseOverBackColor = primary ? AccentHover : Bg;
        b.FlatAppearance.MouseDownBackColor = primary ? AccentInk : Line;
        if (primary) b.Font = new Font("Segoe UI Semibold", 9.75f);
        EventHandler paint = (s, e) =>
        {
            b.BackColor = !primary ? Color.White : b.Enabled ? Accent : Color.FromArgb(191, 207, 240);
            b.ForeColor = primary ? Color.White : Ink;
            b.FlatAppearance.BorderColor = primary ? b.BackColor : Line;
        };
        paint(null, null);
        b.EnabledChanged += paint;
        b.Click += click;
        return b;
    }

    static string Fmt(double seconds)
    {
        var t = TimeSpan.FromSeconds(Math.Max(0, Math.Ceiling(seconds)));
        return t.TotalHours >= 1 ? string.Format("{0}:{1:mm\\:ss}", (int)t.TotalHours, t) : t.ToString("mm\\:ss");
    }

    // ---------- Tab 1 ----------
    TabPage BuildNormalTab()
    {
        FlowLayoutPanel col;
        var page = Page("Hẹn giờ tắt máy thông thường", out col);
        rbAfter = new RadioButton { Text = "Tắt máy sau", AutoSize = true, Checked = true, Margin = new Padding(3, 6, 3, 3) };
        rbAt = new RadioButton { Text = "Tắt máy vào lúc", AutoSize = true, Margin = new Padding(3, 6, 3, 3) };
        nHours = Num(0, 999, 1);
        nMinutes = Num(0, 59, 0);
        dtAt = new DateTimePicker { Format = DateTimePickerFormat.Custom, CustomFormat = "HH:mm", ShowUpDown = true, Width = 80, Value = DateTime.Now.AddHours(1) };
        nHours.ValueChanged += (s, e) => rbAfter.Checked = true;
        nMinutes.ValueChanged += (s, e) => rbAfter.Checked = true;
        dtAt.ValueChanged += (s, e) => rbAt.Checked = true;
        // 2 nút nằm ở 2 hàng (2 container khác nhau) nên WinForms không tự gom nhóm: tự bỏ chọn nút kia.
        rbAfter.CheckedChanged += (s, e) => { if (rbAfter.Checked) rbAt.Checked = false; };
        rbAt.CheckedChanged += (s, e) => { if (rbAt.Checked) rbAfter.Checked = false; };
        Card status;
        lblNormal = Status("Chưa hẹn giờ.", out status);

        col.Controls.Add(CardOf("Chọn thời điểm tắt máy",
            Row(rbAfter, nHours, Text_("giờ"), nMinutes, Text_("phút")),
            Row(rbAt, dtAt, Hint("(nếu giờ này đã qua thì là ngày mai)"))));
        col.Controls.Add(Row(Btn("Bắt đầu hẹn giờ", StartNormal, true), Btn("Hủy hẹn giờ", (s, e) => CancelNormal())));
        col.Controls.Add(status);
        col.Controls.Add(Hint("Lịch tắt máy do Windows giữ, vẫn chạy kể cả khi bạn đóng app. Mở lại app và bấm \"Hủy hẹn giờ\" để hủy."));
        return page;
    }

    void StartNormal(object sender, EventArgs e)
    {
        DateTime target;
        if (rbAfter.Checked) target = DateTime.Now.AddHours((double)nHours.Value).AddMinutes((double)nMinutes.Value);
        else
        {
            target = DateTime.Today.AddHours(dtAt.Value.Hour).AddMinutes(dtAt.Value.Minute);
            if (target <= DateTime.Now) target = target.AddDays(1);
        }
        int secs = (int)Math.Round((target - DateTime.Now).TotalSeconds);
        if (secs < 60) { MessageBox.Show("Hãy chọn thời gian ít nhất 1 phút.", Text); return; }
        bool claudeActive = monitoring || claudeShutdownAt != null;
        if (claudeActive && !Confirm("Tab Claude Code đang hẹn giờ tắt máy. Hẹn giờ thông thường sẽ thay thế nó. Tiếp tục?")) return;
        if (!Power.Schedule(secs, "Máy sẽ tắt lúc " + target.ToString("HH:mm dd/MM") + " (hẹn bằng app Hẹn giờ tắt máy).")) return;
        if (claudeActive) StopMonitor("Đã dừng: chuyển sang hẹn giờ thông thường.");
        normalTarget = target;
        RefreshState();
        OnTick();
    }

    void CancelNormal()
    {
        if (claudeShutdownAt != null) { lblNormal.Text = "Lịch tắt máy hiện tại là của tab Claude Code, hãy hủy ở tab đó."; return; }
        Power.Cancel(); // vẫn gọi khi normalTarget null: hủy lịch đặt từ lần mở app trước
        normalTarget = null;
        lblNormal.Text = "Đã hủy hẹn giờ.";
        RefreshState();
    }

    // ---------- Tab 2 ----------
    TabPage BuildClaudeTab()
    {
        FlowLayoutPanel col;
        var page = Page("Hẹn giờ tắt máy dành cho Claude Code", out col);
        if (!Claude.IsInstalled())
        {
            col.Controls.Add(CardOf("Không tìm thấy Claude trên máy này.",
                Hint("Tính năng này chỉ dùng được khi máy đã cài Claude Code hoặc ứng dụng Claude. Bạn vẫn dùng được tab \"Hẹn giờ tắt máy thông thường\".")));
            return page;
        }

        lblHook = Text_("");
        lblHook.Padding = new Padding(8, 3, 8, 3);
        lblHook.Margin = new Padding(3, 8, 10, 3);
        nIdle = Num(1, 600, 2);
        cbWait = new CheckBox { Text = "Vẫn tắt khi Claude chờ bạn duyệt quyền quá", AutoSize = true, Margin = new Padding(3, 6, 3, 3) };
        nWait = Num(1, 600, 15);
        btnStart = Btn("Bắt đầu theo dõi", (s, e) => StartMonitor(), true);
        btnStop = Btn("Dừng theo dõi / Hủy tắt máy", (s, e) =>
        {
            bool pending = claudeShutdownAt != null;
            if (pending) Power.Cancel(); // chỉ hủy lịch của chính tab này
            StopMonitor(pending ? "Đã hủy tắt máy." : "Đã dừng theo dõi.");
        });
        btnStop.Enabled = false;
        Card status;
        lblClaude = Status("Chưa theo dõi.", out status);
        lvSessions = new ListView { View = View.Details, FullRowSelect = true, Size = new Size(ContentW - 32, 112), HeaderStyle = ColumnHeaderStyle.Nonclickable,
            BorderStyle = BorderStyle.None, Margin = new Padding(3, 2, 3, 0) };
        lvSessions.Columns.Add("Phiên", 140);
        lvSessions.Columns.Add("Trạng thái", 220);
        lvSessions.Columns.Add("Cập nhật", 140);

        col.Controls.Add(Hint("Tự tắt máy khi mọi phiên Claude Code đã xong việc."));
        col.Controls.Add(CardOf("Cài đặt",
            Row(lblHook, Btn("Cài / cập nhật hook", (s, e) => SetHooks(true)), Btn("Gỡ hook", (s, e) => SetHooks(false))),
            Row(Text_("Tắt máy sau khi Claude xong việc"), nIdle, Text_("phút")),
            Row(cbWait, nWait, Text_("phút"))));
        col.Controls.Add(Row(btnStart, btnStop));
        col.Controls.Add(status);
        col.Controls.Add(CardOf("Phiên Claude Code", lvSessions));
        RefreshHookLabel();
        return page;
    }

    void RefreshHookLabel()
    {
        int st = Claude.HookStatus();
        lblHook.Text = st == 2 ? "Hook: đã cài ✔" : st == 1 ? "Hook: bản cũ / vị trí cũ, cần cập nhật" : "Hook: chưa cài";
        lblHook.ForeColor = st == 2 ? Color.FromArgb(22, 101, 52) : Color.FromArgb(153, 27, 27);
        lblHook.BackColor = st == 2 ? Color.FromArgb(220, 252, 231) : Color.FromArgb(254, 226, 226);
    }

    void SetHooks(bool install)
    {
        try { Claude.SetHooks(install); }
        catch (Exception ex) { MessageBox.Show("Không sửa được settings.json: " + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); }
        RefreshHookLabel();
    }

    void StartMonitor()
    {
        if (Claude.HookStatus() != 2)
        {
            var r = MessageBox.Show("Hook chưa được cài nên app chỉ đoán được Claude rảnh sau 30 phút không hoạt động.\n\nCài hook ngay? (Các phiên Claude mở sau khi cài sẽ được theo dõi chính xác.)",
                Text, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (r == DialogResult.Cancel) return;
            if (r == DialogResult.Yes) SetHooks(true);
        }
        if (normalTarget != null)
        {
            // Windows chỉ giữ một lịch tắt máy tại một thời điểm.
            if (!Confirm("Đang có hẹn giờ tắt máy thông thường lúc " + normalTarget.Value.ToString("HH:mm dd/MM") + ". Theo dõi Claude Code sẽ hủy hẹn giờ đó. Tiếp tục?")) return;
            Power.Cancel();
            normalTarget = null;
            lblNormal.Text = "Đã hủy: chuyển sang hẹn giờ theo Claude Code.";
        }
        monitoring = true;
        monitorStart = DateTime.Now;
        claudeShutdownAt = null;
        lblClaude.Text = "Đang theo dõi…";
        RefreshState();
        ScanClaude();
    }

    // Dừng theo dõi và quên lịch của tab Claude (không gọi shutdown /a: người gọi tự quyết).
    void StopMonitor(string status)
    {
        monitoring = false;
        claudeShutdownAt = null;
        if (lblClaude != null) lblClaude.Text = status;
        RefreshState();
    }

    void ScanClaude()
    {
        var states = Claude.ReadStates();
        lvSessions.BeginUpdate();
        lvSessions.Items.Clear();
        foreach (var s in states.OrderByDescending(x => x.Time))
        {
            string vn = s.State == "busy" ? "Đang làm việc" : s.State == "done" ? "Đã xong" : s.State == "waiting" ? "Chờ bạn duyệt quyền" : s.State;
            lvSessions.Items.Add(new ListViewItem(new[] { s.Id.Substring(0, Math.Min(8, s.Id.Length)), vn, s.Time.ToString("HH:mm:ss") }));
        }
        lvSessions.EndUpdate();
        if (!monitoring) return;

        bool hooked = states.Any(s => s.Time > monitorStart);
        bool hooksOn = Claude.HookStatus() == 2;
        double? left = Claude.SecondsLeft(states, hooked ? (DateTime?)null : Claude.LastTranscript(), monitorStart, DateTime.Now,
            (double)nIdle.Value, cbWait.Checked ? (double)nWait.Value : -1, hooksOn);
        if (left == null) lblClaude.Text = "Claude đang làm việc…";
        else if (left > 0) lblClaude.Text = "Claude rảnh, tắt máy sau " + Fmt(left.Value) + (hooked || hooksOn ? "" : " (chế độ dự phòng)");
        else
        {
            monitoring = false;
            if (Power.Schedule(60, "Claude Code đã xong việc. Máy sẽ tắt sau 60 giây. Mở app và bấm Hủy tắt máy để hủy."))
                claudeShutdownAt = DateTime.Now.AddSeconds(60);
            else
                lblClaude.Text = "Không đặt được lịch tắt máy.";
            RefreshState();
            OnTick();
        }
    }

    // ---------- Chung ----------
    void OnTick()
    {
        if (normalTarget != null)
        {
            double left = (normalTarget.Value - DateTime.Now).TotalSeconds;
            lblNormal.Text = "Máy sẽ tắt lúc " + normalTarget.Value.ToString("HH:mm dd/MM") + ", còn " + Fmt(left);
        }
        if (claudeShutdownAt != null)
            lblClaude.Text = "Claude đã xong việc. Máy tắt sau " + Fmt((claudeShutdownAt.Value - DateTime.Now).TotalSeconds) + ", bấm \"Dừng theo dõi / Hủy tắt máy\" để hủy.";
        if (lvSessions != null && tickCount++ % 5 == 0) ScanClaude();
    }

    // Đồng bộ nút bấm + giữ máy thức theo trạng thái hiện tại.
    void RefreshState()
    {
        if (btnStart != null)
        {
            btnStart.Enabled = !monitoring;
            btnStop.Enabled = monitoring || claudeShutdownAt != null;
        }
        Power.KeepAwake(monitoring || normalTarget != null || claudeShutdownAt != null);
    }

    void OnClosing(object sender, FormClosingEventArgs e)
    {
        if (monitoring && MessageBox.Show("Đang theo dõi Claude Code. Đóng app sẽ dừng theo dõi (máy sẽ không tự tắt). Vẫn đóng?",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.No)
            e.Cancel = true;
    }
}
