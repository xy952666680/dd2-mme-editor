using DD2.MME.Editor.Core;
using DD2.MME.Editor.UI;
using DD2.MME.Editor.Web;

namespace DD2.MME.Editor;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        var headless = args.Contains("--headless", StringComparer.OrdinalIgnoreCase);
        if (!headless) ApplicationConfiguration.Initialize();

        var host = new AppHost();
        var server = new ApiServer(host);
        host.Url = server.StartAsync().GetAwaiter().GetResult();
        host.Start();

        AppPaths.Log("==== 启动 " + host.Url + (headless ? " (headless)" : "") + " ====");

        if (headless)
        {
            // 调试用：保持服务不退出，靠 HTTP 验证
            Thread.Sleep(Timeout.Infinite);
            return;
        }

        Application.Run(new MainWindow(host));
    }
}
