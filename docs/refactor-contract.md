# 前端模块化契约（拆分 app.js 用）

## 现状

`wwwroot/js/app.js` = 2124 行、88 个顶层函数、一个全局 `S`。
病：`root`（three.js 场景根）被 `loadMesh` / `renderMannequin` / `highlightGid` / `frameAll` 四处抢着写，
假人不显示、多件装备叠加都源自这里。目标是把职责切开，**只让 `viewer/scene.js` 拥有 `root`**。

## 规则（所有模块必须遵守）

1. 只做**搬运**：函数体逐字拷贝，不改逻辑、不改函数名、不改 DOM id、不改 i18n key、不改 CSS 类名。
2. 每个文件都是 ES module，用 `export function` / `export const` 导出；除 `main.js` 外不得有副作用（不许在模块顶层执行 DOM 操作或 fetch）。
3. 依赖只允许指向本表列出的模块；相对路径：`../core/state.js` 这种。
4. 跨模块调用一律具名 import，禁止 `import *`。
5. 每个文件顶部写一行注释说明职责。
6. 完成后运行 `node --check <file>`（`node --input-type=module -e "..."` 亦可）确认语法通过。

## 文件与导出

| 文件 | 导出 | 从前身的函数 |
|---|---|---|
| `js/core/util.js`（已存在） | `$` `$$` `el` `T` | 手写 |
| `js/core/state.js`（已存在） | `S` `MASK64` `toU64` `maskHex` `maskDec` `maskDecU` `bitOf` | 手写 |
| `js/core/api.js` | `getJSON` `postJSON` `apiData` `apiMesh` `apiTex` `apiMdf` `apiClearCache` `loadData` | `loadData` |
| `js/ui/list.js` | `CAT_ORDER` `fillCats` `fillGenders` `renderList` `filterOf` `saveFilters` `selectStyle` | 同名 |
| `js/ui/shell.js` | `renderStatus` `wireTop` `initSplitters` `initTitleBar` `updateGate` `askGameDir` `recheckProbe` `reloadApp` `installProbe` | 同名 |
| `js/editor/mask.js` | `renderPart` `groupsOf` `bitNames` `gidsOfMesh` `flagNameOf` `renderRows` `syncRows` `syncInputs` `syncMaskInputs` `maskIdx` `maskIdxOf` `maskOf` `setMaskOf` `currentMask` `setMaskValue` `bitSet` `toggleBit` `setAllBits` `resetMask` `paintRow` | 同名 |
| `js/editor/fields.js` | `renderEditor` `renderOther` `otherField` `partLabel` `hideWholePart` | 同名 |
| `js/viewer/scene.js` | `initViewer` `resizeViewer` `updateCamera` `fitDistance` `clearScene` `frameAll` `highlightGid` `pickGid` `applyMaskMap` `setStats` `scene` `camera` `renderer` `root` | 同名 + 新 `setStats` |
| `js/viewer/mesh.js` | `loadMesh` `ensurePartMeshForEditor` `ensureDeps` `ensureMatCandidates` `pickMaterial` `buildGeometry` `robustBox` `applyMask` `meshCandidates` `mdfCandidates` `parseDDS` `loadTex` `getMdf` `applyTextures` `numOrStr` `fetchMeshData` | 同名 |
| `js/viewer/mannequin.js` | `mannequinActive` `updateMqVisibility` `initMannequin` `fillSlotSelect` `syncSlotSelects` `addMeshGroups` `applyTexToMeshes` `renderMannequin` `refreshMannequinVisibility` | 同名 |
| `js/export/diff.js` | `diffStyle` `editedStyles` `jsonPathOf` `renderCurrentJson` `refreshJson` `downloadText` | 同名 |
| `js/export/fmm.js` | `packFmm` `renderActionBar` `clearStyle` `clearAll` | 同名 |
| `js/main.js` | 无导出；启动流程 `boot()` | 原 boot |

## 允许的依赖方向

```
main.js  →  所有模块
ui/*     →  core/*  editor/*  viewer/*  export/*
editor/* →  core/*  viewer/*  export/*
viewer/* →  core/*
export/* →  core/*
core/*   →  无（util 除外）
```

禁止反向：`core` 不许 import `ui/editor/viewer/export`；`viewer/scene.js` 不许 import 除 `core` 之外的东西。

## 场景归属（关键）

- `viewer/scene.js` 是唯一能 `root.add()` / `root.remove()` 的文件。
- 它导出 `show(kind, items)`：`kind` 为 `'edit'`（单件预览）或 `'mannequin'`（假人），
  内部先清空再按 `items` 添加，并记录 `currentKind`。
- `viewer/mesh.js` 只负责**造** `THREE.Group`（几何+材质+贴图），返回对象，不碰 `root`。
- `viewer/mannequin.js` 同样只造 `THREE.Group` 数组，交给 `scene.show('mannequin', groups)`。
- 于是「假人不显示 / 多件叠加」在结构上不可能再发生。

## 验收

1. `node --check` 全部通过。
2. `index.html` 只引 `<script type="module" src="js/main.js">`（i18n.js、three.min.js 仍为普通 script，在 module 之前加载）。
3. 启动后：左栏 1813 条、中栏字段区、3D 单件预览、假人六槽位、差异 JSON、导出按钮全部正常。
