// Launcher cho app tải video YouTube, Facebook & TikTok (không có cửa sổ console).
// - Giải nén mã nguồn app (nhúng sẵn trong .exe) vào %LOCALAPPDATA%\FBTikTokDownloader
// - Nếu thiếu: tự tải Python embeddable (python.org), pip (bootstrap.pypa.io) và
//   các thư viện (flask, yt-dlp, imageio-ffmpeg) từ PyPI
// - Mỗi ngày tự cập nhật yt-dlp một lần (các nền tảng hay đổi cách hoạt động)
// - Máy chủ chạy ẩn, chỉ có biểu tượng dưới khay hệ thống; đóng cửa sổ app là tắt máy chủ.
// - Nhật ký: %LOCALAPPDATA%\FBTikTokDownloader\launcher.log
// Biên dịch bằng csc.exe có sẵn trong Windows (.NET Framework 4.x, C# 5).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Management;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Win32;

[assembly: AssemblyTitle("ManhNT Video Downloader")]
[assembly: AssemblyProduct("ManhNT Video Downloader")]
// Phiên bản phát hành: đổi ở đây và ở dòng "Phiên bản" trong static\index.html (release.ps1 kiểm tra 2 chỗ khớp nhau)
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

static class Launcher
{
    const string AppName = "ManhNT Video Downloader"; // tên ở khay hệ thống, tiêu đề hộp thoại và shortcut
    const string ShortcutName = AppName;
    static readonly string[] OldShortcutNames = { "Tải video Facebook & TikTok", "Hỗ trợ tải video", "Video-Downloader" }; // tên cũ: xoá để không còn 2 shortcut
    const string PyVersion = "3.12.8";
    const string PyTag = "python312";
    static readonly string PyZipUrl =
        "https://www.python.org/ftp/python/" + PyVersion + "/python-" + PyVersion + "-embed-amd64.zip";
    const string GetPipUrl = "https://bootstrap.pypa.io/get-pip.py";

    static string AppDir, PyDir, PyExe, SrcDir, BrowserProfile, PortFile, LogFile, DownloadsDir;
    static NotifyIcon tray;
    static Control ui;                 // để gọi về luồng giao diện từ luồng nền
    static ToolStripMenuItem openItem;
    static Process server;
    static string appUrl;
    static readonly object logLock = new object();

    [STAThread]
    static int Main(string[] args)
    {
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
        AppDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                              "FBTikTokDownloader");
        PyDir = Path.Combine(AppDir, "python");
        PyExe = Path.Combine(PyDir, "python.exe");
        SrcDir = Path.Combine(AppDir, "app");
        BrowserProfile = Path.Combine(AppDir, "browser");
        PortFile = Path.Combine(AppDir, "port.txt");
        LogFile = Path.Combine(AppDir, "launcher.log");
        // Thư mục lưu mặc định khi người dùng không chọn thư mục (Desktop thật, kể cả khi bị OneDrive chuyển hướng)
        DownloadsDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                                    "Video-Download");
        Directory.CreateDirectory(AppDir);

        SetProcessDPIAware(); // vẽ đúng độ phân giải màn hình: icon khay, hộp chọn thư mục không bị mờ
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        if (args.Length > 0 && args[0] == "--pick-folder")
            return PickFolder(args.Length > 1 ? args[1] : DownloadsDir);

        // Mở thẳng exe trong file ZIP: Windows giải nén tạm vào %TEMP% -> shortcut trỏ vào đó sẽ hỏng khi Temp bị dọn
        if (Application.ExecutablePath.StartsWith(Path.GetTempPath(), StringComparison.OrdinalIgnoreCase))
        {
            MessageBox.Show("Bạn đang chạy ứng dụng ngay bên trong file ZIP.\n\n" +
                            "Hãy giải nén file ZIP ra một thư mục (chuột phải file ZIP -> Extract All...), " +
                            "rồi chạy Video-Downloader.exe trong thư mục vừa giải nén.",
                            AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }

        // Chỉ chạy một bản: mở lần nữa thì chỉ mở lại cửa sổ app
        bool first;
        using (var mutex = new Mutex(true, @"Local\FBTikTokDownloader", out first))
        {
            if (!first) return OpenExistingInstance();

            try { File.WriteAllText(LogFile, ""); } catch { }
            bool reinstall = args.Length > 0 && args[0] == "--reinstall";
            CreateKillOnCloseJob();

            ui = new Control();
            IntPtr forceHandle = ui.Handle;
            CreateTray();

            var worker = new Thread(delegate() { Worker(reinstall); });
            worker.IsBackground = true;
            worker.Start();

            Application.Run();

            tray.Visible = false;
            tray.Dispose();
            StopServer();
            try { File.Delete(PortFile); } catch { }
            return 0;
        }
    }

    static int OpenExistingInstance()
    {
        string url = File.Exists(PortFile) ? File.ReadAllText(PortFile).Trim() : null;
        if (url != null && ServerResponds(url)) OpenAppWindow(url);
        else MessageBox.Show("Ứng dụng đang khởi động, vui lòng chờ trong giây lát.", AppName,
                             MessageBoxButtons.OK, MessageBoxIcon.Information);
        return 0;
    }

    // ---------- Biểu tượng khay hệ thống ----------
    static void CreateTray()
    {
        var menu = new ContextMenuStrip();
        openItem = new ToolStripMenuItem("Mở cửa sổ ứng dụng", null, delegate { if (appUrl != null) OpenAppWindow(appUrl); });
        openItem.Enabled = false;
        openItem.Font = new Font(openItem.Font, FontStyle.Bold);
        menu.Items.Add(openItem);
        menu.Items.Add(new ToolStripMenuItem("Mở thư mục video đã tải", null, delegate
        {
            Directory.CreateDirectory(DownloadsDir);
            Process.Start("explorer.exe", Quote(DownloadsDir));
        }));
        menu.Items.Add(new ToolStripMenuItem("Xem nhật ký", null, delegate { Process.Start("notepad.exe", Quote(LogFile)); }));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Gỡ cài đặt...", null, delegate { Uninstall(); }));
        menu.Items.Add(new ToolStripMenuItem("Thoát", null, delegate { CloseAppWindow(); ExitApp(); }));

        tray = new NotifyIcon();
        tray.Icon = LoadIcon();
        tray.Text = AppName;
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += delegate { if (appUrl != null) OpenAppWindow(appUrl); };
        tray.Visible = true;
    }

    static Icon LoadIcon()
    {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
        {
            if (s != null) return new Icon(s, SystemInformation.SmallIconSize);
        }
        return Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    }

    // Ẩn icon khay TRƯỚC khi thoát: sau Application.Exit cửa sổ ẩn của NotifyIcon đã bị huỷ nên Windows không xoá được icon (icon "ma" còn lại đến khi rê chuột qua).
    static void ExitApp()
    {
        tray.Visible = false;
        Application.Exit();
    }

    static void OnUi(MethodInvoker action)
    {
        try { ui.BeginInvoke(action); } catch { }
    }

    static void Status(string msg)
    {
        Log("> " + msg);
        string text = msg.Length > 63 ? msg.Substring(0, 60) + "..." : msg;
        OnUi(delegate { tray.Text = text; if (progressForm != null) progressStep.Text = msg; });
    }

    // ---------- Cửa sổ tiến trình khi cài phần mềm hỗ trợ ----------
    static Form progressForm;  // chỉ đụng tới trên luồng giao diện
    static Label progressStep, progressDetail;
    static ProgressBar progressBar;

    static void ShowProgress()
    {
        OnUi(delegate
        {
            var f = new Form { Text = AppName + " – Đang cài phần mềm hỗ trợ", Font = SystemFonts.MessageBoxFont,
                               FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false,
                               StartPosition = FormStartPosition.CenterScreen, Icon = LoadIcon(),
                               AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink };
            int u = f.Font.Height, w = u * 28;
            var grid = new TableLayoutPanel { AutoSize = true, ColumnCount = 1, Padding = new Padding(u) };
            progressStep = new Label { Text = "Đang chuẩn bị...", AutoSize = true, Font = new Font(f.Font, FontStyle.Bold) };
            progressBar = new ProgressBar { Size = new Size(w, u + u / 2), Style = ProgressBarStyle.Marquee,
                                            Margin = new Padding(0, u / 2, 0, u / 4) };
            progressDetail = new Label { AutoSize = false, AutoEllipsis = true, Size = new Size(w, u + 4),
                                         ForeColor = SystemColors.GrayText };
            var note = new Label { AutoSize = true, MaximumSize = new Size(w, 0), Margin = new Padding(0, u / 2, 0, 0),
                                   Text = "Lần đầu mất khoảng 1–2 phút và cần kết nối Internet. " +
                                          "Cửa sổ ứng dụng sẽ tự mở khi cài xong." };
            var cancel = new Button { Text = "Huỷ cài đặt", AutoSize = true, MinimumSize = new Size(u * 6, u * 2),
                                      Anchor = AnchorStyles.Right, Margin = new Padding(0, u, 0, 0) };
            cancel.Click += delegate { f.Close(); };
            grid.Controls.Add(progressStep);
            grid.Controls.Add(progressBar);
            grid.Controls.Add(progressDetail);
            grid.Controls.Add(note);
            grid.Controls.Add(cancel);
            f.Controls.Add(grid);
            f.CancelButton = cancel;
            // Người dùng bấm Huỷ/X: hỏi lại; đồng ý thì thoát app (Job Object tắt luôn pip đang chạy)
            f.FormClosing += delegate(object s, FormClosingEventArgs e)
            {
                if (progressForm == null) return; // đóng từ code khi cài xong/lỗi
                if (!YesNoDialog(AppName + " – Huỷ cài đặt",
                        "Huỷ cài đặt thì ứng dụng sẽ thoát. Lần mở sau ứng dụng sẽ hỏi cài lại.\n\nBạn có chắc muốn huỷ không?",
                        "Huỷ cài đặt", "Tiếp tục cài"))
                { e.Cancel = true; return; }
                Log("Người dùng huỷ cài đặt -> thoát.");
                quitting = true;
                progressForm = null;
                ExitApp();
            };
            progressForm = f;
            f.Show();
            f.Activate();
        });
    }

    // pct < 0: chưa biết tiến độ (chạy vòng lặp)
    static void ProgressPercent(int pct)
    {
        OnUi(delegate
        {
            if (progressForm == null) return;
            progressBar.Style = pct < 0 ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
            if (pct >= 0) progressBar.Value = Math.Min(pct, 100);
        });
    }

    static void ProgressDetail(string line)
    {
        line = line.Trim();
        if (line.Length == 0) return;
        OnUi(delegate { if (progressForm != null) progressDetail.Text = line; });
    }

    static void CloseProgress()
    {
        OnUi(delegate { if (progressForm != null) { Form f = progressForm; progressForm = null; f.Close(); } });
    }

    // Gỡ cài đặt (menu khay): tắt hết tiến trình của app, xoá shortcut + thư mục dữ liệu. Video đã tải giữ nguyên.
    static volatile bool quitting;  // đang gỡ cài đặt hoặc huỷ cài -> không báo lỗi khi tiến trình con bị tắt

    static void Uninstall()
    {
        if (appUrl == null) // đang cài: luồng nền (tải Python...) sẽ tạo lại thư mục vừa xoá
        {
            MessageBox.Show("Ứng dụng đang cài đặt hoặc khởi động. Hãy chờ cửa sổ ứng dụng mở xong rồi gỡ cài đặt.",
                            AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        Log("Gỡ cài đặt: hỏi xác nhận.");
        if (!YesNoDialog(AppName + " – Gỡ cài đặt",
                "Gỡ cài đặt sẽ xoá shortcut ngoài Desktop và toàn bộ thư mục dữ liệu của ứng dụng " +
                "(Python, thư viện, nhật ký):\n" + AppDir +
                "\n\nVideo đã tải (thư mục " + DownloadsDir + " và các thư mục bạn tự chọn) vẫn được giữ nguyên." +
                "\n\nBạn có chắc muốn gỡ cài đặt không?", "Gỡ cài đặt", "Không"))
        {
            Log("Gỡ cài đặt: người dùng chọn Không.");
            return;
        }
        Log("Gỡ cài đặt: bắt đầu.");
        quitting = true;  // để luồng nền không báo "máy chủ dừng đột ngột" khi bị tắt dưới đây
        CloseAppWindow();
        if (job != IntPtr.Zero) TerminateJobObject(job, 0); // máy chủ, pip, ffmpeg
        StopServer();

        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        foreach (string name in OldShortcutNames)
            try { File.Delete(Path.Combine(desktop, name + ".lnk")); } catch { }
        try { File.Delete(Path.Combine(desktop, ShortcutName + ".lnk")); } catch { }

        // Tiến trình vừa bị tắt cần chốc lát để Windows nhả file -> thử lại vài lần
        string error = null;
        for (int i = 0; i < 20; i++)
        {
            try { if (Directory.Exists(AppDir)) Directory.Delete(AppDir, true); error = null; break; }
            catch (Exception ex) { error = ex.Message; CloseAppWindow(); Thread.Sleep(500); } // Edge có thể vừa sinh tiến trình mới giữ file hồ sơ
        }
        if (error != null) Log("Gỡ cài đặt: chưa xoá hết thư mục: " + error);
        if (error == null)
            MessageBox.Show("Đã gỡ cài đặt xong. Bạn có thể xoá file " + Path.GetFileName(Application.ExecutablePath) +
                            " nếu không dùng nữa.", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
        else
            MessageBox.Show("Chưa xoá được hết thư mục:\n" + AppDir + "\n\n(" + error + ")\n\nHãy khởi động lại máy rồi tự xoá thư mục này.",
                            AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        ExitApp();
    }

    static void Fail(string msg)
    {
        if (quitting) return;
        Log("LỖI: " + msg);
        ui.Invoke((MethodInvoker)delegate
        {
            if (progressForm != null) { Form f = progressForm; progressForm = null; f.Close(); }
            MessageBox.Show(msg + "\n\nXem chi tiết trong nhật ký:\n" + LogFile, AppName,
                            MessageBoxButtons.OK, MessageBoxIcon.Error);
            ExitApp();
        });
    }

    // Hỏi người dùng có đồng ý tự tải các thành phần còn thiếu không (Có = tải, Không = thoát app)
    static bool AskInstall(bool needPython)
    {
        string what = needPython
            ? "Máy tính chưa có các phần mềm hỗ trợ cần thiết để ứng dụng hoạt động:\n\n" +
              "  • Python " + PyVersion + " (bản thu gọn, chỉ dùng riêng cho ứng dụng)\n" +
              "  • Thư viện tải video: yt-dlp, curl_cffi, Flask\n" +
              "  • ffmpeg (ghép hình + tiếng, tách MP3)\n\n" +
              "Dung lượng tải về khoảng 80 MB (chiếm khoảng 170 MB ổ đĩa), mất khoảng 1–2 phút " +
              "và cần kết nối Internet.\n"
            : "Các thư viện hỗ trợ của ứng dụng (yt-dlp, curl_cffi, Flask, ffmpeg) còn thiếu hoặc cần cập nhật " +
              "lên phiên bản mới. Việc này cần kết nối Internet và mất khoảng 1 phút.\n";
        string msg = what + "\nMọi thứ được lưu riêng trong thư mục:\n" + AppDir +
                     "\n\nBạn có đồng ý để ứng dụng tự động tải về và cài đặt không?\n" +
                     "Chọn \"Không\" thì ứng dụng sẽ thoát; bạn có thể mở lại để cài sau.";
        bool ok = false;
        ui.Invoke((MethodInvoker)delegate { ok = YesNoDialog(AppName + " – Cần cài thêm phần mềm hỗ trợ", msg, "Có", "Không"); });
        return ok;
    }

    // MessageBox dùng chữ "Yes/No" theo ngôn ngữ Windows -> tự dựng hộp thoại để nút luôn là tiếng Việt
    static bool YesNoDialog(string title, string text, string yesText, string noText)
    {
        using (var f = new Form())
        {
            f.Text = title;
            f.Font = SystemFonts.MessageBoxFont;
            f.FormBorderStyle = FormBorderStyle.FixedDialog;
            f.MaximizeBox = f.MinimizeBox = false;
            f.StartPosition = FormStartPosition.CenterScreen;
            f.TopMost = true;
            f.Icon = LoadIcon();
            f.AutoSize = true;
            f.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            int u = f.Font.Height; // đơn vị theo cỡ chữ -> đúng tỉ lệ ở mọi mức phóng to màn hình

            var grid = new TableLayoutPanel { AutoSize = true, ColumnCount = 2, RowCount = 2, Padding = new Padding(u) };
            var pic = new PictureBox { Image = SystemIcons.Warning.ToBitmap(), SizeMode = PictureBoxSizeMode.AutoSize,
                                       Margin = new Padding(0, 0, u, 0) };
            var lbl = new Label { Text = text, AutoSize = true, MaximumSize = new Size(u * 30, 0) };
            var buttons = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.RightToLeft,
                                                Dock = DockStyle.Fill, Margin = new Padding(0, u, 0, 0) };
            var no = new Button { Text = noText, DialogResult = DialogResult.No, AutoSize = true, MinimumSize = new Size(u * 6, u * 2) };
            var yes = new Button { Text = yesText, DialogResult = DialogResult.Yes, AutoSize = true, MinimumSize = new Size(u * 6, u * 2) };
            buttons.Controls.Add(no);
            buttons.Controls.Add(yes);
            grid.Controls.Add(pic, 0, 0);
            grid.Controls.Add(lbl, 1, 0);
            grid.Controls.Add(buttons, 0, 1);
            grid.SetColumnSpan(buttons, 2);
            f.Controls.Add(grid);
            f.AcceptButton = yes;  // Enter = Có
            f.CancelButton = no;   // Esc hoặc nút X = Không
            f.Shown += (s, e) => yes.Focus();  // "Không" thêm trước nên mặc định nhận focus
            return f.ShowDialog() == DialogResult.Yes;
        }
    }

    // ---------- Luồng nền: cài đặt + chạy máy chủ ----------
    static void Worker(bool reinstall)
    {
        try
        {
            ExtractAppFiles();
            CreateDesktopShortcut();
            bool needPython = !File.Exists(PyExe);
            bool firstRun = needPython || reinstall || PackagesOutdated();
            // Máy thiếu thành phần: hỏi trước khi tự tải (--reinstall là người dùng đã chủ động yêu cầu)
            if (firstRun && !reinstall && !AskInstall(needPython))
            {
                Log("Người dùng không đồng ý tải thành phần cần thiết -> thoát.");
                OnUi(ExitApp);
                return;
            }
            if (firstRun) ShowProgress();
            EnsurePython();
            EnsurePackages(reinstall);
            StartServer();
        }
        catch (Exception ex)
        {
            Fail("Không khởi động được ứng dụng: " + ex.Message +
                 "\n\nHãy kiểm tra kết nối mạng rồi mở lại. Nếu vẫn lỗi, xoá thư mục:\n" + AppDir);
            return;
        }

        OpenAppWindow(appUrl);
        CloseProgress();
        OnUi(delegate { openItem.Enabled = true; tray.Text = AppName + " – đang chạy"; });

        if (AppBrowser() != null) WatchAppWindow();
        else server.WaitForExit(); // trình duyệt mặc định: không theo dõi được, tắt từ khay

        if (server.HasExited && server.ExitCode != 0)
            Fail("Máy chủ của ứng dụng bị dừng đột ngột (mã " + server.ExitCode + "). " +
                 "Hãy mở lại ứng dụng; nếu vẫn lỗi, chạy file .exe với tham số --reinstall.");
        else
            OnUi(ExitApp);
    }

    // Edge/Chrome giữ file "lockfile" trong thư mục hồ sơ khi còn cửa sổ mở; file được giải phóng khi đóng hết.
    static void WatchAppWindow()
    {
        string lockFile = Path.Combine(BrowserProfile, "lockfile");
        for (int i = 0; i < 60 && !IsLocked(lockFile); i++) Thread.Sleep(500);
        if (!IsLocked(lockFile))
        {
            Log("Không theo dõi được cửa sổ app; ứng dụng chạy tiếp dưới khay hệ thống.");
            server.WaitForExit();
            return;
        }
        while (IsLocked(lockFile) && !server.HasExited)
        {
            ApplyWindowIcons();
            Thread.Sleep(1000);
        }
        Log("Cửa sổ app đã đóng -> tắt máy chủ.");
    }

    static bool IsLocked(string path)
    {
        if (!File.Exists(path)) return false;
        try { using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) return false; }
        catch (IOException) { return true; }
        catch (UnauthorizedAccessException) { return true; }
    }

    // Mỗi lần mở: Desktop chưa có shortcut thì tạo (lại); có rồi thì chỉ cập nhật khi icon hoặc đường dẫn exe đã đổi.
    static void CreateDesktopShortcut()
    {
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string lnk = Path.Combine(desktop, ShortcutName + ".lnk");
        try
        {
            foreach (string old in OldShortcutNames)
            {
                string oldLnk = Path.Combine(desktop, old + ".lnk");
                if (File.Exists(oldLnk)) { File.Delete(oldLnk); Log("Đã xoá shortcut tên cũ: " + oldLnk); }
            }

            // Icon lấy thẳng từ exe (đã nhúng app.ico): file .ico riêng trong AppData từng bị Explorer hiện trắng sau khi gỡ/cài lại
            foreach (string old in Directory.GetFiles(AppDir, "icon-*.ico")) File.Delete(old); // dọn file icon của bản cũ
            string iconLocation = Application.ExecutablePath + ",0";

            // WScript.Shell không mở/lưu được tên file có dấu -> làm trên bản tên không dấu rồi chép ra Desktop
            bool exists = File.Exists(lnk);
            string tmp = Path.Combine(AppDir, "shortcut.lnk");
            if (exists) File.Copy(lnk, tmp, true);
            else if (File.Exists(tmp)) File.Delete(tmp);
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object sc = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { tmp });
            Type t = sc.GetType();
            // Có rồi: chỉ ghi lại khi icon đổi hoặc exe đã đổi tên/chỗ (shortcut trỏ sai file)
            bool changed = !exists
                || !string.Equals((string)t.InvokeMember("IconLocation", BindingFlags.GetProperty, null, sc, null),
                                  iconLocation, StringComparison.OrdinalIgnoreCase)
                || !string.Equals((string)t.InvokeMember("TargetPath", BindingFlags.GetProperty, null, sc, null),
                                  Application.ExecutablePath, StringComparison.OrdinalIgnoreCase);
            if (changed)
            {
                t.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { Application.ExecutablePath });
                t.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc,
                               new object[] { Path.GetDirectoryName(Application.ExecutablePath) });
                t.InvokeMember("IconLocation", BindingFlags.SetProperty, null, sc, new object[] { iconLocation });
                t.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
            }
            Marshal.ReleaseComObject(sc);
            Marshal.ReleaseComObject(shell);
            if (changed)
            {
                File.Copy(tmp, lnk, true);
                SHChangeNotify(0x2000, 0x0005, lnk, IntPtr.Zero); // SHCNE_UPDATEITEM, SHCNF_PATHW: Desktop vẽ lại icon
                Log((exists ? "Đã cập nhật shortcut: " : "Đã tạo shortcut: ") + lnk);
            }
            File.Delete(tmp);
        }
        catch (Exception ex)
        {
            Exception inner = ex.InnerException ?? ex;
            Log("Không tạo được shortcut ngoài Desktop: " + inner.Message);
        }
    }

    // ---------- 1. Giải nén mã nguồn app nhúng trong exe ----------
    static void ExtractAppFiles()
    {
        Directory.CreateDirectory(Path.Combine(SrcDir, "static"));
        WriteResource("app.py", Path.Combine(SrcDir, "app.py"));
        WriteResource("requirements.txt", Path.Combine(SrcDir, "requirements.txt"));
        WriteResource("index.html", Path.Combine(SrcDir, "static", "index.html"));
    }

    static void WriteResource(string name, string dest)
    {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (s == null) throw new Exception("Thiếu tài nguyên nhúng: " + name);
            using (var ms = new MemoryStream())
            {
                s.CopyTo(ms);
                byte[] data = ms.ToArray();
                if (File.Exists(dest) && BytesEqual(File.ReadAllBytes(dest), data)) return;
                File.WriteAllBytes(dest, data);
            }
        }
    }

    static bool BytesEqual(byte[] a, byte[] b)
    {
        if (a.Length != b.Length) return false;
        for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
        return true;
    }

    // ---------- 2. Python ----------
    static void EnsurePython()
    {
        if (File.Exists(PyExe) && File.Exists(Path.Combine(PyDir, "Scripts", "pip.exe")))
        {
            Log("Python: đã có.");
            return;
        }

        if (!File.Exists(PyExe))
        {
            Status("Đang tải Python " + PyVersion + "...");
            string zip = Path.Combine(AppDir, "python-embed.zip");
            Download(PyZipUrl, zip, "Đang tải Python");
            if (Directory.Exists(PyDir)) Directory.Delete(PyDir, true);
            ZipFile.ExtractToDirectory(zip, PyDir);
            File.Delete(zip);

            // Bản embeddable mặc định tắt site-packages -> bật lại để pip hoạt động
            string pth = Path.Combine(PyDir, PyTag + "._pth");
            File.WriteAllText(pth, PyTag + ".zip\r\n.\r\nLib\\site-packages\r\nimport site\r\n");
        }

        Status("Đang cài pip...");
        string getPip = Path.Combine(AppDir, "get-pip.py");
        Download(GetPipUrl, getPip, "Đang tải pip");
        Exec(PyExe, Quote(getPip) + " --no-warn-script-location --disable-pip-version-check", "Cài pip thất bại.");
        File.Delete(getPip);
    }

    // ---------- 3. Thư viện Python ----------
    static string StampFile { get { return Path.Combine(AppDir, "packages.stamp"); } }
    static string Requirements { get { return Path.Combine(SrcDir, "requirements.txt"); } }

    static bool PackagesOutdated()
    {
        return !File.Exists(StampFile) || File.ReadAllText(StampFile).Trim() != Sha1(File.ReadAllText(Requirements));
    }

    static void EnsurePackages(bool force)
    {
        string upd = Path.Combine(AppDir, "ytdlp-updated.txt");
        string today = DateTime.Today.ToString("yyyy-MM-dd");

        if (force || PackagesOutdated())
        {
            Status("Đang cài thư viện (flask, yt-dlp, ffmpeg)...");
            Exec(PyExe, "-m pip install --disable-pip-version-check --no-warn-script-location -U -r " + Quote(Requirements),
                 "Cài thư viện thất bại.");
            File.WriteAllText(StampFile, Sha1(File.ReadAllText(Requirements)));
            File.WriteAllText(upd, today);
            return;
        }
        Log("Thư viện: đã có.");

        // Cập nhật yt-dlp mỗi ngày một lần; lỗi (mất mạng) thì bỏ qua
        if (!File.Exists(upd) || File.ReadAllText(upd).Trim() != today)
        {
            Status("Đang kiểm tra bản cập nhật bộ tải...");
            if (Run(PyExe, "-m pip install --disable-pip-version-check --no-warn-script-location -q -U \"yt-dlp[curl-cffi]\"") == 0)
                File.WriteAllText(upd, today);
            else
                Log("Không cập nhật được yt-dlp, dùng bản hiện có.");
        }
    }

    // ---------- 4. Máy chủ ----------
    static void StartServer()
    {
        int port = FreePort(5000);
        appUrl = "http://127.0.0.1:" + port + "/";
        var psi = HiddenProcess(PyExe, "-u " + Quote(Path.Combine(SrcDir, "app.py")));
        psi.WorkingDirectory = SrcDir;
        psi.EnvironmentVariables["PORT"] = port.ToString();
        psi.EnvironmentVariables["SAVE_DIR"] = DownloadsDir;
        psi.EnvironmentVariables["LAUNCHER_EXE"] = Application.ExecutablePath; // để máy chủ mở hộp chọn thư mục
        psi.EnvironmentVariables["PYTHONUTF8"] = "1";

        Status("Đang khởi động máy chủ...");
        server = StartLogged(psi);

        for (int i = 0; i < 120; i++)
        {
            if (server.HasExited) throw new Exception("Máy chủ dừng ngay khi khởi động (mã " + server.ExitCode + ").");
            if (ServerResponds(appUrl))
            {
                File.WriteAllText(PortFile, appUrl);
                Log("Máy chủ chạy tại " + appUrl);
                return;
            }
            Thread.Sleep(500);
        }
        throw new Exception("Máy chủ không phản hồi sau 60 giây.");
    }

    static void StopServer()
    {
        try { if (server != null && !server.HasExited) server.Kill(); } catch { }
    }

    static bool ServerResponds(string url)
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Timeout = 1000;
            using (req.GetResponse()) return true;
        }
        catch (WebException) { return false; }
    }

    static int FreePort(int preferred)
    {
        for (int port = preferred; port < preferred + 50; port++)
        {
            TcpListener l = null;
            try
            {
                l = new TcpListener(IPAddress.Loopback, port);
                l.Start();
                return port;
            }
            catch (SocketException) { }
            finally { if (l != null) l.Stop(); }
        }
        var any = new TcpListener(IPAddress.Loopback, 0);
        any.Start();
        int p2 = ((IPEndPoint)any.LocalEndpoint).Port;
        any.Stop();
        return p2;
    }

    // ---------- Cửa sổ app ----------
    // Mở bằng trình duyệt mặc định của máy. Nếu đó là trình duyệt nhân Chromium (Edge, Chrome, Cốc Cốc,
    // Brave...) thì mở cửa sổ riêng (chế độ --app), rộng/cao 75% màn hình, căn giữa.
    // Trình duyệt khác (Firefox...) không có chế độ này -> mở tab thường.
    static void OpenAppWindow(string url)
    {
        string browser = AppBrowser();
        try
        {
            if (browser == null) { Process.Start(url); return; }
            // Trình duyệt tính kích thước theo DIP (đã chia tỉ lệ phóng to của Windows), launcher thì theo pixel thật
            float scale;
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96f;
            Rectangle px = Screen.PrimaryScreen.WorkingArea;
            var wa = new Rectangle((int)(px.Left / scale), (int)(px.Top / scale),
                                   (int)(px.Width / scale), (int)(px.Height / scale));
            // Rộng 50% màn hình (tối thiểu 820 để giao diện không bị chật), cao 75%, căn giữa
            int w = Math.Min(wa.Width, Math.Max(wa.Width / 2, 820)), h = wa.Height * 3 / 4;
            int x = wa.Left + (wa.Width - w) / 2, y = wa.Top + (wa.Height - h) / 2;
            // Hồ sơ riêng để luôn tạo tiến trình mới; nếu dùng chung, Edge/Chrome đang mở sẽ bỏ qua kích thước
            string args = "--app=" + url +
                " --window-size=" + w + "," + h + " --window-position=" + x + "," + y +
                " --user-data-dir=" + Quote(BrowserProfile) +
                " --lang=vi --no-first-run --no-default-browser-check";
            Process bp = Process.Start(browser, args);
            // Lần đầu đây là tiến trình chính của trình duyệt (hồ sơ riêng); các lần sau chỉ là tiến trình chuyển tiếp
            if (bp != null && browserPid == 0) browserPid = bp.Id;
        }
        catch
        {
            try { Process.Start(url); } catch { }
        }
    }

    // Khi chọn "Thoát" ở khay: đóng luôn cửa sổ app (các tiến trình trình duyệt dùng hồ sơ riêng của app)
    static void CloseAppWindow()
    {
        try
        {
            string q = "SELECT ProcessId, CommandLine FROM Win32_Process";
            using (var searcher = new ManagementObjectSearcher(q))
            {
                foreach (ManagementObject mo in searcher.Get())
                {
                    string cmd = mo["CommandLine"] as string;
                    if (cmd == null || cmd.IndexOf(BrowserProfile, StringComparison.OrdinalIgnoreCase) < 0) continue;
                    try
                    {
                        Process bp = Process.GetProcessById(Convert.ToInt32(mo["ProcessId"]));
                        bp.Kill();
                        bp.WaitForExit(3000); // chờ Windows nhả file hồ sơ (gỡ cài đặt cần xoá thư mục này)
                    }
                    catch { }
                }
            }
        }
        catch (Exception ex) { Log("Không đóng được cửa sổ app: " + ex.Message); }
    }

    // Trình duyệt mặc định, nếu là loại hỗ trợ cửa sổ ứng dụng (--app); null nếu không phải.
    // Trình duyệt dùng favicon 16px phóng to cho icon trên taskbar nên bị mờ -> gán icon nét từ app.ico cho cửa sổ app.
    static int browserPid;
    static Icon bigIcon, smallIcon;

    static void ApplyWindowIcons()
    {
        if (browserPid == 0) return;
        try
        {
            if (bigIcon == null)
            {
                byte[] ico;
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                using (var ms = new MemoryStream()) { s.CopyTo(ms); ico = ms.ToArray(); }
                bigIcon = new Icon(new MemoryStream(ico), 64, 64);
                smallIcon = new Icon(new MemoryStream(ico), SystemInformation.SmallIconSize);
            }
            EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                if (pid == browserPid && IsWindowVisible(h) && GetWindowTextLength(h) > 0 &&
                    SendMessage(h, WM_GETICON, (IntPtr)1, IntPtr.Zero) != bigIcon.Handle)
                {
                    SendMessage(h, WM_SETICON, (IntPtr)1, bigIcon.Handle);   // ICON_BIG: taskbar, Alt+Tab
                    SendMessage(h, WM_SETICON, (IntPtr)0, smallIcon.Handle); // ICON_SMALL: góc cửa sổ
                }
                return true;
            }, IntPtr.Zero);
        }
        catch (Exception ex) { Log("Không gán được icon cửa sổ: " + ex.Message); browserPid = 0; }
    }

    const uint WM_SETICON = 0x80, WM_GETICON = 0x7F;
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc proc, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    static string AppBrowser()
    {
        string exe = DefaultBrowserExe();
        if (exe == null) return null;
        string name = Path.GetFileName(exe).ToLowerInvariant();
        string[] chromium = { "msedge.exe", "chrome.exe", "brave.exe", "vivaldi.exe", "chromium.exe" };
        if (Array.IndexOf(chromium, name) >= 0 || exe.IndexOf("CocCoc", StringComparison.OrdinalIgnoreCase) >= 0)
            return exe;
        return null;
    }

    // Đọc trình duyệt mặc định cho http từ registry (thiết lập "Default apps" của Windows).
    static string DefaultBrowserExe()
    {
        try
        {
            string progId;
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice"))
                progId = k == null ? null : k.GetValue("ProgId") as string;
            if (progId == null) return null;
            using (RegistryKey k = Registry.ClassesRoot.OpenSubKey(progId + @"\shell\open\command"))
            {
                string cmd = k == null ? null : (k.GetValue("") as string);
                if (string.IsNullOrEmpty(cmd)) return null;
                cmd = cmd.Trim();
                string exe = cmd.StartsWith("\"") ? cmd.Substring(1, cmd.IndexOf('"', 1) - 1) : cmd.Split(' ')[0];
                return File.Exists(exe) ? exe : null;
            }
        }
        catch { return null; }
    }

    // ---------- Hộp chọn thư mục của Windows (máy chủ gọi: <exe> --pick-folder <thư mục gợi ý>) ----------
    // In đường dẫn đã chọn ra stdout (UTF-8); mã thoát 0 = đã chọn, 1 = bấm Hủy.
    static int PickFolder(string startDir)
    {
        var owner = new Form();
        owner.TopMost = true;               // để hộp thoại nổi lên trên cửa sổ trình duyệt
        owner.ShowInTaskbar = false;
        owner.FormBorderStyle = FormBorderStyle.None;
        owner.Size = new Size(1, 1);
        owner.StartPosition = FormStartPosition.Manual;
        owner.Location = new Point(Screen.PrimaryScreen.WorkingArea.Left + 200, Screen.PrimaryScreen.WorkingArea.Top + 150);
        owner.Show();
        ForceForeground(owner.Handle);

        var dlg = (IFileDialog)new FileOpenDialogCom();
        try
        {
            dlg.SetOptions(0x20 | 0x40);    // FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM
            dlg.SetTitle("Chọn thư mục lưu video");
            dlg.SetOkButtonLabel("Lưu vào thư mục này");
            if (Directory.Exists(startDir))
            {
                IShellItem start;
                SHCreateItemFromParsingName(startDir, IntPtr.Zero, typeof(IShellItem).GUID, out start);
                dlg.SetDefaultFolder(start); // lần sau Windows tự mở lại thư mục chọn gần nhất
            }
            if (dlg.Show(owner.Handle) != 0) return 1;
            IShellItem result;
            dlg.GetResult(out result);
            string path;
            result.GetDisplayName(0x80058000, out path); // SIGDN_FILESYSPATH
            byte[] bytes = Encoding.UTF8.GetBytes(path);
            using (Stream o = Console.OpenStandardOutput()) o.Write(bytes, 0, bytes.Length);
            return 0;
        }
        finally
        {
            Marshal.ReleaseComObject(dlg);
            owner.Close();
        }
    }

    // Windows chỉ cho tiến trình đang ở tiền cảnh đưa cửa sổ lên trước -> mượn luồng của cửa sổ tiền cảnh.
    static void ForceForeground(IntPtr hwnd)
    {
        IntPtr fg = GetForegroundWindow();
        uint pid;
        uint fgThread = GetWindowThreadProcessId(fg, out pid);
        uint me = GetCurrentThreadId();
        if (fgThread != me) AttachThreadInput(me, fgThread, true);
        SetForegroundWindow(hwnd);
        if (fgThread != me) AttachThreadInput(me, fgThread, false);
    }

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern void SHChangeNotify(int eventId, uint flags, string item1, IntPtr item2);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr pbc,
        [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItem item);

    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    class FileOpenDialogCom { }

    // Chỉ khai báo các hàm cần dùng, đúng thứ tự vtable của IFileDialog
    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint count, IntPtr specs);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint fos);
        void GetOptions(out uint fos);
        void SetDefaultFolder(IShellItem item);
        void SetFolder(IShellItem item);
        void GetFolder(out IShellItem item);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem
    {
        void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    }

    // ---------- Tiện ích ----------
    static void Download(string url, string dest, string label)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(dest));
        string tmp = dest + ".part";
        using (var wc = new WebClient())
        {
            wc.Headers[HttpRequestHeader.UserAgent] = "ManhNT-Video-Downloader/1.1";
            int last = -1;
            ProgressPercent(0);
            wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs e)
            {
                ProgressPercent(e.ProgressPercentage);
                if (e.ProgressPercentage / 10 != last)
                {
                    last = e.ProgressPercentage / 10;
                    Status(label + "... " + e.ProgressPercentage + "%");
                }
            };
            var done = new ManualResetEvent(false);
            Exception err = null;
            wc.DownloadFileCompleted += delegate(object s, System.ComponentModel.AsyncCompletedEventArgs e)
            {
                err = e.Error;
                done.Set();
            };
            wc.DownloadFileAsync(new Uri(url), tmp);
            done.WaitOne();
            ProgressPercent(-1);
            if (err != null) throw new Exception("Không tải được " + url + ": " + err.Message);
        }
        if (File.Exists(dest)) File.Delete(dest);
        File.Move(tmp, dest);
    }

    static ProcessStartInfo HiddenProcess(string exe, string args)
    {
        var psi = new ProcessStartInfo(exe, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.StandardOutputEncoding = Encoding.UTF8;
        psi.StandardErrorEncoding = Encoding.UTF8;
        psi.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
        return psi;
    }

    // Job Object "tắt khi đóng": launcher bị tắt đột ngột (Task Manager, lỗi) thì Windows tự đóng handle job
    // -> tắt luôn máy chủ Python, pip, ffmpeg con; không còn tiến trình mồ côi giữ cổng/thư mục python.
    static IntPtr job;

    static void CreateKillOnCloseJob()
    {
        job = CreateJobObject(IntPtr.Zero, null);
        var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        info.BasicLimitInformation.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        int len = Marshal.SizeOf(info);
        IntPtr p = Marshal.AllocHGlobal(len);
        try
        {
            Marshal.StructureToPtr(info, p, false);
            if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, p, (uint)len)) // JobObjectExtendedLimitInformation
            {
                Log("Không tạo được Job Object (mã " + Marshal.GetLastWin32Error() + "); tắt launcher đột ngột có thể để sót máy chủ.");
                job = IntPtr.Zero;
            }
        }
        finally { Marshal.FreeHGlobal(p); }
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObject(IntPtr attrs, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    static extern bool TerminateJobObject(IntPtr job, uint exitCode);

    static Process StartLogged(ProcessStartInfo psi)
    {
        Process p = Process.Start(psi);
        if (job != IntPtr.Zero && !AssignProcessToJobObject(job, p.Handle))
            Log("Không gắn được tiến trình vào Job Object (mã " + Marshal.GetLastWin32Error() + ").");
        p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) Log(e.Data); };
        p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) Log(e.Data); };
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        return p;
    }

    static void Exec(string exe, string args, string failMsg)
    {
        if (Run(exe, args) != 0) throw new Exception(failMsg);
    }

    static int Run(string exe, string args)
    {
        using (Process p = StartLogged(HiddenProcess(exe, args)))
        {
            p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) ProgressDetail(e.Data); }; // dòng pip mới nhất
            p.WaitForExit();
            return p.ExitCode;
        }
    }

    static void Log(string line)
    {
        lock (logLock)
        {
            try { File.AppendAllText(LogFile, DateTime.Now.ToString("HH:mm:ss ") + line + Environment.NewLine, Encoding.UTF8); }
            catch { }
        }
    }

    static string Quote(string s) { return "\"" + s + "\""; }

    static string Sha1(string s)
    {
        using (var h = SHA1.Create())
            return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-", "");
    }
}
