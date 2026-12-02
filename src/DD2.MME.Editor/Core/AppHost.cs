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
        // 全新安装（settings 里没有目录）一律不自动探测，强制用户自己选 DD2.exe，
        // 保证"第一次打开是空的"，不会被机器上已有的游戏目录/数据表带进来。
        var dir = Settings.GameDir;
        if (!string.IsNullOrWhiteSpace(dir) && Directory.Exists(dir))
        {
            Task.Run(() => LoadGame(dir));
        }
        else
        {
            LoadState = "没有找到游戏目录";
            AppPaths.Log("尚未指定游戏目录，等待用户选择 DD2.exe");
        }
    }

    /// <summary>探针状态：脚本是否就位 / 数据表是否已生成。</summary>
    public static (bool refDir, bool lua, bool json, bool installed) ProbeState(string? gameDir)
    {
        if (string.IsNullOrWhiteSpace(gameDir)) return (false, false, false, false);
        var refDir = Path.Combine(gameDir, "reframework");
        var auto = Path.Combine(refDir, "autorun");
        var data = Path.Combine(refDir, "data");
        var lua = File.Exists(Path.Combine(auto, "mme_edit_probe.lua")) ||
                  File.Exists(Path.Combine(auto, "zz_001_probe.lua")) ||
                  File.Exists(Path.Combine(auto, "zz_001_probe12.lua"));
        var json = File.Exists(Path.Combine(data, "mme_edit_probe.json")) ||
                   File.Exists(Path.Combine(data, "001_probe.json")) ||
                   File.Exists(Path.Combine(data, "001_probe12.json")) ||
                   File.Exists(Path.Combine(data, "001_probe13.json"));
        return (Directory.Exists(refDir), lua, json, false);
    }

    /// <summary>
    /// 把探针脚本装进 reframework/autorun；返回是否有改动了游戏目录。
    /// 前提：用户已经装了 REFramework（用 MME 就一定有）。
    /// </summary>
    public static bool EnsureProbe(string gameDir, Action<string>? log = null, string[]? onlyReport = null)
    {
        var refDir = Path.Combine(gameDir, "reframework");
        if (!Directory.Exists(refDir))
        {
            log?.Invoke("没有 reframework 目录：请先安装 REFramework（MeshModEnabler 需要它）");
            return false;
        }
        var srcDir = Path.Combine(AppPaths.BaseDir, "res", "probe", "autorun");
        if (!Directory.Exists(srcDir)) return false;
        var auto = Path.Combine(refDir, "autorun");
        Directory.CreateDirectory(auto);

        var changed = false;
        foreach (var f in new[] { "mme_edit_probe.lua" })
        {
            var s = Path.Combine(srcDir, f);
            if (!File.Exists(s)) continue;
            var d = Path.Combine(auto, f);
            if (File.Exists(d)) continue;          // 不覆盖用户自己改过的版本
            File.Copy(s, d);
            changed = true;
            log?.Invoke($"已安装探针脚本 autorun/{f}");
        }
        if (changed) log?.Invoke("请启动一次游戏，探针会在进入游戏后生成数据表");
        return changed;
    }


    /// <summary>
    /// 「扫到数据就把探针删掉」：探针与数据同时存在时，说明这次扫描已经完成，
    /// 移除探针脚本，避免下次进游戏把用户可能已经改过的数据再覆盖一遍。
    /// 需要重新扫描时走顶栏「重建数据库」。
    /// </summary>
    public static bool FreezeProbe(string? gameDir, Action<string>? log = null)
    {
        var st = ProbeState(gameDir);
        if (!st.lua || !st.json) return false;
        var auto = Path.Combine(gameDir!, "reframework", "autorun");
        var changed = false;
        foreach (var f in new[] { "mme_edit_probe.lua", "zz_001_probe.lua", "zz_001_probe12.lua" })
        {
            var path = Path.Combine(auto, f);
            if (!File.Exists(path)) continue;
            try { File.Delete(path); changed = true; log?.Invoke($"探针已有数据，移除 autorun/{f}（数据保持冻结）"); }
            catch (Exception e) { log?.Invoke($"移除 autorun/{f} 失败: {e.Message}"); }
        }
        return changed;
    }

    /// <summary>
    /// 重建数据库：清缓存 + 删旧数据 + 重新装探针。下次进游戏跑一次就能拿到新的完整 dump。
    /// </summary>
    public bool RebuildProbeData(bool disableMods = false, Action<string>? log = null)
    {
        var dir = Settings.GameDir;
        if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return false;
        if (disableMods)
        {
            var n = MmeDb.DisableAll(dir, log);
            if (n > 0) log?.Invoke($"已停用 {n} 个 MME JSON，重建出来的才是原版数据");
        }
        var data = Path.Combine(dir, "reframework", "data");
        foreach (var f in new[] { "mme_edit_probe.json", "001_probe.json", "001_probe12.json", "001_probe13.json" })
        {
            var path = Path.Combine(data, f);
            if (!File.Exists(path)) continue;
            try { File.Delete(path); log?.Invoke($"已删除旧数据 {f}"); }
            catch (Exception e) { log?.Invoke($"删除 {f} 失败: {e.Message}"); }
        }
        EnsureProbe(dir, log);
        return true;
    }

    public void LoadGame(string dir)
    {
        // 探针和数据都在 → 这次扫描已经完成过，删掉探针避免下次进游戏覆盖数据
        FreezeProbe(dir, AppPaths.Log);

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
