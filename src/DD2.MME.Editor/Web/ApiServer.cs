using System.IO.Compression;
using System.Text.Json;
using DD2.MME.Editor.Core;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DD2.MME.Editor.Web;

/// <summary>本地 HTTP 服务：给 WebView2 里的前端供数据。</summary>
public sealed class ApiServer
{
    private readonly AppHost _host;
    private WebApplication? _app;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = null,   // 保持字段名原样（前端按 gid/mat/v/i 读）
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    public ApiServer(AppHost host) => _host = host;

    public async Task<string> StartAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddResponseCompression(o =>
        {
            o.EnableForHttps = true;
            o.Providers.Add<GzipCompressionProvider>();
            o.MimeTypes = ["application/json", "text/html", "application/javascript", "text/css", "text/plain"];
        });
        builder.Services.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);

        var app = builder.Build();
        app.UseResponseCompression();

        // WebView2 会缓存静态资源：UI 更新后老页面会一直跑旧 JS，这里统一禁掉缓存
        app.Use(async (ctx, next) =>
        {
            var path = ctx.Request.Path.Value ?? "";
            if (path == "/" || path.EndsWith(".js") || path.EndsWith(".css") || path.EndsWith(".json") || path.EndsWith(".html"))
                ctx.Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";
            await next();
        });

        app.MapGet("/", () => ServeFile("index.html"));
        app.MapGet("/api/status", () => Json(new
        {
            gameDir = _host.Settings.GameDir,
            paks = _host.Files.PakPaths.Select(Path.GetFileName).ToArray(),
            files = _host.Files.FileCount,
            loose = _host.Files.LooseCount,
            meshes = _host.Files.MeshNames.Count(),
            mdfs = _host.Files.MdfNames.Count(),
            state = _host.LoadState,
            error = _host.Files.Error,
            lang = _host.Settings.Lang,
            mods = _host.Settings.LoadMods,
            probeRef = AppHost.ProbeState(_host.Settings.GameDir).refDir,
            probeLua = AppHost.ProbeState(_host.Settings.GameDir).lua,
            probeJson = AppHost.ProbeState(_host.Settings.GameDir).json,
            /* 游戏里已装的 MME JSON —— 有的话探针数据就已经是改后的值 */
            mmeMods = MmeDb.Scan(_host.Settings.GameDir).Select(m => new { m.style, m.gender, m.category, m.relPath }).ToArray(),
            version = typeof(ApiServer).Assembly.GetName().Version?.ToString(),
        }));

        app.MapPost("/api/game", async (HttpRequest req) =>
        {
            var body = await JsonSerializer.DeserializeAsync<GameDirRequest>(req.Body);
            var dir = body?.dir;
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir))
                return Json(new { ok = false, error = "dir_not_found", dir });
            _host.Settings.GameDir = dir;
            _host.Settings.Save();
            Task.Run(() => _host.LoadGame(dir));
            return Json(new { ok = true, dir });
        });

        // 打包 FMM zip
        app.MapPost("/api/pack", async (HttpRequest req) =>
        {
            var body = await JsonSerializer.DeserializeAsync<PackRequest>(req.Body);
            if (body?.files == null || body.files.Count == 0) return Err("nothing_to_pack");

            string? dir, name;
            if (!string.IsNullOrWhiteSpace(body.path))
            {
                // 前端用「另存为」选好的完整 zip 路径：目录 = 所在目录，名字 = 文件名去扩展名
                var full = body.path!.Trim();
                dir = Path.GetDirectoryName(full);
                name = Path.GetFileNameWithoutExtension(full);
                if (string.IsNullOrWhiteSpace(name)) name = "MME_JSON";
            }
            else
            {
                dir = _host.Settings.ModsDir;
                name = body.name ?? "MME_JSON";
            }

            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir))
                return Json(new { error = "mods_dir_unset", modsDir = dir });

            try
            {
                var files = body.files.Select(f => new PackFile(f.folder, f.path, f.content));
                var r = Packer.Pack(dir, name!, files);
                if (r.path != null)
                {
                    // 记住导出目录，「打开目录」直接去这儿
                    _host.Settings.ModsDir = dir;
                    _host.Settings.Save();
                }
                return Json(new { path = r.path, error = r.error, items = r.items, bytes = r.bytes });
            }
            catch (Exception e)
            {
                AppPaths.Log("打包异常: " + e);
                return Err("pack_failed", null, e.Message);
            }
        });

        // 另存为：前端通过「另存为」对话框拿到完整路径后，把文本内容发过来落盘
        app.MapPost("/api/save-file", async (HttpRequest req) =>
        {
            var body = await JsonSerializer.DeserializeAsync<SaveFileRequest>(req.Body);
            if (string.IsNullOrWhiteSpace(body?.path)) return Err("no_path");
            try
            {
                var dir = Path.GetDirectoryName(body!.path!);
                if (!string.IsNullOrWhiteSpace(dir)) Directory.CreateDirectory(dir!);
                await File.WriteAllTextAsync(body.path!, body.content ?? "", new System.Text.UTF8Encoding(false));
                if (!string.IsNullOrWhiteSpace(dir)) { _host.Settings.ModsDir = dir; _host.Settings.Save(); }
                AppPaths.Log("已保存 " + body.path);
                return Json(new { ok = true, path = body.path });
            }
            catch (Exception e) { return Err("save_failed", body.path, e.Message); }
        });

        // 设置 FMM Mods 目录
        // 打开文件夹（Mods / 游戏目录）
        // 重建数据库：清缓存 + 删旧数据 + 重装探针（下次进游戏跑一次就有了）
        app.MapPost("/api/rebuild-db", async (HttpRequest req) =>
        {
            try
            {
                var body = await JsonSerializer.DeserializeAsync<RebuildRequest>(req.Body);
                var mods = MmeDb.Scan(_host.Settings.GameDir);
                // 游戏里还挂着 MME JSON → 不重建：先让用户停用，否则 dump 出来的是改后的值
                if (mods.Length > 0 && body?.disableMods != true)
                {
                    return Json(new
                    {
                        ok = false,
                        reason = "mme_present",
                        count = mods.Length,
                        items = mods.Select(m => new { m.style, m.gender, m.relPath }).ToArray(),
                    });
                }
                _host.Materials.Reset();
                var ok = _host.RebuildProbeData(body?.disableMods == true, AppPaths.Log);
                return Json(new { ok, needRun = ok, disabled = body?.disableMods == true ? mods.Length : 0 });
            }
            catch (Exception e)
            {
                AppPaths.Log("重建数据库失败: " + e);
                return Err("rebuild_failed", null, e.Message);
            }
        });

        app.MapGet("/api/open", (string what) =>
        {
            var dir = what switch
            {
                "mods" => _host.Settings.ModsDir,
                "mmemods" => MmeDb.DirOf(_host.Settings.GameDir),
                _ => _host.Settings.GameDir,
            };
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return Err("dir_not_found");
            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true }); }
            catch (Exception e) { return Err("open_failed", dir, e.Message); }
            return Json(new { ok = true, dir });
        });

        app.MapPost("/api/modsdir", async (HttpRequest req) =>
        {
            var body = await JsonSerializer.DeserializeAsync<ModsDirRequest>(req.Body);
            if (string.IsNullOrWhiteSpace(body?.dir) || !Directory.Exists(body.dir))
                return Json(new { ok = false, error = "dir_not_found" });
            _host.Settings.ModsDir = body.dir;
            _host.Settings.Save();
            return Json(new { ok = true, dir = body.dir });
        });

        app.MapPost("/api/mods", async (HttpRequest req) =>
        {
            var body = await JsonSerializer.DeserializeAsync<ModsRequest>(req.Body);
            if (body?.on != null)
            {
                _host.Settings.LoadMods = body.on.Value;
                _host.Settings.Save();
                var dir = _host.Settings.GameDir;
                if (!string.IsNullOrWhiteSpace(dir)) Task.Run(() => _host.LoadGame(dir!));
            }
            return Json(new { ok = true, mods = _host.Settings.LoadMods });
        });

        app.MapPost("/api/lang", async (HttpRequest req) =>
        {
            var body = await JsonSerializer.DeserializeAsync<LangRequest>(req.Body);
            if (!string.IsNullOrWhiteSpace(body?.lang))
            {
                _host.Settings.Lang = body!.lang;
                _host.Settings.Save();
            }
            return Json(new { ok = true, lang = _host.Settings.Lang });
        });

        app.MapPost("/api/clear-cache", async () =>
        {
            try
            {
                _host.Materials.Reset();
                // 重建索引（后台），前端清完自己的缓存会刷新再来
                _ = Task.Run(() => _host.Materials.Build(_host.Files, log: AppPaths.Log));
                await Task.CompletedTask;
                return Results.Json(new { ok = true });
            }
            catch (Exception e) { return Results.Json(new { ok = false, error = e.Message }); }
        });

        app.MapGet("/api/data", () => _host.Styles == null
            ? Err("data_not_ready")
            : Json(_host.Styles));

        // 伴随文件内部结构（clsp 碰撞体 / gpuc 网格哈希 / chain 骨骼链）
        app.MapGet("/api/deps", (string mesh) =>
        {
            if (string.IsNullOrWhiteSpace(mesh)) return Err("name_required");
            try { return Json(CompanionReader.Read(_host.Files, mesh)); }
            catch (Exception e) { return Err("deps_failed", mesh, e.Message); }
        });

        // 文件归属：这个网格/材质最终来自哪个 pak（mod 覆盖验证用）
        app.MapGet("/api/where", (string name) => Json(new
        {
            name,
            mesh = _host.Files.SourceOf(name, "mesh"),
            mdf2 = _host.Files.SourceOf(name, "mdf2"),
            tex = _host.Files.SourceOf(name, "tex"),
            clsp = _host.Files.SourceOf(name, "clsp"),
            gpuc = _host.Files.SourceOf(name, "gpuc"),
        }));

        // 贴图：.tex -> DDS（原始块压缩，交给 WebGL 的 s3tc/rgtc/bptc）
        app.MapGet("/api/tex", (string name, bool? info, int? mips, string? path) =>
        {
            if (string.IsNullOrWhiteSpace(name)) return Err("name_required");
            var texName = TexReader.NameOf(name);

            // 清单没收录的贴图（旧清单 / DLC / 大小写不一致）：拿 mdf2 里的原始路径直接去 pak 里探
            byte[]? probeBytes = null; string? probePath = null;
            if (_host.Files.Read(texName, "tex") == null && !string.IsNullOrWhiteSpace(path))
            {
                var hit = _host.Files.ProbePath(path);
                if (hit != null) { probeBytes = hit.Value.data; probePath = hit.Value.path; }
            }

            if (info == true)
            {
                if (probeBytes != null) return Json(new { name = texName, path = probePath, source = "probe", bytes = probeBytes.Length });
                var i = TexReader.Info(_host.Files, texName);
                return i == null ? Err("tex_not_found", texName) : Json(i);
            }

            byte[]? dds;
            string? err;
            if (probeBytes != null) dds = TexReader.ToDdsRaw(probeBytes, probePath!, mips ?? 3, out err);
            else dds = TexReader.ToDds(_host.Files, texName, mips ?? 3, out err);
            if (dds == null) return Err(err ?? "tex_failed", texName);
            return Results.Bytes(dds, "application/octet-stream");
        });

        app.MapGet("/api/pakinfo", () =>
            Json(_host.Files.PakStats().Select(x => new { pak = x.pak, entries = x.entries, named = x.named }).ToArray()));

        // 调试：按路径探测 pak 条目是否存在
        app.MapGet("/api/probe", (string path) =>
        {
            var hit = _host.Files.ProbePath(path);
            return Json(hit == null
                ? new { found = false, path }
                : new { found = true, path = hit.Value.path, bytes = hit.Value.data.Length });
        });

        app.MapGet("/api/meshes", () => Json(_host.Files.MeshNames.ToArray()));
        app.MapGet("/api/mdfs", () => Json(_host.Files.MdfNames.ToArray()));

        // 网格 -> 它能用的材质名 -> 哪些 mdf2 覆盖这些材质名
        app.MapGet("/api/materials", (string mesh) =>
        {
            if (string.IsNullOrWhiteSpace(mesh)) return Err("name_required");
            var bytes = _host.Files.Read(mesh, "mesh");
            if (bytes == null) return Err("mesh_not_found", mesh);
            try
            {
                var mats = MeshReader.MaterialsOf(bytes, _host.Files.PathOf(mesh, "mesh")!);
                var rank = _host.Materials.Ready
                    ? _host.Materials.Rank(mats).Select(x => new { mdf2 = x.mdf2, hit = x.hit, total = x.total }).ToArray()
                    : [];
                // 伴随文件：换网格后这些开关要跟着走，否则游戏会去找不存在的文件
                var companions = new Dictionary<string, bool>
                {
                    ["chain"] = _host.Files.Has(mesh, "chain"),
                    ["clsp"] = _host.Files.Has(mesh, "clsp"),
                    ["gpuc"] = _host.Files.Has(mesh, "gpuc"),
                };
                return Json(new { mesh, materials = mats, candidates = rank, indexReady = _host.Materials.Ready, companions });
            }
            catch (Exception e)
            {
                AppPaths.Log($"读网格材质 {mesh} 失败: {e}");
                return Err("mesh_parse_failed", mesh, e.Message);
            }
        });

        app.MapGet("/api/mesh", async (string name, int? lod) =>
        {
            if (string.IsNullOrWhiteSpace(name)) return Err("name_required");
            var bytes = _host.Files.Read(name, "mesh");
            if (bytes == null) return Err("mesh_not_found", name);
            try
            {
                var data = MeshReader.Export(name, bytes, _host.Files.PathOf(name, "mesh")!, lod ?? 0);
                return Results.Text(JsonSerializer.Serialize(data, JsonOpts), "application/json; charset=utf-8");
            }
            catch (Exception e)
            {
                AppPaths.Log($"解析网格 {name} 失败: {e}");
                return Json(new { error = e.Message });
            }
        });

        app.MapGet("/api/mdfdump", (string name) =>
        {
            var bytes = _host.Files.Read(name, "mdf2");
            if (bytes == null) return Err("mdf_not_found", name);
            try { return Json(MdfReader.DumpHeader(name, bytes, _host.Files.PathOf(name, "mdf2")!)); }
            catch (Exception e) { return Json(new { error = e.Message }); }
        });

        app.MapGet("/api/mdf", (string name) =>
        {
            var bytes = _host.Files.Read(name, "mdf2");
            if (bytes == null) return Err("mdf_not_found", name);
            try { return Json(MdfReader.Export(name, bytes, _host.Files.PathOf(name, "mdf2")!)); }
            catch (Exception e) { return Json(new { error = e.Message }); }
        });

        // 静态文件（wwwroot，支持子目录如 js/ app.js、i18n/zh-CN.json）
        app.MapGet("/{**path}", (string? path) => ServeFile(path ?? "index.html"));

        await app.StartAsync();
        _app = app;
        var url = app.Urls.First();
        AppPaths.Log("服务已启动: " + url);
        return url;
    }

    public Task StopAsync() => _app?.StopAsync() ?? Task.CompletedTask;

    private static IResult Json(object o) =>
        Results.Text(JsonSerializer.Serialize(o, JsonOpts), "application/json; charset=utf-8");

    /// <summary>错误一律用 code，前端按语言包翻译。</summary>
    private static IResult Err(string code, string? name = null, string? detail = null) =>
        Json(new { error = code, name, detail });

    private static IResult ServeFile(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) name = "index.html";
        var rel = name.Replace('\\', '/').TrimStart('/');
        var path = Path.GetFullPath(Path.Combine(AppPaths.WwwRoot, rel));
        var root = Path.GetFullPath(AppPaths.WwwRoot) + Path.DirectorySeparatorChar;
        if (!path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return Results.NotFound("404");
        if (!File.Exists(path)) return Results.NotFound("404 " + rel);
        var ext = Path.GetExtension(path).ToLowerInvariant();
        var mime = ext switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" => "application/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".json" => "application/json; charset=utf-8",
            ".png" => "image/png",
            ".ico" => "image/x-icon",
            _ => "application/octet-stream",
        };
        // 文本类：显式 no-store，避免 WebView2 缓存旧版 UI
        if (ext is ".html" or ".css" or ".js" or ".json")
            return Results.Text(File.ReadAllText(path), mime);
        return Results.File(path, mime);
    }

    private sealed record GameDirRequest(string? dir);
    private sealed record LangRequest(string? lang);
    private sealed record ModsRequest(bool? on);
    private sealed record ModsDirRequest(string? dir);
    private sealed record RebuildRequest(bool? disableMods);
    private sealed record PackRequest(string? name, List<PackFileDto>? files, string? path);
    private sealed record SaveFileRequest(string? path, string? content);
    private sealed record PackFileDto(string folder, string path, string content);
}
