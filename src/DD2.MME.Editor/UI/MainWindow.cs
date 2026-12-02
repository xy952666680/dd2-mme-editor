using System.Runtime.InteropServices;
using DD2.MME.Editor.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DD2.MME.Editor.UI;

public sealed class MainWindow : Form
{
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int val, int size);

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    private const int WM_NCLBUTTONDOWN = 0xA1;
    private const int WM_NCHITTEST = 0x84;
    private const int WM_GETMINMAXINFO = 0x24;
    private const int HTCAPTION = 2;
    private const int HTLEFT = 10, HTRIGHT = 11, HTTOP = 12, HTTOPLEFT = 13,
                      HTTOPRIGHT = 14, HTBOTTOM = 15, HTBOTTOMLEFT = 16, HTBOTTOMRIGHT = 17;
    private const int ResizeBorder = 6;

    // 无边框窗口：四边/四角可拖拽改大小，最大化不盖任务栏
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal)
        {
            base.WndProc(ref m);
            if ((int)m.Result == 1)      // HTCLIENT
            {
                var p = PointToClient(new Point((short)(m.LParam.ToInt64() & 0xFFFF),
                                                (short)((m.LParam.ToInt64() >> 16) & 0xFFFF)));
                int b = ResizeBorder;
                bool left = p.X <= b, right = p.X >= ClientSize.Width - b;
                bool top = p.Y <= b, bottom = p.Y >= ClientSize.Height - b;
                m.Result = (IntPtr)(left && top ? HTTOPLEFT : right && top ? HTTOPRIGHT :
                                    left && bottom ? HTBOTTOMLEFT : right && bottom ? HTBOTTOMRIGHT :
                                    left ? HTLEFT : right ? HTRIGHT : top ? HTTOP : bottom ? HTBOTTOM : 1);
            }
            return;
        }
        if (m.Msg == WM_GETMINMAXINFO)
        {
            var wa = Screen.FromControl(this).WorkingArea;
            var mmi = Marshal.PtrToStructure<MINMAXINFO>(m.LParam);
            mmi.ptMaxPosition = new POINT { X = wa.X - Location.X, Y = wa.Y - Location.Y };
            mmi.ptMaxSize = new POINT { X = wa.Width, Y = wa.Height };
            Marshal.StructureToPtr(mmi, m.LParam, false);
        }
        base.WndProc(ref m);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MINMAXINFO
    {
        public POINT ptReserved, ptMaxSize, ptMaxPosition, ptMinTrackSize, ptMaxTrackSize;
    }

    private void DragWindow()
    {
        ReleaseCapture();
        SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
    }

    private void ToggleMax()
        => WindowState = WindowState == FormWindowState.Maximized
            ? FormWindowState.Normal : FormWindowState.Maximized;

    /// <summary>把原生标题栏刷成暗色，去掉顶上那条白杠。</summary>
    private void ApplyDarkTitleBar()
    {
        try
        {
            int on = 1;
            // 20 = DWMWA_USE_IMMERSIVE_DARK_MODE（Win10 2004+）；19 = 早期预览版编号
            if (DwmSetWindowAttribute(Handle, 20, ref on, sizeof(int)) != 0)
                DwmSetWindowAttribute(Handle, 19, ref on, sizeof(int));
            int round = 2;   // DWMWA_WINDOW_CORNER_PREFERENCE = ROUND（Win11）
            DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));
        }
        catch { /* 老系统不支持就算了，不影响功能 */ }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyDarkTitleBar();
    }

    private readonly AppHost _host;
    private readonly WebView2Ex _web = new() { Dock = DockStyle.Fill };

    /// <summary>WebView2 的窗口会吃掉边缘的 WM_NCHITTEST，必须由它自己回报缩放热区。</summary>
    private sealed class WebView2Ex : WebView2
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr h, out RECT r);

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_NCHITTEST && FindForm()?.WindowState == FormWindowState.Normal)
            {
                // 全部按物理像素算：ClientSize/PointToClient 在 PerMonitorV2 下是 DIP，跟 lParam 对不上
                GetWindowRect(Handle, out var wr);
                GetClientRect(Handle, out var cr);
                int x = (short)(m.LParam.ToInt64() & 0xFFFF) - wr.Left;
                int y = (short)((m.LParam.ToInt64() >> 16) & 0xFFFF) - wr.Top;
                int b = ResizeBorder;
                bool left = x <= b, right = x >= cr.Right - b;
                bool top = y <= b, bottom = y >= cr.Bottom - b;
                if (left || right || top || bottom)
                {
                    m.Result = (IntPtr)(left && top ? HTTOPLEFT : right && top ? HTTOPRIGHT :
                                        left && bottom ? HTBOTTOMLEFT : right && bottom ? HTBOTTOMRIGHT :
                                        left ? HTLEFT : right ? HTRIGHT : top ? HTTOP : HTBOTTOM);
                    return;
                }
            }
            base.WndProc(ref m);
        }
    }

    public MainWindow(AppHost host)
    {
        _host = host;
        Text = "DD2 MME 编辑器";
        FormBorderStyle = FormBorderStyle.None;   // 无系统标题栏，标题栏由页面自绘
        AutoScaleMode = AutoScaleMode.None;       // 别让 WinForms 缩放 WebView2，否则画面只有窗口的 60%
        ClientSize = new Size(1920, 1080);
        MinimumSize = new Size(1100, 700);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(20, 22, 26);

        Controls.Add(_web);
        Resize += (_, _) => { _web.Bounds = ClientRectangle; };
        Load += async (_, _) => await InitAsync();
        Load += (_, _) =>
        {
            AppPaths.Log($"窗口: dpi={DeviceDpi} client={ClientSize.Width}x{ClientSize.Height} 屏幕={Screen.FromControl(this).WorkingArea.Size}");
            // 小屏兜底：装不下 1920×1080 就按工作区留边
            var wa = Screen.FromControl(this).WorkingArea;
            if (Width > wa.Width || Height > wa.Height)
            {
                ClientSize = new Size(Math.Min(ClientSize.Width, wa.Width - 60),
                                      Math.Min(ClientSize.Height, wa.Height - 60));
                Location = new Point(wa.X + Math.Max(0, (wa.Width - Width) / 2),
                                     wa.Y + Math.Max(0, (wa.Height - Height) / 2));
            }
        };
    }

    private async Task InitAsync()
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null,
                Path.Combine(AppPaths.DataDir, "webview2"));
            await _web.EnsureCoreWebView2Async(env);
            var s = _web.CoreWebView2.Settings;
            s.AreDevToolsEnabled = true;
            s.IsStatusBarEnabled = false;
            s.AreDefaultContextMenusEnabled = false;
            s.IsZoomControlEnabled = true;

            _web.CoreWebView2.WebMessageReceived += (_, e) =>
            {
                var raw = e.TryGetWebMessageAsString();
                var msg = raw ?? "";
                // 需要带参数的（另存为）走 JSON 字符串
                if (msg.StartsWith("{"))
                {
                    try
                    {
                        using var doc = System.Text.Json.JsonDocument.Parse(msg);
                        var type = doc.RootElement.TryGetProperty("type", out var tp) ? tp.GetString() : null;
                        if (type == "save-file")
                        {
                            var nm = doc.RootElement.TryGetProperty("name", out var nmEl) ? nmEl.GetString() : null;
                            var kind = doc.RootElement.TryGetProperty("kind", out var kEl) ? kEl.GetString() : null;
                            SaveFileAs(nm ?? "export", kind ?? "");
                        }
                    }
                    catch (Exception ex) { AppPaths.Log("页面 JSON 消息解析失败: " + ex.Message); }
                    return;
                }
                AppPaths.Log("页面消息: " + msg);
                switch (msg)
                {
                    case "drag": DragWindow(); break;
                    case "min": WindowState = FormWindowState.Minimized; break;
                    case "max": ToggleMax(); break;
                    case "close": Close(); break;
                    case "pick-game-dir": PickGameDir(); break;
                    case "pick-folder": PickModsFolder(); break;   // 导出前选 Mods 目录
                    case "install-probe":
                        AppHost.EnsureProbe(_host.Settings.GameDir!, AppPaths.Log);
                        try { _web.CoreWebView2?.Navigate(_host.Url + "?probe=" + DateTime.Now.Ticks); } catch { }
                        break;
                }
            };
            _web.Source = new Uri(_host.Url!);
            // 调试钩子：设 DD2_MME_TEST_PICK=1 启动时自动弹一次「选 Mods 目录」对话框
            if (Environment.GetEnvironmentVariable("DD2_MME_TEST_PICK") == "1") PickModsFolder();
            if (Environment.GetEnvironmentVariable("DD2_MME_TEST_SAVE") == "1") SaveFileAs("MME_JSON_v1.0.zip", "zip");
        }
        catch (Exception e)
        {
            AppPaths.Log("WebView2 启动失败，回退到浏览器: " + e.Message);
            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(_host.Url!) { UseShellExecute = true }); }
            catch { }
        }
    }

    private static bool _picking;
    private static DateTime _lastPick = DateTime.MinValue;

    /// <summary>给前端弹原生「另存为」对话框（导出 MOD 包 / 导出 JSON）。
    /// 结果通过 ExecuteScriptAsync 回调页面里的 window.__saveFileCb(path|null)。</summary>
    private void SaveFileAs(string suggested, string kind)
    {
        string? path = null;
        try
        {
            using var dlg = new SaveFileDialog
            {
                FileName = suggested,
                OverwritePrompt = true,
                AddExtension = true,
                InitialDirectory = Directory.Exists(_host.Settings.ModsDir ?? "")
                    ? _host.Settings.ModsDir!
                    : Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            };
            if (kind == "zip") { dlg.Filter = "Fluffy Mod 包 (*.zip)|*.zip"; dlg.DefaultExt = "zip"; }
            else { dlg.Filter = "JSON 文件 (*.json)|*.json"; dlg.DefaultExt = "json"; }
            if (dlg.ShowDialog(this) == DialogResult.OK) path = dlg.FileName;
        }
        catch (Exception e) { AppPaths.Log("另存为对话框失败: " + e.Message); }

        AppPaths.Log("另存为: " + (path ?? "(取消)"));
        var arg = path == null ? "null" : System.Text.Json.JsonSerializer.Serialize(path);
        try { _web.CoreWebView2?.ExecuteScriptAsync($"window.__saveFileCb && window.__saveFileCb({arg})"); }
        catch (Exception e) { AppPaths.Log("回调页面失败: " + e.Message); }
    }

    /// <summary>给前端弹原生「选择文件夹」对话框（导出 MOD 包时选 FMM 的 Mods 目录）。
    /// 结果通过 ExecuteScriptAsync 回调页面里的 window.__pickFolderCb(dir|null)。
    /// 这里跑在 WebMessageReceived 里，本来就在 UI 线程，直接 ShowDialog 即可。</summary>
    private void PickModsFolder()
    {
        string? dir = null;
        try
        {
            using var dlg = new FolderBrowserDialog
            {
                Description = "选择 Fluffy Mod Manager 的 Mods 目录（…\\Games\\DragonsDogma2\\Mods）",
                UseDescriptionForTitle = true,
                ShowNewFolderButton = true,
            };
            var cur = _host.Settings.ModsDir;
            if (!string.IsNullOrWhiteSpace(cur) && Directory.Exists(cur)) dlg.SelectedPath = cur!;
            if (dlg.ShowDialog(this) == DialogResult.OK) dir = dlg.SelectedPath;
        }
        catch (Exception e) { AppPaths.Log("选 Mods 目录失败: " + e.Message); }

        AppPaths.Log("Mods 目录选择: " + (dir ?? "(取消)"));
        var arg = dir == null ? "null" : System.Text.Json.JsonSerializer.Serialize(dir);
        try { _web.CoreWebView2?.ExecuteScriptAsync($"window.__pickFolderCb && window.__pickFolderCb({arg})"); }
        catch (Exception e) { AppPaths.Log("回调页面失败: " + e.Message); }
    }

    private void PickGameDir()
    {
        // 按钮被双击 / 连点会连发两条消息，挡掉重复弹窗
        if (_picking || (DateTime.Now - _lastPick).TotalMilliseconds < 800) return;
        _picking = true;
        _lastPick = DateTime.Now;
        try { PickGameDirCore(); }
        finally { _picking = false; }
    }

    private void PickGameDirCore()
    {
        using var dlg = new OpenFileDialog { Title = "选择 DD2.exe（Dragon's Dogma 2 可执行文件）", Filter = "DD2 程序|DD2.exe|可执行文件|*.exe", CheckFileExists = true };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        // 选的是 DD2.exe，取它所在目录作为游戏根目录
        var dir = Path.GetDirectoryName(dlg.FileName);
        AppPaths.Log("用户选择了 " + dlg.FileName);
        if (string.IsNullOrWhiteSpace(dir)) return;

        // 校验目录里真有游戏 pak，避免选到别的 exe
        if (!File.Exists(Path.Combine(dir, "re_chunk_000.pak")))
        {
            var errJson = System.Text.Json.JsonSerializer.Serialize(new { type = "gameErr", detail = "re_chunk_000.pak", dir });
            _web.CoreWebView2?.PostWebMessageAsJson(errJson);
            return;
        }

        _host.Settings.GameDir = dir;
        _host.Settings.Save();
        Task.Run(() => _host.LoadGame(dir));
        // 不依赖页面里的消息回调：直接让 WebView 重新加载一次，状态/引导页一定刷新
        try
        {
            _web.CoreWebView2?.Navigate(_host.Url + "?pick=" + DateTime.Now.Ticks);
        }
        catch (Exception e) { AppPaths.Log("选完目录后刷新页面失败: " + e.Message); }
    }
}
