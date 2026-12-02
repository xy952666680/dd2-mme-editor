/* 启动入口：只做装配与初始化，不含业务逻辑。
   顺序：状态 → 语言 → 左栏 → 状态栏 → 顶栏 → 数据 → 3D → 三栏 → 标题栏 */

import { S } from './core/state.js';
import { $ } from './core/util.js';
import { loadData } from './core/api.js';
import { fillCats, fillGenders } from './ui/list.js';
import { renderStatus, wireTop, initSplitters, initTitleBar } from './ui/shell.js';
import { initViewer } from './viewer/scene.js';
import { initMannequin } from './viewer/mannequin.js';

(async function boot() {
  const st = await fetch('/api/status').then(r => r.json()).catch(() => null);
  S.status = st || {};
  await I18N.load(st?.lang || 'zh-CN');
  const lang = $('#lang');
  if (lang) lang.value = I18N.lang;
  I18N.apply();
  fillCats();
  fillGenders();
  renderStatus();
  wireTop();
  await loadData();
  initViewer();
  initMannequin();
  initSplitters();
  initTitleBar();
})();
