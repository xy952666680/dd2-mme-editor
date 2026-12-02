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
| `js/core/util.js`（已存在） | `$` `$$` `el` `T` `isNullTexPath` | 手写 |
| `js/core/state.js`（已存在） | `S` `MASK64` `CAT_PFX` `toU64` `maskHex` `maskDec` `maskDecU` `bitOf` | 手写 |
| `js/core/hooks.js` | `hooks` | 手写 |
| `js/core/api.js` | `postJSON` `apiMesh` `apiMdf` `apiTex` `loadData` | `loadData` |
| `js/ui/list.js` | `fillCats` `fillGenders` `renderList` `filterOf` `saveFilters` `selectStyle` | 同名 |
| `js/ui/shell.js` | `renderStatus` `wireTop` `initSplitters` `initTitleBar` `updateGate` `askGameDir` `recheckProbe` `reloadApp` `installProbe` | 同名 |
| `js/editor/mask.js` | `renderPart` `groupsOf` `currentMask` | 同名 |
| `js/editor/fields.js` | `renderEditor` `renderOther` `otherField` `partLabel` `hideWholePart` | 同名 |
| `js/viewer/scene.js` | `initViewer` `fitDistance` `updateCamera` `show` `highlightGid` `scene` `camera` `root` `raycaster` `ndc` | 同名 + 新 `show` |
| `js/viewer/mesh.js` | `ensurePartMeshForEditor` `ensureDeps` `ensureMatCandidates` `pickMaterial` `registerGroups` `loadMesh` `applyMask` `meshCandidates` `mdfCandidates` `loadTex` `getMdf` `applyMaskMap` `numOrStr` `fetchMeshData` | 同名 |
| `js/viewer/mannequin.js` | `mannequinActive` `updateMqVisibility` `initMannequin` `fillSlotSelect` `syncSlotSelects` `addMeshGroups` `applyTexToMeshes` `renderMannequin` `refreshMannequinVisibility` | 同名 |
| `js/export/diff.js` | `diffStyle` `editedStyles` `jsonPathOf` `renderCurrentJson` `refreshJson` `updateEditedMarks` `downloadText` | 同名 |
| `js/export/fmm.js` | `packFmm` `renderActionBar` `clearStyle` `clearAll` | 同名 |
| `js/main.js` | 无导出；启动流程 `boot()` | 原 boot |

## hooks 机制

`core/hooks.js` 只导出 `hooks` 对象，是底层模块回调上层的唯一通道。当前槽位：

`renderEditor` `renderList` `renderStatus` `initMannequin` `refreshJson` `updateEditedMarks`
`renderMannequin` `loadMesh` `renderActionBar` `fillCats` `selectStyle` `syncSlotSelects`
`mannequinActive` `refreshMannequinVisibility` `currentMask` `hideWholePart` `filterOf`

- 启动时由 `main.js` 在调用 `loadData()` **之前**用 `Object.assign(hooks, {...})` 注入真实实现；
  `loadData()` 内部再通过 `hooks.fillCats()` / `hooks.renderList()` / `hooks.renderStatus()` /
  `hooks.initMannequin()` 触发首次渲染。
- 底层模块（`core/api.js`、`viewer/mesh.js`、`editor/mask.js` 等）只能调用 `hooks.xxx()`，
  不能 import `main.js` 或 `ui/*` 等上层模块；`core/hooks.js` 里的空函数只是加载阶段的兜底。
- 新增跨层回调时先加槽位，再在 `main.js` 注入；不要用反向 import 代替 hooks。

## 依赖方向

```
core  ←  viewer / editor / ui / export  ←  main.js
```

- `core/*` 只依赖 `core/*`，不 import 任何上层模块；`viewer/*` 依赖 `core/*` 和 viewer 内部模块；
  `export/*` 依赖 `core/*`；`editor/*`、`ui/*` 依赖 `core/*` 及更低的 viewer/export 模块；
  `main.js` 在最高层装配所有模块并注入 hooks。
- 禁止反向 import、禁止 `import *`；跨模块调用一律具名 import。
- 每次重构后运行 `node scripts/check-cycles.mjs`，**必须输出 0 环**（当前 15 个文件无循环依赖）。

## owner 边界

- `viewer/scene.js`：独占 `THREE.Scene` 场景图根 `root`，是唯一能 `root.add()` / `root.remove()` 的文件；
  同时负责相机、取景、拾取、统计与 `show(kind, items)`。
- `viewer/mesh.js`：负责单件网格几何与**材质/贴图/着色器**（含 `applyMaskMap` 的
  `onBeforeCompile` GLSL 注入）；只造 `THREE.Group`，不碰 `root`。
- `viewer/mannequin.js`：只造假人的 `THREE.Group` 数组，交给 `scene.show('mannequin', groups)`。
- `core/api.js`：所有 `/api/*` 数据抓取（`apiMesh` / `apiMdf` / `apiTex` / `loadData`）的唯一入口，
  只做数据通道，不碰 DOM 与 3D 场景。
- 约定：**scene.js 只管场景图与相机，材质/贴图/着色器归 mesh.js**；不要在 scene.js 里塞材质逻辑，
  也不要在 mesh.js 里操作 `root`。

## 验收

1. `node --check` 全部通过。
2. `index.html` 只引 `<script type="module" src="js/main.js">`（i18n.js、three.min.js 仍为普通 script，在 module 之前加载）。
3. 启动后：左栏 1813 条、中栏字段区、3D 单件预览、假人六槽位、差异 JSON、导出按钮全部正常。
