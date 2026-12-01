namespace DD2.MME.Editor.Core;

/// <summary>进程级状态：设置 + 游戏文件索引 + 后台载入。</summary>
public sealed class AppHost
{
    public Settings Settings { get; private set; }
    public GameFiles Files { get; } = new();
    public string LoadState { get; private set; } = "未载入";
    public StylesBuilder.DataPayload? Styles { get; private set; }
    public MaterialIndex Materials { get; } = new();
    public string? Url { get; set; }

    public AppHost()
    {
        Settings = Settings.Load();
    }

    public void Start()
    {
        var dir = Settings.GameDir;
        var found = GameFiles.DetectGameDirs(dir).FirstOrDefault(Directory.Exists);
        if (found != null)
        {
            Settings.GameDir = found;
            Settings.Save();
            Task.Run(() => LoadGame(found));
        }
        else
        {
            LoadState = "没有找到游戏目录";
            AppPaths.Log("没有找到游戏目录，等待用户指定");
        }
    }

    public void LoadGame(string dir)
    {
        LoadState = "正在载入 " + dir;
        try
        {
            var n = Files.Load(dir, Settings.LoadMods, s => LoadState = s);
            LoadState = n > 0
                ? $"已载入 {n} 个文件（{Files.PakPaths.Length} 个 pak）"
                : "没有匹配到文件：" + (Files.Error ?? "清单为空");

            if (n > 0)
            {
                LoadState = "正在读取样式数据";
                Styles = StylesBuilder.Build(Files, dir, AppPaths.Log);
                Materials.Build(Files, log: AppPaths.Log);
                LoadState = Styles.error == null
                    ? $"就绪：{n} 个文件 / {Styles.styles.Count} 个样式"
                    : "样式数据缺失：" + Styles.error;
            }
        }
        catch (Exception e)
        {
            LoadState = "载入失败：" + e.Message;
            AppPaths.Log("载入失败: " + e);
        }
        AppPaths.Log("状态: " + LoadState);
    }
}
