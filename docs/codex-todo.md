# Codex 任务：拆掉前端模块之间的循环依赖

仓库：`C:\Users\xy952\dd2-mme-editor`（前端在 `src/DD2.MME.Editor/wwwroot/js/`，ES modules，14 个文件）

## 背景

刚把 2125 行的 `app.js` 拆成模块（见 `docs/refactor-contract.md`），功能已验证通过、已打包。
但拆完还留着 9 组**双向 import**，等于模块边界没真正立起来。当前状态（实测）：

```
core/api.js        <-> ui/shell.js
editor/fields.js   <-> viewer/mesh.js
editor/fields.js   <-> export/fmm.js
editor/fields.js   <-> editor/mask.js
editor/mask.js     <-> viewer/mesh.js
export/diff.js     <-> ui/list.js
ui/list.js         <-> viewer/mannequin.js
ui/list.js         <-> viewer/mesh.js
viewer/mannequin.js <-> viewer/mesh.js
```

另有一处常量重复：`CAT_PFX` 在 `ui/list.js` 与 `viewer/mesh.js` 各定义一份。

## 目标

依赖方向变成单向：`core ← viewer/editor/ui/export ← main.js`，**循环数量为 0**，且**行为完全不变**。

## 做法（按这个来，别自由发挥）

1. 新建 `core/hooks.js`，只放一个可被任意模块读取、由 `main.js` 赋值的槽位对象：

```js
/* 由 main.js 在启动时注入，供底层模块回调上层重绘，避免 import 环 */
export const hooks = {
  renderEditor: () => {},
  renderList: () => {},
  renderStatus: () => {},
  initMannequin: () => {},
  refreshJson: () => {},
  updateEditedMarks: () => {},
  renderMannequin: () => {},
  loadMesh: () => {},
  renderActionBar: () => {},
};
```

2. 把**向上**的调用改成 `hooks.xxx()`（import 删掉，改用具名 hook）。逐个替换，不要顺手重构别的：

| 文件 | 删掉这些 import | 改成 |
|---|---|---|
| `core/api.js` | `fillCats, renderList`（ui/list）、`renderStatus`（ui/shell）、`initMannequin`（viewer/mannequin） | `hooks.renderList()` / `hooks.renderStatus()` / `hooks.initMannequin()`（`fillCats` 保留在 `ui/list.js` 里的 `renderList()` 内部调用，若原 `loadData` 里单独调过 `fillCats()`，改用 `hooks.renderList()` 后再调一次 `hooks.???`——保持等价：可给 hooks 加 `fillCats` 槽位） |
| `editor/mask.js` | `renderEditor`（fields）、`renderList`（ui/list）、`loadMesh` 等 viewer 的部分保持 | `hooks.renderEditor()` / `hooks.renderList()` |
| `editor/fields.js` | `renderActionBar`（export/fmm）、`loadMesh`（viewer/mesh）、`renderMannequin`（viewer/mannequin） | `hooks.renderActionBar()` / `hooks.loadMesh()` / `hooks.renderMannequin()` |
| `ui/list.js` | `loadMesh`（viewer/mesh）、`renderList` 自身不用改、`syncSlotSelects`（mannequin） | `hooks.loadMesh()`，`syncSlotSelects` 若确实需要可加 hook 槽位 |
| `export/diff.js` | `renderList`（ui/list，若未使用直接删） | — |
| `viewer/mesh.js` | `renderEditor`（fields）、`renderRows/currentMask`（editor/mask）、`filterOf` 保持可留（ui/list 是上层，改成 hook 也行） | `hooks.renderEditor()` |
| `viewer/mannequin.js` | `selectStyle, renderList`（ui/list） | `hooks.renderList()`；`selectStyle` 加 hook 槽位或用 `hooks.selectStyle` |

3. `viewer/mesh.js` ⇄ `viewer/mannequin.js` 这一环**保留**双方共享的低层函数（`fetchMeshData/getMdf/loadTex/applyMaskMap` 这类纯函数），但把「谁渲染谁」的判断提到 `main.js`/`hooks`：`mesh.loadMesh()` 里那句 `if (mannequinActive()) { renderMannequin(); return; }` 改成调 hook（`hooks.renderMannequin()`），这样 mesh.js 不再 import mannequin.js；反向 `mannequin.js` 里对 `loadMesh` 的调用同样走 hook。

4. `main.js` 在 `initViewer()` 之后一次性把真实函数塞进 `hooks`：

```js
Object.assign(hooks, { renderEditor, renderList, renderStatus, initMannequin,
  refreshJson, updateEditedMarks, renderMannequin, loadMesh, renderActionBar, fillCats, selectStyle, syncSlotSelects });
```

5. `CAT_PFX` 合并：在 `core/state.js` 里 `export const CAT_PFX = { Tops:'tops', Pants:'pants', Helm:'helm', Mantle:'mantle', Facewear:'facewear', Underwear:'underwear' };`，`ui/list.js` 与 `viewer/mesh.js` 改成 import，删掉本地定义。

6. 顺手清死代码（低风险）：
   - `editor/mask.js` 的 `renderRows()`（依赖 `#plist`，index.html 里没有这个节点）与 `viewer/mesh.js` 里两处 `if ($('#plist')) renderRows(...)` 分支，删掉，只保留 `renderEditor()` 路径。
   - 未使用的 import（如 `ui/shell.js` 的 `el`、`export/diff.js` 的 `renderList`）。

## 硬约束

- **不许改任何 UI 行为 / DOM id / CSS 类 / i18n key / 视觉**；只动 import、hooks 与死代码。
- **不许碰 `viewer/scene.js` 的 `root` 所有权**：除它之外任何文件都不许出现 `root.add` / `root.remove`。
- 不许 git commit、不许 `dotnet publish`（`dotnet build` 可以）。
- 改完必须两个命令都过：
  - `node scripts/check-modules.mjs` → 输出「全部通过」，并且我会另外查循环数=0
  - `cd src/DD2.MME.Editor && dotnet build --nologo` → 0 error

## 交付

最后用一段话报告：删了哪些 import、加了哪些 hook 槽位、循环数是否归零、两个命令的真实输出末尾几行。
