/* 启动入口：只做装配与初始化，不含业务逻辑。
   顺序：状态 → 语言 → 左栏 → 状态栏 → 顶栏 → 数据 → 3D → 三栏 → 标题栏 */

import { initBatch } from './batch/replace.js';
import { S } from './core/state.js';
import { $ } from './core/util.js';
import { hooks } from './core/hooks.js';
import { loadData, loadMeshes } from './core/api.js';
import { fillCats, fillGenders, renderList, selectStyle, filterOf } from './ui/list.js';
import { renderStatus, wireTop, initSplitters, initTitleBar } from './ui/shell.js';
import { initViewer } from './viewer/scene.js';
import { initMannequin, mannequinActive, renderMannequin, refreshMannequinVisibility, syncSlotSelects } from './viewer/mannequin.js';
import { loadMesh } from './viewer/mesh.js';
import { renderEditor, hideWholePart } from './editor/fields.js';
import { currentMask } from './editor/mask.js';
import { refreshJson, updateEditedMarks } from './export/diff.js';
import { renderActionBar } from './export/fmm.js';

(async function boot() {
  const st = await fetch('/api/status').then(r => r.json()).catch(() => null);
  S.status = st || {};
  await I18N.load(st?.lang || 'zh-CN');
  const lang = $('#lang');
  if (lang) lang.value = I18N.lang;
  I18N.apply();
  Object.assign(hooks, { renderEditor, renderList, renderStatus, initMannequin, refreshJson, updateEditedMarks,
    renderMannequin, loadMesh, renderActionBar, fillCats, selectStyle, syncSlotSelects,
    mannequinActive, refreshMannequinVisibility, currentMask, hideWholePart, filterOf });
  fillCats();
  fillGenders();
  renderStatus();
  wireTop();
  await loadData();
  await loadMeshes();
  initViewer();
  initMannequin();
  initSplitters();
  initTitleBar();
  initBatch();
})();
