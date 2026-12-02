using ReeLib;

namespace DD2.MME.Editor.Core;

public sealed record MdfTexture(string type, string path);
/* DD2 的「改色」材质：贴图完全一样，差别只在 mdf2 参数 BaseColor（实测 bt_m=1,1,1 / bt_m_20=0.2,0.2,0.2） */
public sealed record MdfColor(float r, float g, float b, float a);
public sealed record MdfMaterial(string name, string mmtr, MdfTexture[] textures, MdfColor? baseColor);
public sealed record MdfJson(string name, MdfMaterial[] materials, string? error = null);

public static class MdfReader
{
    /* 诊断用：把 mdf2 材质头里的公开字段/属性原样导出来，看有没有调色参数 */
    public static object DumpHeader(string name, byte[] bytes, string entryPath)
    {
        using var fh = new FileHandler(new MemoryStream(bytes), entryPath);
        var mdf = new MdfFile(fh);
        mdf.Read();
        var rows = new List<object>();
        foreach (var m in mdf.Materials)
        {
            var h = m.Header;
            var fields = new Dictionary<string, string>();
            foreach (var f in h.GetType().GetFields())
            {
                object? v = null;
                try { v = f.GetValue(h); } catch { }
                fields[f.Name] = Str(v);
            }
            foreach (var pr in h.GetType().GetProperties())
            {
                object? v = null;
                try { v = pr.GetValue(h); } catch { }
                fields[pr.Name] = Str(v);
            }
            var members = new List<string>();
            foreach (var pr in m.GetType().GetProperties()) members.Add("P:" + pr.Name + ":" + pr.PropertyType.Name);
            foreach (var fd in m.GetType().GetFields()) members.Add("F:" + fd.Name + ":" + fd.FieldType.Name);
            var pars = new List<string>();
            foreach (var pr in m.Parameters)
            {
                var t = pr.GetType();
                var bits = new List<string>();
                foreach (var fd in t.GetFields())
                {
                    object? v = null;
                    try { v = fd.GetValue(pr); } catch { }
                    bits.Add(fd.Name + "=" + Str(v));
                }
                foreach (var pp in t.GetProperties())
                {
                    object? v = null;
                    try { v = pp.GetValue(pr); } catch { }
                    bits.Add(pp.Name + "=" + Str(v));
                }
                pars.Add(string.Join(" ", bits));
            }
            rows.Add(new { h.matName, h.mmtrPath, fields, members, paramSample = pars.Take(6).ToArray(), paramCount = pars.Count });
        }
        return new { name, materials = rows };
    }

    /* 从材质参数里读 BaseColor（RE Engine 的改色就是它，贴图不变） */
    static MdfColor? ReadBaseColor(object material)
    {
        try
        {
            var pars = material.GetType().GetField("Parameters")?.GetValue(material) as System.Collections.IEnumerable;
            if (pars == null) return null;
            foreach (var p in pars)
            {
                var t = p.GetType();
                string? nm = t.GetProperty("paramName")?.GetValue(p) as string
                          ?? t.GetField("paramName")?.GetValue(p) as string;
                if (!string.Equals(nm, "BaseColor", StringComparison.OrdinalIgnoreCase)) continue;

                var vec = t.GetProperty("parameter")?.GetValue(p) ?? t.GetField("parameter")?.GetValue(p);
                if (vec == null) return null;
                // "<0.2, 0.2, 0.2, 1>" 这种 ToString 足够稳（Vector4 / 自定义 RGBA 都适用）
                var txt = vec.ToString() ?? "";
                var nums = txt.Trim('<', '>', ' ')
                    .Split(',', StringSplitOptions.RemoveEmptyEntries)
                    .Select(x => float.TryParse(x.Trim(), System.Globalization.NumberStyles.Float,
                        System.Globalization.CultureInfo.InvariantCulture, out var f) ? f : float.NaN)
                    .ToArray();
                if (nums.Length >= 3 && nums.Take(3).All(x => !float.IsNaN(x)))
                    return new MdfColor(nums[0], nums[1], nums[2], nums.Length > 3 ? nums[3] : 1f);
            }
        }
        catch { }
        return null;
    }

    static string Str(object? v)
    {
        if (v == null) return "";
        switch (v)
        {
            case System.Collections.IEnumerable e and not string:
                var parts = new List<string>();
                foreach (var x in e) parts.Add(Str(x));
                return "[" + string.Join(",", parts) + "]";
            default:
                var s = v.ToString() ?? "";
                return s.Length > 120 ? s[..120] : s;
        }
    }

    public static MdfJson Export(string name, byte[] bytes, string entryPath)
    {
        using var fh = new FileHandler(new MemoryStream(bytes), entryPath);
        var mdf = new MdfFile(fh);
        mdf.Read();

        var list = new List<MdfMaterial>(mdf.Materials.Count);
        foreach (var m in mdf.Materials)
        {
            var tex = m.Textures
                .Select(t => new MdfTexture(t.texType, t.texPath))
                .ToArray();
            list.Add(new MdfMaterial(m.Header.matName, m.Header.mmtrPath, tex, ReadBaseColor(m)));
        }
        return new MdfJson(name, list.ToArray());
    }
}
