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
    public int FileCount => _byKey.Count + _loose.Count;
    public int LooseCount => _loose.Count;
    public IEnumerable<string> MeshNames => AllNames("mesh").Order();
    private IEnumerable<string> AllNames(string kind) =>
        _byKey.Values.Where(v => v.Kind == kind).Select(v => v.Name)
            .Concat(_loose.Keys.Where(k => k.kind == kind).Select(k => k.name))
            .Distinct(StringComparer.OrdinalIgnoreCase);
    public IEnumerable<string> MdfNames => AllNames("mdf2").Order();

    // 同名不同类（tops_012_bd_f.mesh / .mdf2）必须共存，所以 key 用 (name, kind)
    private readonly Dictionary<(string name, string kind), FileRef> _byKey = new();
    // 散文件（natives/ 目录，FMM 的 loose 模式）优先级最高
    private readonly Dictionary<(string name, string kind), string> _loose = new();
    private readonly List<PakFile> _paks = [];
    private readonly HashSet<string> _versions = new() { "251211553", "260421070" };
    private readonly object _lock = new();


    /// <summary>
    /// 清单里没有的路径（旧清单 / DLC / 大小写不一致）：直接算 hash 去 pak 条目里找。
    /// mdf2 里写的路径带原始大小写，通常一试就中。
    /// </summary>
    public (byte[] data, string path)? ProbePath(string rel)
    {
        var clean = rel.Replace('\\', '/').Trim().TrimStart('/');
        if (clean.StartsWith("natives/", StringComparison.OrdinalIgnoreCase)) clean = clean[8..];
        if (!clean.StartsWith("stm/", StringComparison.OrdinalIgnoreCase)) clean = "stm/" + clean;

        var full = "natives/" + clean;
        var slash = full.LastIndexOf('/');
        var dir = full[..(slash + 1)];
        var file = full[(slash + 1)..];
        var stem = Regex.Replace(file, @"\.\d+$", "");            // 去掉 .251211553
        var bare = Regex.Replace(stem, @"\.(tex|mesh|mdf2)$", "", RegexOptions.IgnoreCase);

        var cands = new List<string>();
        foreach (var f in new[] { file, stem, bare })
        {
            cands.Add(dir + f);
            cands.Add(dir + f.ToLowerInvariant());
            cands.Add(dir + f.ToUpperInvariant());
        }
        // 版本号是路径 hash 的一部分：清单里出现过的版本都试一遍
        foreach (var ver in _versions)
        {
            cands.Add(dir + stem + "." + ver);
            cands.Add(dir + stem.ToLowerInvariant() + "." + ver);
            if (!stem.Contains(".tex", StringComparison.OrdinalIgnoreCase))
                cands.Add(dir + stem.ToLowerInvariant() + ".tex." + ver);
        }

        var cacheKey = clean + "|" + rel;
        if (_probeCache.TryGetValue(cacheKey, out var cached)) return cached;

        var all = AllEntries();
        foreach (var c in cands.Distinct())
        {
            ulong h;
            try { h = PakUtils.GetFilepathHash(c); } catch { continue; }
            if (!all.TryGetValue(h, out var hit)) continue;
            using var ms = new MemoryStream();
            hit.pak.Read(hit.entry, ms);
            var res = ((byte[] data, string path)?)(ms.ToArray(), hit.entry.path ?? c);
            _probeCache[cacheKey] = res;
            return res;
        }
        _probeCache[cacheKey] = null;
        return null;
    }


    private Dictionary<ulong, (PakFile pak, PakEntry entry)>? _allEntries;
    private readonly Dictionary<string, (byte[] data, string path)?> _probeCache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// 全量条目索引：ReadContents(expected) 会把不在清单里的条目丢掉，
    /// 所以探测"清单外文件"时必须重新读一遍完整索引（只读头部，很快）。
    /// </summary>
    private Dictionary<ulong, (PakFile pak, PakEntry entry)> AllEntries()
    {
        if (_allEntries != null) return _allEntries;
        lock (_lock)
        {
            if (_allEntries != null) return _allEntries;
            var map = new Dictionary<ulong, (PakFile, PakEntry)>();
            foreach (var pakPath in PakPaths)
            {
                try
                {
                    var p = new PakFile { filepath = pakPath, IncludeUnknowns = true };
                    p.IncludeUnknowns = true;
                    p.ReadContents(pakPath, new Dictionary<ulong, string>());
                    foreach (var e in p.Entries)
                        if (e.pathHash != 0) map[e.pathHash] = (p, e);
                }
                catch (Exception ex) { AppPaths.Log("全量索引失败 " + Path.GetFileName(pakPath) + ": " + ex.Message); }
            }
            _allEntries = map;
            AppPaths.Log($"全量条目索引: {map.Count} 条");
            return map;
        }
    }

    /// <summary>调试用：每个 pak 的条目数 / 已知路径数</summary>
    public IEnumerable<(string pak, int entries, int named)> PakStats()
    {
        lock (_lock)
        {
            foreach (var pak in _paks)
                yield return (Path.GetFileName(pak.filepath), pak.Entries.Count,
                              pak.Entries.Count(e => e.path != null));
        }
    }

    /// <summary>从 pak 里读一个文件到内存（线程安全）。</summary>
    public byte[]? Read(string name, string kind)
    {
        FileRef? fr;
        lock (_lock)
        {
            if (_loose.TryGetValue((name.ToLowerInvariant(), kind), out var loosePath))
                return File.ReadAllBytes(loosePath);
            _byKey.TryGetValue((name.ToLowerInvariant(), kind), out fr);
        }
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
        {
            if (_loose.TryGetValue((name.ToLowerInvariant(), kind), out var loosePath)) return loosePath;
            return _byKey.TryGetValue((name.ToLowerInvariant(), kind), out var fr) ? fr.Path : null;
        }
    }

    /// <summary>这个文件最终来自哪个 pak（判断 mod 有没有覆盖到）。</summary>
    public string? SourceOf(string name, string kind)
    {
        lock (_lock)
        {
            var k = (name.ToLowerInvariant(), kind);
            if (_loose.ContainsKey(k)) return "natives (loose)";
            return _byKey.TryGetValue(k, out var fr) ? Path.GetFileName(fr.Pak.filepath) : null;
        }
    }

    public bool Has(string name, string kind)
    {
        lock (_lock)
        {
            var k = (name.ToLowerInvariant(), kind);
            return _loose.ContainsKey(k) || _byKey.ContainsKey(k);
        }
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
    public int Load(string gameDir, bool includeMods = false, Action<string>? progress = null)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        CloseAll();
        Error = null;
        GameDir = gameDir;

        var paks = EnumeratePaks(gameDir, includeMods).ToArray();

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
                // 包里真实路径有些是 "Character/..."（大写 C），清单是小写——hash 不同，补一份变体
                if (p.StartsWith("natives/stm/character/", StringComparison.OrdinalIgnoreCase))
                {
                    var cap = "natives/stm/Character/" + p["natives/stm/character/".Length..];
                    expected.TryAdd(PakUtils.GetFilepathHash(cap), cap);
                }
                var dot = p.LastIndexOf('.');
                if (dot > 0 && dot < p.Length - 1 && p.LastIndexOf('.', dot - 1) > 0)
                    _versions.Add(p[(dot + 1)..]);
            }
        }
        progress?.Invoke($"清单 {expected.Count} 条路径");

        // 1.5) 从每个 pak 的 __MANIFEST/MANIFEST.TXT 里补路径：
        //      DLC 包和 mod 包里的资产不在我们的静态清单里，但包里自带全路径表
        var fromManifest = 0;
        foreach (var pakPath in paks)
        {
            foreach (var path in PathsFromManifest(pakPath, progress))
            {
                var p = path.Replace('\\', '/');
                if (!NameOfPath().IsMatch(p)) continue;
                if (expected.TryAdd(PakUtils.GetFilepathHash(p), p)) fromManifest++;
            }
        }
        if (fromManifest > 0) progress?.Invoke($"清单外补充 {fromManifest} 条（DLC / mod）");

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

        // 3) 散文件覆盖：natives/ 下的文件优先级最高（FMM loose 模式）
        lock (_lock) _loose.Clear();   // 关掉 MOD 时必须清掉上一次的散文件
        var looseCount = includeMods ? ScanLoose(gameDir, progress) : 0;

        AppPaths.Log($"索引完成: {_byKey.Count} 个唯一文件（{added} 条目）/ {paks.Length} 个 pak / 散文件 {looseCount} / {sw.ElapsedMilliseconds}ms");
        return _byKey.Count;
    }

    /// <summary>
    /// pak 加载顺序（后面覆盖前面，跟游戏一致）：
    /// 1. 根目录 re_chunk_000.pak + patch_*
    /// 2. dlc/re_dlc_*.pak
    /// 3. pak_mods/*.pak（FMM 按文件名顺序，x0000 在前）
    /// </summary>
    public static IEnumerable<string> EnumeratePaks(string gameDir, bool includeMods = true)
    {
        if (!Directory.Exists(gameDir)) yield break;

        foreach (var p in Directory.GetFiles(gameDir, "re_chunk_*.pak")
                     .OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
            yield return p;

        var dlc = Path.Combine(gameDir, "dlc");
        if (Directory.Exists(dlc))
            foreach (var p in Directory.GetFiles(dlc, "*.pak").OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
                yield return p;

        if (!includeMods) yield break;   // 关掉 MOD 时只读原版 + DLC

        var mods = Path.Combine(gameDir, "pak_mods");
        if (Directory.Exists(mods))
            foreach (var p in Directory.GetFiles(mods, "*.pak").OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
                yield return p;
    }

    /// <summary>扫 natives/ 目录里的散文件（FMM 的 loose 模式），它们覆盖 pak。</summary>
    private int ScanLoose(string gameDir, Action<string>? log)
    {
        _loose.Clear();
        var natives = Path.Combine(gameDir, "natives");
        if (!Directory.Exists(natives)) return 0;

        var n = 0;
        foreach (var file in Directory.EnumerateFiles(natives, "*", SearchOption.AllDirectories))
        {
            var p = file.Replace('\\', '/');
            var m = NameOfPath().Match(p);
            if (!m.Success) continue;
            _loose[(m.Groups[1].Value.ToLowerInvariant(), m.Groups[2].Value.ToLowerInvariant())] = file;
            n++;
        }
        if (n > 0) log?.Invoke($"散文件 {n} 个（覆盖 pak）");
        return n;
    }

    /// <summary>读 pak 自带的 MANIFEST.TXT（pak v4 也能从中拿到完整路径表）。</summary>
    private static IEnumerable<string> PathsFromManifest(string pakPath, Action<string>? log)
    {
        List<string> lines = new();
        try
        {
            var reader = new PakReader { PakFilePriority = [pakPath], EnableConsoleLogging = false };
            reader.AddFiles(PakUtils.ManifestFilepath);
            foreach (var (_, stream) in reader.FindFiles())
            {
                using var sr = new StreamReader(stream, System.Text.Encoding.UTF8);
                string? line;
                while ((line = sr.ReadLine()) != null)
                {
                    line = line.Trim();
                    if (line.Length > 8) lines.Add(line);
                }
            }
        }
        catch (Exception e)
        {
            log?.Invoke("manifest 读取失败 " + Path.GetFileName(pakPath) + ": " + e.Message);
        }
        return lines;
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
