using System.Text;

namespace DD2.MME.Editor.Core;

/// <summary>进程内的路径约定：全部相对 exe 目录，方便做成绿色版。</summary>
public static class AppPaths
{
    public static string BaseDir => AppContext.BaseDirectory;
    public static string WwwRoot => Path.Combine(BaseDir, "wwwroot");
    public static string DataDir { get { var d = Path.Combine(BaseDir, "data"); Directory.CreateDirectory(d); return d; } }
    public static string LogDir { get { var d = Path.Combine(BaseDir, "logs"); Directory.CreateDirectory(d); return d; } }
    public static string LogFile => Path.Combine(LogDir, "app.log");
    public static string SettingsFile => Path.Combine(BaseDir, "settings.json");
    public static string PathListDir => Path.Combine(BaseDir, "res", "paths");

    private static readonly object _logLock = new();

    public static void Log(string msg)
    {
        var line = $"{DateTime.Now:HH:mm:ss.fff} {msg}";
        try
        {
            Console.WriteLine(line);
        }
        catch { }
        try
        {
            lock (_logLock)
            {
                File.AppendAllText(LogFile, line + Environment.NewLine, Encoding.UTF8);
            }
        }
        catch { }
    }
}
