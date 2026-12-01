using System.Text.RegularExpressions;
using ReeLib;
using ReeLib.Pak;

namespace DD2.MME.Editor.Core;

public sealed record FileRef(string Name, string Path, string Kind, PakFile Pak, PakEntry Entry);

/// <summary>
/// 游戏数据入口：走 ReeLib 那一套——直接把 re_chunk_000.pak 当文件系统用，
/// 不落盘、不调外部 exe。pak v4 里只有路径 hash，所以路径清单是必需的索引。
/// </summary>
public sealed partial class GameFiles
{
    [GeneratedRegex(@"/([a-z0-9_]+)\.(mesh|mdf2|tex|clsp|gpuc|chain)\.\d+$", RegexOptions.IgnoreCase)]
    private static partial Regex NameOfPath();

    public string? GameDir { get; private set; }
    public string? Error { get; private set; }
    public string[] PakPaths { get; private set; } = [];
    public int FileCount => _byKey.Count;
    public IEnumerable<string> MeshNames => _byKey.Values.Where(v => v.Kind == "mesh").Select(v => v.Name).Order();
    public IEnumerable<string> MdfNames => _byKey.Values.Where(v => v.Kind == "mdf2").Select(v => v.Name).Order();

    // 同名不同类（tops_012_bd_f.mesh / .mdf2）必须共存，所以 key 用 (name, kind)
    private readonly Dictionary<(string name, string kind), FileRef> _byKey = new();
    private readonly List<PakFile> _paks = [];
    private readonly object _lock = new();

    /// <summary>从 pak 里读一个文件到内存（线程安全）。</summary>
    public byte[]? Read(string name, string kind)
    {
        FileRef? fr;
        lock (_lock) _byKey.TryGetValue((name.ToLowerInvariant(), kind), out fr);
        if (fr == null) return null;

        lock (_lock)
        {
            using var ms = new MemoryStream();
            fr.Pak.Read(fr.Entry, ms);
            return ms.ToArray();
        }
    }

    /// <summary>条目在 pak 里的原始路径（ReeLib 靠它取文件版本号）。</summary>
    public string? PathOf(string name, string kind)
    {
        lock (_lock)
            return _byKey.TryGetValue((name.ToLowerInvariant(), kind), out var fr) ? fr.Path : null;
    }

    public bool Has(string name, string kind)
    {
        lock (_lock) return _byKey.ContainsKey((name.ToLowerInvariant(), kind));
    }

    public (string name, string kind)? Resolve(string name)
    {
        lock (_lock)
        {
            var k = name.ToLowerInvariant();
            if (_byKey.TryGetValue((k, "mesh"), out var m)) return (m.Name, m.Kind);
            if (_byKey.TryGetValue((k, "mdf2"), out var d)) return (d.Name, d.Kind);
            return null;
        }
    }

    public void CloseAll()
    {
        lock (_lock)
        {
            foreach (var p in _paks) { try { p.Close(); } catch { } }
            _paks.Clear();
            _byKey.Clear();
        }
    }

    /// <summary>载入游戏目录：定位 pak、按清单建索引。返回文件数。</summary>
    public int Load(string gameDir, Action<string>? progress = null)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        CloseAll();
        Error = null;
        GameDir = gameDir;

        var paks = Directory.Exists(gameDir)
            ? Directory.GetFiles(gameDir, "re_chunk_*.pak")
                .Where(p => !p.Contains("pak_mods", StringComparison.OrdinalIgnoreCase))
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .ToArray()
            : [];

        if (paks.Length == 0)
        {
            Error = "目录里没找到 re_chunk_*.pak：" + gameDir;
            return 0;
        }

        // 1) 路径清单 -> hash 表（pak v4 只存 hash）
        var expected = new Dictionary<ulong, string>();
        foreach (var listFile in ListFiles(gameDir))
        {
            progress?.Invoke("读取清单 " + Path.GetFileName(listFile));
            foreach (var raw in File.ReadLines(listFile))
            {
                var p = raw.Trim().Replace('\\', '/');
                if (p.Length < 4) continue;
                var m = NameOfPath().Match(p);
                if (!m.Success) continue;
                expected.TryAdd(PakUtils.GetFilepathHash(p), p);
            }
        }
        progress?.Invoke($"清单 {expected.Count} 条路径");

        // 2) 打开 pak，只保留清单命中的条目
        var added = 0;
        lock (_lock)
        {
            foreach (var pakPath in paks)
            {
                progress?.Invoke("打开 " + Path.GetFileName(pakPath));
                var pak = new PakFile { filepath = pakPath };
                pak.ReadContents(pakPath, expected);
                _paks.Add(pak);

                foreach (var entry in pak.Entries)
                {
                    if (entry.path == null) continue;
                    var m = NameOfPath().Match(entry.path);
                    if (!m.Success) continue;
                    var name = m.Groups[1].Value.ToLowerInvariant();
                    var kind = m.Groups[2].Value.ToLowerInvariant();
                    _byKey[(name, kind)] = new FileRef(name, entry.path, kind, pak, entry);
                    added++;
                }
            }
            PakPaths = paks;
        }

        AppPaths.Log($"索引完成: {added} 个文件 / {paks.Length} 个 pak / {sw.ElapsedMilliseconds}ms");
        return added;
    }

    /// <summary>路径清单：内置 res/paths/*.list + 可选的 dd2.list（放在 res/paths 下）。</summary>
    private static IEnumerable<string> ListFiles(string gameDir)
    {
        if (Directory.Exists(AppPaths.PathListDir))
            foreach (var f in Directory.GetFiles(AppPaths.PathListDir, "*.list").OrderBy(x => x))
                yield return f;

        foreach (var f in new[] { Path.Combine(gameDir, "dd2.list"), Path.Combine(AppPaths.DataDir, "dd2.list") })
            if (File.Exists(f)) yield return f;
    }

    /// <summary>自动找游戏目录：settings 里的优先，其次常见 Steam 路径。</summary>
    public static IEnumerable<string> DetectGameDirs(string? fromSettings)
    {
        if (!string.IsNullOrWhiteSpace(fromSettings)) yield return fromSettings!;
        foreach (var drive in new[] { "D", "E", "C", "F", "G" })
        {
            yield return $@"{drive}:\Games\steamapps\common\Dragons Dogma 2";
            yield return $@"{drive}:\SteamLibrary\steamapps\common\Dragons Dogma 2";
            yield return $@"{drive}:\Program Files (x86)\Steam\steamapps\common\Dragons Dogma 2";
        }
    }
}
