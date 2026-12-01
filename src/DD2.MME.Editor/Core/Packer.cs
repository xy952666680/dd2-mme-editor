using System.IO.Compression;
using System.Text;

namespace DD2.MME.Editor.Core;

public sealed record PackFile(string folder, string path, string content);
public sealed record PackResult(string? path, string? error, int items, long bytes);

/// <summary>
/// MME JSON 打包：写 FMM 的 zip。每个样式一个子项，里面是 modinfo.ini + database JSON。
/// </summary>
public static class Packer
{
    public static PackResult Pack(string modsDir, string name, IEnumerable<PackFile> files)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(modsDir) || !Directory.Exists(modsDir))
                return new PackResult(null, "mods_dir_not_found", 0, 0);

            var list = files.ToList();
            if (list.Count == 0) return new PackResult(null, "nothing_to_pack", 0, 0);

            var safe = string.Join("_", name.Split(Path.GetInvalidFileNameChars()));
            var zipPath = Path.Combine(modsDir, safe + ".zip");
            for (int i = 2; File.Exists(zipPath); i++)
                zipPath = Path.Combine(modsDir, $"{safe}_{i}.zip");

            using var fs = File.Create(zipPath);
            using var zip = new ZipArchive(fs, ZipArchiveMode.Create, false, Encoding.UTF8);
            foreach (var f in list)
            {
                var entryName = (f.folder + "/" + f.path).Replace('\\', '/');
                var e = zip.CreateEntry(entryName, CompressionLevel.Optimal);
                using var s = e.Open();
                var bytes = Encoding.UTF8.GetBytes(f.content);
                s.Write(bytes, 0, bytes.Length);
            }

            var size = new FileInfo(zipPath).Length;
            AppPaths.Log($"打包完成: {zipPath} ({list.Count} 个文件, {size / 1024} KB)");
            return new PackResult(zipPath, null, list.Count, size);
        }
        catch (Exception e)
        {
            AppPaths.Log("打包失败: " + e);
            return new PackResult(null, e.Message, 0, 0);
        }
    }

    /// <summary>FMM 子项命名：&lt;Slot&gt;.&lt;NNN&gt;.&lt;F|M&gt;（ASCII，FMM 对中文路径不友好）。</summary>
    public static string FolderOf(string cat, int no, string gender) => $"{cat}.{no:000}.{gender}";

    public static string ModInfo(string folder, string styleName, int changed) =>
        "[mod]\r\n" +
        $"name={folder}\r\n" +
        "version=1.0\r\n" +
        "author=\r\n" +
        "NameAsBundle=MME JSON\r\n" +
        $"description={styleName} - {changed} field(s) changed\r\n";
}
