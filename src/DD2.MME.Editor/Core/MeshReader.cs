using ReeLib;

namespace DD2.MME.Editor.Core;

public sealed record MeshGroupJson(int gid, int mat, float[] v, int[] i, float[]? n = null, float[]? t = null);
public sealed record MeshJson(string name, MeshGroupJson[] groups, string[] materials, float[] bbox,
                              int lodCount, int lod, string? error = null);

/// <summary>网格 -> 给 three.js 的扁平数据（按 viscon 组切）。</summary>
public static class MeshReader
{
    /// <summary>只读材质名列表（不建几何），给材质反查用。</summary>
    public static string[] MaterialsOf(byte[] bytes, string entryPath)
    {
        using var fh = new FileHandler(new MemoryStream(bytes), entryPath);
        var mf = new MeshFile(fh);
        mf.Read();
        return mf.MaterialNames.Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    }

    public static MeshJson Export(string name, byte[] bytes, string entryPath, int lodIndex = 0)
    {
        using var fh = new FileHandler(new MemoryStream(bytes), entryPath);
        var mf = new MeshFile(fh);
        mf.Read();

        // DD2 的网格有 streaming 段：主体低模 + 流式高模，不合并就只有个"素体"
        try
        {
            if (mf.StreamingInfo != null && mf.StreamingBuffers is { Count: > 0 })
            {
                fh.Seek(0);
                mf.LoadStreamingData(fh);
                mf.MergeStreamingMeshData();
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("流式网格合并失败 " + name + ": " + ex.Message);
        }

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
                var norms = sub.NormalsTangents;
                var hasNormals = norms.Length == pos.Length;
                var nrm = hasNormals ? new float[pos.Length * 3] : null;
                var uvs = sub.UV0;
                var hasUvs = uvs.Length == pos.Length;
                var uvt = hasUvs ? new float[pos.Length * 2] : null;
                for (int k = 0; k < pos.Length; k++)
                {
                    var p = pos[k];
                    flat[k * 3 + 0] = Round(p.X);
                    flat[k * 3 + 1] = Round(p.Y);
                    flat[k * 3 + 2] = Round(p.Z);
                    if (p.X < minX) minX = p.X; if (p.X > maxX) maxX = p.X;
                    if (p.Y < minY) minY = p.Y; if (p.Y > maxY) maxY = p.Y;
                    if (p.Z < minZ) minZ = p.Z; if (p.Z > maxZ) maxZ = p.Z;
                    if (hasNormals)
                    {
                        var nv = norms[k].Normal;
                        nrm![k * 3 + 0] = Round(nv.X);
                        nrm[k * 3 + 1] = Round(nv.Y);
                        nrm[k * 3 + 2] = Round(nv.Z);
                    }
                    if (hasUvs)
                    {
                        var uv = uvs[k];
                        uvt![k * 2 + 0] = Round((float)uv.x);
                        uvt[k * 2 + 1] = Round((float)uv.y);
                    }
                }

                // 索引可能是「整块 buffer 的绝对下标」，也可能是「子网格内相对下标」，
                // 两种都试：哪种全部落在范围内就用哪种（DD2 里两种都存在）
                var ind = new int[idx.Length];
                var baseIdx = sub.vertsIndexOffset;
                bool absOk = true, relOk = true;
                for (int k = 0; k < idx.Length; k++)
                {
                    int v0 = idx[k];
                    if (v0 < baseIdx || v0 >= baseIdx + verts) absOk = false;
                    if (v0 < 0 || v0 >= verts) relOk = false;
                    if (!absOk && !relOk) break;
                }
                for (int k = 0; k < idx.Length; k++)
                {
                    int local = absOk ? idx[k] - baseIdx : idx[k];
                    ind[k] = (local >= 0 && local < verts) ? local : 0;
                }

                groups.Add(new MeshGroupJson(group.groupId, sub.materialIndex, flat, ind, nrm, uvt));
            }
        }

        var bbox = groups.Count == 0 ? new float[6] : [minX, minY, minZ, maxX, maxY, maxZ];
        return new MeshJson(name, groups.ToArray(), mf.MaterialNames.ToArray(), bbox, lods.Count, lod);
    }

    private static float Round(float v) => MathF.Round(v, 4);
}
