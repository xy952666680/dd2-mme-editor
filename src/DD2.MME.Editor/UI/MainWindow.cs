using DD2.MME.Editor.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DD2.MME.Editor.UI;

public sealed class MainWindow : Form
{
    private readonly AppHost _host;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };

    public MainWindow(AppHost host)
    {
        _host = host;
        Text = "DD2 MME 编辑器";
        Width = 1680;
        Height = 1020;
        MinimumSize = new Size(1100, 700);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(20, 22, 26);

        Controls.Add(_web);
        Load += async (_, _) => await InitAsync();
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
        using var dlg = new FolderBrowserDialog { Description = "选择 Dragon's Dogma 2 游戏目录（含 re_chunk_000.pak）" };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        _host.Settings.GameDir = dlg.SelectedPath;
        _host.Settings.Save();
        Task.Run(() => _host.LoadGame(dlg.SelectedPath));
    }
}
