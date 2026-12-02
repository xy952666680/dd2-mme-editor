# Codex 任务（第二轮）：收尾清理 + 文档归位

仓库：`C:\Users\xy952\dd2-mme-editor`，前端 `src/DD2.MME.Editor/wwwroot/js/`（15 个模块）。
上一轮已经：拆模块 → 引入 `core/hooks.js` 断环 → `check-cycles` 报 0 环、`check-modules` 全通过、能构建、真机回归通过、已打包。

这一轮只做**低风险收尾**，不许改变任何 UI 行为。

## 1. `isNullTexPath` 归位

`viewer/mesh.js` 里的 `export function isNullTexPath(p)` 是纯字符串判断（`/NullWhite|NullBlack|NullNormal/i`），不属于渲染层。
- 移到 `core/util.js` 并 export；
- `viewer/mesh.js`、`viewer/mannequin.js` 改成从 `../core/util.js` import，删掉本地定义。

## 2. `applyMaskMap` 留在 mesh.js（不要移）

它是给 `THREE.Material.onBeforeCompile` 注入 GLSL 的**材质着色器**，`viewer/scene.js` 只管场景图（root/相机/取景），不该懂材质。
- 保持现状；在 `docs/refactor-contract.md` 的「场景归属」一节补一句：**scene.js 只管场景图与相机，材质/贴图/着色器归 mesh.js**，避免下次又有人往 scene 里塞。

## 3. 删掉 `core/api.js` 里没人调用的封装

先 `grep -rn "apiStatus\|apiData\|apiDeps\|apiClearCache\|apiLang\|apiMods\|apiPack\|getJSON"` 确认调用点，再删：
- 只保留真正被别处 import 的（目前是 `apiMesh` `apiMdf` `apiTex` `loadData`）；
- `getJSON` 若只被这些封装内部使用，就降级成非导出的内部函数；
- 删掉的封装不要留下注释残骸。

## 4. 「仅本文件使用」的 export 降级

对下列文件：用 `grep -rn "<名字>" src/DD2.MME.Editor/wwwroot/js` 逐个确认没有跨文件引用后，把 `export function/const` 改成普通 `function/const`（纯清理，不改实现）：
- `ui/list.js`：`CAT_ORDER`
- `editor/mask.js`：`bitNames` `paintRow` `gidsOfMesh` `flagNameOf` `syncRows` `syncInputs` `maskIdx` `maskIdxOf` `maskOf` `setMaskOf` `setMaskValue` `bitSet` `toggleBit` `setAllBits` `resetMask`
- `export/diff.js`：`SUF` `FNP` `CATDIR`
- `viewer/mesh.js`：`buildGeometry` `robustBox` `parseDDS` `applyTextures`
- `viewer/scene.js`：`resizeViewer` `clearScene` `setStats` `frameAll` `pickGid` `resetPan` `renderer`

**例外（必须保留 export）**：`core/state.js` 的全部、`core/hooks.js` 的 `hooks`、以及任何被 `main.js` 或 `core/hooks` 注入清单引用的函数（`updateGate` `askGameDir` `recheckProbe` `reloadApp` `installProbe` `clearStyle` `clearAll` `renderOther` `otherField` `partLabel` `updateMqVisibility` `fillSlotSelect` `addMeshGroups` `applyTexToMeshes`）。动手前先跑一遍 grep，**以实际引用为准**，拿不准就保留。

## 5. 更新 `docs/refactor-contract.md`

补三节（内容用现在代码的真实情况，不要抄旧计划）：
- **hooks 机制**：`core/hooks.js` 的槽位清单、由 `main.js` 在 `loadData()` 之前注入、底层模块只能调 hooks 不能 import 上层；
- **依赖方向**：`core ← viewer/editor/ui/export ← main.js`，并写明「`check-cycles.mjs` 必须输出 0 环」；
- **owner 边界**：`viewer/scene.js` 独占 `root`；材质/贴图/着色器在 `viewer/mesh.js`；数据抓取在 `core/api.js`。

## 硬约束

- 不许改 UI 行为 / DOM id / CSS 类 / i18n key；不许动 `viewer/scene.js` 的 root 所有权逻辑。
- 不许 git commit、不许 dotnet publish。
- 收尾必须跑并贴出结果：
  - `node scripts/check-modules.mjs`
  - `node scripts/check-cycles.mjs`
  - `C:\Users\xy952\.dotnet\dotnet.exe build --nologo`（在 `src/DD2.MME.Editor` 下）
