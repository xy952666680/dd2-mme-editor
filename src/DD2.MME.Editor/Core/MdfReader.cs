using ReeLib;

namespace DD2.MME.Editor.Core;

public sealed record MdfTexture(string type, string path);
public sealed record MdfMaterial(string name, string mmtr, MdfTexture[] textures);
public sealed record MdfJson(string name, MdfMaterial[] materials, string? error = null);

public static class MdfReader
{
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
            list.Add(new MdfMaterial(m.Header.matName, m.Header.mmtrPath, tex));
        }
        return new MdfJson(name, list.ToArray());
    }
}
