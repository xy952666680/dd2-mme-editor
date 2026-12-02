using System.Text.RegularExpressions;
using ReeLib;

namespace DD2.MME.Editor.Core;

public sealed record TexInfo(string name, string format, int width, int height, int mips, int bytes, string? pak);

/// <summary>
/// .tex -> DDS。REE Engine 的贴图本来就是 BC1/BC5/BC7 块压缩，
/// 直接转成 DDS 丢给 WebGL 的 s3tc/rgtc/bptc 扩展，不用解码成位图。
/// </summary>
public static partial class TexReader
{
    [GeneratedRegex(@"\.tex\.\d+$", RegexOptions.IgnoreCase)]
    private static partial Regex VersionSuffix();

    /// <summary>mdf2 里写的是 'Character/_kit/.../xxx_ALBD.tex'，取基名查库。</summary>
    public static string NameOf(string texPath)
    {
        var p = texPath.Replace('\\', '/');
        var file = p[(p.LastIndexOf('/') + 1)..];
        file = VersionSuffix().Replace(file, "");
        if (file.EndsWith(".tex", StringComparison.OrdinalIgnoreCase)) file = file[..^4];
        return file.ToLowerInvariant();
    }

    public static TexInfo? Info(GameFiles files, string texName)
    {
        var bytes = files.Read(texName, "tex");
        if (bytes == null) return null;
        using var fh = new FileHandler(new MemoryStream(bytes), files.PathOf(texName, "tex")!);
        var tex = new TexFile(fh);
        tex.Read();
        return new TexInfo(texName, tex.Header.format.ToString(), tex.Header.width, tex.Header.height,
                           tex.Header.mipCount, bytes.Length, files.SourceOf(texName, "tex"));
    }

    /// <summary>按已知字节转 DDS（路径探测命中时用，pak 里没有对应清单项）。</summary>
    public static byte[]? ToDdsRaw(byte[] bytes, string path, int maxMips, out string? error)
    {
        error = null;
        try
        {
            using var fh = new FileHandler(new MemoryStream(bytes), path);
            var tex = new TexFile(fh);
            tex.Read();
            using var outMs = new MemoryStream();
            var outHandler = new FileHandler(outMs, path + ".dds");
            tex.ConvertToDDS(outHandler, maxMipCount: Math.Max(1, maxMips));
            outMs.Position = 0;
            return outMs.ToArray();
        }
        catch (Exception e)
        {
            error = e.Message;
            return null;
        }
    }

    /// <summary>返回完整 DDS 文件字节（含 128 字节头 + 全部 mip）。</summary>
    public static byte[]? ToDds(GameFiles files, string texName, int maxMips, out string? error)
    {
        error = null;
        var bytes = files.Read(texName, "tex");
        if (bytes == null) { error = "tex_not_found"; return null; }

        try
        {
            using var fh = new FileHandler(new MemoryStream(bytes), files.PathOf(texName, "tex")!);
            var tex = new TexFile(fh);
            tex.Read();

            using var outMs = new MemoryStream();
            var outHandler = new FileHandler(outMs, texName + ".dds");
            // 只取前几级 mip：1024² BC7 全量 1.4MB，3 级就够看
            tex.ConvertToDDS(outHandler, maxMipCount: Math.Max(1, maxMips));
            outMs.Position = 0;
            return outMs.ToArray();
        }
        catch (Exception e)
        {
            error = e.Message;
            AppPaths.Log($"tex 转 DDS 失败 {texName}: {e.Message}");
            return null;
        }
    }
}
