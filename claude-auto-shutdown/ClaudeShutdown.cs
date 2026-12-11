// Hẹn giờ tắt máy: tab thường (mọi máy Windows) + tab Claude Code (chỉ khi máy có Claude).
// Biên dịch bằng build.bat (csc của .NET Framework 4, có sẵn trên Windows 10/11). Viết theo C# 5.
// Cùng một exe:  (không tham số) = giao diện | --hook = hook của Claude Code | --install / --uninstall = cài/gỡ hook | --selftest
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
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
class MainForm : Form
{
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
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(560, 470);

        var tabs = new TabControl { Dock = DockStyle.Fill, Padding = new Point(14, 6), ImageList = TabIcons() };
        tabs.TabPages.Add(BuildNormalTab());
        tabs.TabPages.Add(BuildClaudeTab());
        tabs.TabPages[0].ImageIndex = 0;
        tabs.TabPages[1].ImageIndex = 1;
        Controls.Add(tabs);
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

    static FlowLayoutPanel Column()
    {
        return new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(14), AutoScroll = true };
    }

    static FlowLayoutPanel Row(params Control[] cs)
    {
        var r = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0, 4, 0, 4) };
        r.Controls.AddRange(cs);
        return r;
    }

    static Label Text_(string t, bool bold = false)
    {
        var l = new Label { Text = t, AutoSize = true, Margin = new Padding(3, 7, 3, 3), MaximumSize = new Size(500, 0) };
        if (bold) l.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
        return l;
    }

    static NumericUpDown Num(int min, int max, int value)
    {
        return new NumericUpDown { Minimum = min, Maximum = max, Value = value, Width = 64 };
    }

    static Button Btn(string t, EventHandler click)
    {
        var b = new Button { Text = t, AutoSize = true, Padding = new Padding(8, 2, 8, 2) };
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
        var page = new TabPage("Hẹn giờ tắt máy thông thường");
        var col = Column();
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
        lblNormal = Text_("Chưa hẹn giờ.", true);

        col.Controls.Add(Text_("Chọn thời điểm tắt máy:"));
        col.Controls.Add(Row(rbAfter, nHours, Text_("giờ"), nMinutes, Text_("phút")));
        col.Controls.Add(Row(rbAt, dtAt, Text_("(nếu giờ này đã qua thì là ngày mai)")));
        col.Controls.Add(Row(Btn("Bắt đầu hẹn giờ", StartNormal), Btn("Hủy hẹn giờ", (s, e) => CancelNormal())));
        col.Controls.Add(lblNormal);
        col.Controls.Add(Text_("Lịch tắt máy do Windows giữ, vẫn chạy kể cả khi bạn đóng app. Mở lại app và bấm \"Hủy hẹn giờ\" để hủy."));
        page.Controls.Add(col);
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
        var page = new TabPage("Hẹn giờ tắt máy dành cho Claude Code");
        var col = Column();
        page.Controls.Add(col);
        if (!Claude.IsInstalled())
        {
            col.Controls.Add(Text_("Không tìm thấy Claude trên máy này.", true));
            col.Controls.Add(Text_("Tính năng này chỉ dùng được khi máy đã cài Claude Code hoặc ứng dụng Claude. Bạn vẫn dùng được tab \"Hẹn giờ tắt máy thông thường\"."));
            return page;
        }

        lblHook = Text_("");
        nIdle = Num(1, 600, 2);
        cbWait = new CheckBox { Text = "Vẫn tắt khi Claude chờ bạn duyệt quyền quá", AutoSize = true, Margin = new Padding(3, 6, 3, 3) };
        nWait = Num(1, 600, 15);
        btnStart = Btn("Bắt đầu theo dõi", (s, e) => StartMonitor());
        btnStop = Btn("Dừng theo dõi / Hủy tắt máy", (s, e) =>
        {
            bool pending = claudeShutdownAt != null;
            if (pending) Power.Cancel(); // chỉ hủy lịch của chính tab này
            StopMonitor(pending ? "Đã hủy tắt máy." : "Đã dừng theo dõi.");
        });
        btnStop.Enabled = false;
        lblClaude = Text_("Chưa theo dõi.", true);
        lvSessions = new ListView { View = View.Details, FullRowSelect = true, Size = new Size(510, 130), HeaderStyle = ColumnHeaderStyle.Nonclickable };
        lvSessions.Columns.Add("Phiên", 140);
        lvSessions.Columns.Add("Trạng thái", 200);
        lvSessions.Columns.Add("Cập nhật", 140);

        col.Controls.Add(Text_("Tự tắt máy khi mọi phiên Claude Code đã xong việc."));
        col.Controls.Add(Row(lblHook, Btn("Cài / cập nhật hook", (s, e) => SetHooks(true)), Btn("Gỡ hook", (s, e) => SetHooks(false))));
        col.Controls.Add(Row(Text_("Tắt máy sau khi Claude xong việc"), nIdle, Text_("phút")));
        col.Controls.Add(Row(cbWait, nWait, Text_("phút")));
        col.Controls.Add(Row(btnStart, btnStop));
        col.Controls.Add(lblClaude);
        col.Controls.Add(lvSessions);
        RefreshHookLabel();
        return page;
    }

    void RefreshHookLabel()
    {
        int st = Claude.HookStatus();
        lblHook.Text = st == 2 ? "Hook: đã cài ✔" : st == 1 ? "Hook: bản cũ / vị trí cũ, cần cập nhật" : "Hook: chưa cài";
        lblHook.ForeColor = st == 2 ? Color.DarkGreen : Color.DarkRed;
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
