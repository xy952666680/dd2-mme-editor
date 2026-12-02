using DD2.MME.Editor.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DD2.MME.Editor.UI;

public sealed class MainWindow : Form
{
    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int val, int size);

    /// <summary>把原生标题栏刷成暗色，去掉顶上那条白杠。</summary>
    private void ApplyDarkTitleBar()
    {
        try
        {
            int on = 1;
            // 20 = DWMWA_USE_IMMERSIVE_DARK_MODE（Win10 2004+）；19 = 早期预览版编号
            if (DwmSetWindowAttribute(Handle, 20, ref on, sizeof(int)) != 0)
                DwmSetWindowAttribute(Handle, 19, ref on, sizeof(int));
        }
        catch { /* 老系统不支持就算了，不影响功能 */ }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyDarkTitleBar();
    }

    private readonly AppHost _host;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };

    public MainWindow(AppHost host)
    {
        _host = host;
        Text = "DD2 MME 编辑器";
        // 默认 1920×1080（客户区），屏幕装不下时退回工作区大小
        ClientSize = new Size(1920, 1080);
        MinimumSize = new Size(1100, 700);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(20, 22, 26);

        Controls.Add(_web);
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
                var msg = e.TryGetWebMessageAsString();
                if (msg == "pick-game-dir") PickGameDir();
            };
            _web.Source = new Uri(_host.Url!);
        }
        catch (Exception e)
        {
            AppPaths.Log("WebView2 启动失败，回退到浏览器: " + e.Message);
            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(_host.Url!) { UseShellExecute = true }); }
            catch { }
        }
    }

    private void PickGameDir()
    {
        using var dlg = new OpenFileDialog { Title = "选择 DD2.exe（Dragon's Dogma 2 可执行文件）", Filter = "DD2 程序|DD2.exe|可执行文件|*.exe", CheckFileExists = true };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        // 选的是 DD2.exe，取它所在目录作为游戏根目录
        var dir = Path.GetDirectoryName(dlg.FileName);
        if (string.IsNullOrWhiteSpace(dir)) return;
        _host.Settings.GameDir = dir;
        _host.Settings.Save();
        Task.Run(() => _host.LoadGame(dir));
    }
}
