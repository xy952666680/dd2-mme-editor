# DD2 MME 编辑器（桌面版）

Dragon's Dogma 2 的 `MeshModEnabler` JSON 编辑器 + 3D 预览。
目标：**在 3D 里勾分组 → 自动算出 64 位部件掩码**，按样式字段（`_XxxSkinID`）解析材质，不再靠文件名配对。

## 技术栈

| 层 | 用什么 | 为什么 |
|---|---|---|
| 游戏文件读取 | **REE-Lib**（`libs/REE-Lib.dll`，MIT） | pak v4 直读 + 网格/材质解析，跟 ContentEditor 同一套实现 |
| 后端 | .NET 10（Kestrel 本地服务） | 只做数据处理，不做 UI |
| 窗口 | WinForms + WebView2 | 系统自带 Chromium，前端可全用 Web |
| 前端 | 原生 HTML/CSS/JS + three.js | 3D 迭代最快 |

**不落盘、不调外部 exe**：定游戏目录 → 读 `re_chunk_000.pak` 条目表（实测 3737 个文件 / 16 个 pak / 120ms）→ 点哪个网格解哪个。

## 目录

```
src/DD2.MME.Editor/          主程序
  Core/GameFiles.cs          pak 索引（ReeLib PakFile + 路径清单）
  Core/MeshReader.cs         .mesh -> 分组/顶点/索引/材质名 JSON
  Core/MdfReader.cs          .mdf2 -> 材质/纹理列表
  Core/StylesBuilder.cs      游戏样式表（probe dump -> 前端数据）
  Web/ApiServer.cs           /api/*
  UI/MainWindow.cs           WebView2 窗口
  wwwroot/                   前端（index.html / app.css / js / i18n）
res/paths/equipment.list     装备网格与材质的路径清单（pak v4 只存 hash，必须有清单）
res/*.json                   部件位表（从游戏枚举 dump 得来）
libs/REE-Lib.dll             MIT，来自 kagenocookie/RE-Engine-Lib
docs/ui-mockup-1680.png      UI 草图
```

## 跑起来

```bash
# 需要 .NET 10 SDK
cd src/DD2.MME.Editor
dotnet build
./bin/Debug/net10.0-windows/DD2.MME.Editor.exe          # 带窗口
./bin/Debug/net10.0-windows/DD2.MME.Editor.exe --headless  # 只起服务，调试 API
```

首次启动自动找 Steam 目录；找不到用界面上的「选择游戏目录」。样式数据需要游戏里跑过 REFramework 探针（`reframework/data/001_probe12.json`）。

## i18n

前端 `wwwroot/i18n/{zh-CN,en,ja}.json`，`data-i18n` 属性 + `I18N.t()`。
**后端只返错误码**（`mesh_not_found` 等），文案全在语言包里，加语言不用改 C#。

## 已验证的事实

- `visconGroupNum` = 掩码位号。`tops_012_bd_m` 网格组 `[0,1,16,17,19,26,27,30,40,50,60,61,62,63]` 全部落在 `Tops_012._BdPartsEnable = 0xe00401004e0b8003` 的置位里。
- 网格自带 `MaterialNames`（`bd_012_0_0_Iron_mat` 等），材质名不必反查 mdf2。
- **坑**：`new FileHandler(stream)` 不带路径 → 拿不到文件版本 → `Unknown mesh file format`。必须传 pak 里的原始路径（`.mesh.260421070` 后缀即版本）。

## 许可

代码：本仓库。`libs/REE-Lib.dll` 与 `libs/ZstdSharp.dll` 遵循各自 MIT 许可，版权归原作者。
