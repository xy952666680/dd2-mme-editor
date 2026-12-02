using System.Text.Json;

namespace DD2.MME.Editor.Core;

/// <summary>
/// 材质反查索引：材质名 -> 哪些 mdf2 里有它。
/// 网格自带 MaterialNames，mdf2 自带 materialName 列表，两边同名即可精确匹配，
/// 不再靠文件名前缀猜（REE 的查看器就是这么猜错的）。
/// </summary>
public sealed class MaterialIndex
{
    private readonly Dictionary<string, HashSet<string>> _byMaterial = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, string[]> _byMdf = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    public bool Ready { get; private set; }
    public string? Error { get; private set; }
    public int MdfCount => _byMdf.Count;
    public int MaterialCount => _byMaterial.Count;

    private string CacheFile => Path.Combine(AppPaths.DataDir, "material-index.json");


    /// <summary>清空索引文件与内存表，下次 Build 重建。</summary>
    public void Reset()
    {
        lock (_lock)
        {
            _byMaterial.Clear();
            _byMdf.Clear();
            Ready = false;
            Error = null;
        }
        try { if (File.Exists(CacheFile)) File.Delete(CacheFile); } catch { }
    }

    /// <summary>某个网格的材质名被哪些 mdf2 覆盖（按命中数排序）。</summary>
    public List<(string mdf2, int hit, int total)> Rank(IEnumerable<string> meshMaterials)
    {
        var mats = meshMaterials.Where(m => !string.IsNullOrWhiteSpace(m)).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        var score = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        lock (_lock)
        {
            foreach (var m in mats)
            {
                if (!_byMaterial.TryGetValue(m, out var set)) continue;
                foreach (var mdf in set) score[mdf] = score.GetValueOrDefault(mdf) + 1;
            }
        }
        return score.Select(kv => (kv.Key, kv.Value, mats.Length))
                    .OrderByDescending(x => x.Value)
                    .ThenBy(x => x.Key, StringComparer.OrdinalIgnoreCase)
                    .ToList();
    }

    public string[] MaterialsOf(string mdf2)
    {
        lock (_lock) return _byMdf.TryGetValue(mdf2, out var a) ? a : [];
    }

    /// <summary>建立索引：优先读缓存，缓存对不上才重新扫全部 mdf2。</summary>
    public void Build(GameFiles files, bool force = false, Action<string>? log = null)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var signature = files.MdfNames.Count() + "@" + string.Join(",", files.PakPaths.Select(Path.GetFileName));

        if (!force && TryLoadCache(signature, log))
        {
            Ready = true;
            log?.Invoke($"材质索引（缓存）: {MdfCount} 个 mdf2 / {MaterialCount} 个材质名 / {sw.ElapsedMilliseconds}ms");
            return;
        }

        var cache = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
        var names = files.MdfNames.ToArray();
        var done = 0;

        foreach (var mdf in names)
        {
            try
            {
                var bytes = files.Read(mdf, "mdf2");
                if (bytes == null) continue;
                var data = MdfReader.Export(mdf, bytes, files.PathOf(mdf, "mdf2")!);
                var mats = data.materials.Select(m => m.name).Where(n => !string.IsNullOrWhiteSpace(n)).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
                if (mats.Length == 0) continue;
                cache[mdf] = mats;
            }
            catch (Exception e)
            {
                AppPaths.Log($"材质索引跳过 {mdf}: {e.Message}");
            }

            if (++done % 200 == 0) log?.Invoke($"材质索引 {done}/{names.Length}");
        }

        lock (_lock)
        {
            _byMaterial.Clear();
            _byMdf.Clear();
            foreach (var (mdf, mats) in cache)
            {
                _byMdf[mdf] = mats;
                foreach (var m in mats)
                {
                    if (!_byMaterial.TryGetValue(m, out var set))
                        _byMaterial[m] = set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    set.Add(mdf);
                }
            }
            Ready = true;
        }

        SaveCache(signature, cache);
        log?.Invoke($"材质索引: {MdfCount} 个 mdf2 / {MaterialCount} 个材质名 / {sw.ElapsedMilliseconds}ms");
    }

    private bool TryLoadCache(string signature, Action<string>? log)
    {
        try
        {
            if (!File.Exists(CacheFile)) return false;
            using var doc = JsonDocument.Parse(File.ReadAllText(CacheFile));
            var root = doc.RootElement;
            if (root.GetProperty("sig").GetString() != signature) return false;
            var map = root.GetProperty("map");
            lock (_lock)
            {
                _byMaterial.Clear();
                _byMdf.Clear();
                foreach (var kv in map.EnumerateObject())
                {
                    var mats = kv.Value.EnumerateArray().Select(x => x.GetString()!).ToArray();
                    _byMdf[kv.Name] = mats;
                    foreach (var m in mats)
                    {
                        if (!_byMaterial.TryGetValue(m, out var set))
                            _byMaterial[m] = set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        set.Add(kv.Name);
                    }
                }
            }
            return _byMdf.Count > 0;
        }
        catch (Exception e)
        {
            log?.Invoke("材质索引缓存读取失败: " + e.Message);
            return false;
        }
    }

    private void SaveCache(string signature, Dictionary<string, string[]> map)
    {
        try
        {
            var obj = new { sig = signature, map };
            File.WriteAllText(CacheFile, JsonSerializer.Serialize(obj));
        }
        catch (Exception e)
        {
            AppPaths.Log("材质索引缓存写入失败: " + e.Message);
        }
    }
}
