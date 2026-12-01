using ReeLib;

namespace DD2.MME.Editor.Core;

public sealed record MeshGroupJson(int gid, int mat, float[] v, int[] i);
public sealed record MeshJson(string name, MeshGroupJson[] groups, string[] materials, float[] bbox,
                              int lodCount, int lod, string? error = null);

/// <summary>网格 -> 给 three.js 的扁平数据（按 viscon 组切）。</summary>
public static class MeshReader
{
    public static MeshJson Export(string name, byte[] bytes, string entryPath, int lodIndex = 0)
    {
        using var fh = new FileHandler(new MemoryStream(bytes), entryPath);
        var mf = new MeshFile(fh);
        mf.Read();

        if (mf.MeshData == null)
            return new MeshJson(name, [], [], [], 0, 0, "网格没有主数据（可能只有 shadow/streaming）");

        var lods = mf.MeshData.LODs;
        var lod = Math.Clamp(lodIndex, 0, Math.Max(0, lods.Count - 1));
        if (lods.Count == 0)
            return new MeshJson(name, [], [], [], 0, 0, "网格没有 LOD");

        var groups = new List<MeshGroupJson>(lods[lod].MeshGroups.Count);
        float minX = float.MaxValue, minY = float.MaxValue, minZ = float.MaxValue;
        float maxX = float.MinValue, maxY = float.MinValue, maxZ = float.MinValue;

        foreach (var group in lods[lod].MeshGroups)
        {
            foreach (var sub in group.Submeshes)
            {
                var verts = sub.vertCount;
                if (verts <= 0) continue;

                var pos = sub.Positions;
                var idx = sub.Indices;
                if (pos.Length == 0) continue;

                var flat = new float[pos.Length * 3];
                for (int k = 0; k < pos.Length; k++)
                {
                    var p = pos[k];
                    flat[k * 3 + 0] = Round(p.X);
                    flat[k * 3 + 1] = Round(p.Y);
                    flat[k * 3 + 2] = Round(p.Z);
                    if (p.X < minX) minX = p.X; if (p.X > maxX) maxX = p.X;
                    if (p.Y < minY) minY = p.Y; if (p.Y > maxY) maxY = p.Y;
                    if (p.Z < minZ) minZ = p.Z; if (p.Z > maxZ) maxZ = p.Z;
                }

                // 索引是整块 buffer 的绝对下标，转成子网格内的相对下标
                var ind = new int[idx.Length];
                var baseIdx = sub.vertsIndexOffset;
                for (int k = 0; k < idx.Length; k++)
                {
                    var local = idx[k] - baseIdx;
                    ind[k] = (local >= 0 && local < verts) ? local : 0;
                }

                groups.Add(new MeshGroupJson(group.groupId, sub.materialIndex, flat, ind));
            }
        }

        var bbox = groups.Count == 0 ? new float[6] : [minX, minY, minZ, maxX, maxY, maxZ];
        return new MeshJson(name, groups.ToArray(), mf.MaterialNames.ToArray(), bbox, lods.Count, lod);
    }

    private static float Round(float v) => MathF.Round(v, 4);
}
