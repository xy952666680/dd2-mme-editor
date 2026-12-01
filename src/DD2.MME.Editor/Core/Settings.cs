using System.Text.Json;

namespace DD2.MME.Editor.Core;

public sealed class Settings
{
    public string? GameDir { get; set; }
    public string? MeshDir { get; set; }
    public int LastStyleIndex { get; set; } = -1;
    public string Lang { get; set; } = "zh-CN";

    /// <summary>是否加载 mod（pak_mods/*.pak + natives 散文件）。默认关，只看原版 + DLC。</summary>
    public bool LoadMods { get; set; }

    public static Settings Load()
    {
        try
        {
            if (File.Exists(AppPaths.SettingsFile))
            {
                var s = JsonSerializer.Deserialize<Settings>(File.ReadAllText(AppPaths.SettingsFile));
                if (s != null) return s;
            }
        }
        catch (Exception e)
        {
            AppPaths.Log("读 settings 失败: " + e.Message);
        }
        return new Settings();
    }

    public void Save()
    {
        try
        {
            File.WriteAllText(AppPaths.SettingsFile,
                JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch (Exception e)
        {
            AppPaths.Log("写 settings 失败: " + e.Message);
        }
    }
}
