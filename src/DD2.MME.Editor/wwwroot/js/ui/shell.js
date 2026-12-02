'use strict';
// 界面外壳：状态条渲染、顶部工具栏接线、三栏拖拽、自绘标题栏、启动闸门（选目录/装探针/重检）

import { $, T } from '../core/util.js';
import { S } from '../core/state.js';
import { dialogConfirm, dialogAlert, dialogChoice } from './dialog.js';
import { loadData } from '../core/api.js';
import { fillCats, fillGenders, renderList } from '../ui/list.js';
import { renderEditor } from '../editor/fields.js';
import { initMannequin } from '../viewer/mannequin.js';
import { packFmm } from '../export/fmm.js';

// 选目录对话框进行中（连点只弹一次）；askGameDir 与 initTitleBar 共用
let picking = false;

export function renderStatus() {
  const st = S.status || {};
  const chip = $('#chip');
  const gd = $('#gameDir');
  if (gd) gd.textContent = st.gameDir || '';
  if (chip) {
    if (!st.gameDir) { chip.className = 'chip warn'; chip.textContent = T('status.noGame'); }
    else if (st.error) { chip.className = 'chip err'; chip.textContent = st.error; }
    else { chip.className = 'chip ok'; chip.textContent = st.state || T('status.loading'); }
  }
  // 游戏目录里已经装了 MME JSON → 探针读到的是改后的值，必须提示
  const mw = $('#mmeWarn');
  if (mw) {
    const n = (st.mmeMods || []).length;
    mw.hidden = n === 0;
    mw.textContent = n ? T('status.mmeBadge', { n }) : '';
    mw.onclick = () => { if (n) fetch('/api/open?what=mmemods'); };
  }

  const mt = $('#loadMods'), mtl = $('#modToggle');
  if (mt) { mt.checked = !!st.mods; mtl.classList.toggle('on', !!st.mods); }
  updateGate(st);
}

export function wireTop() {
  $('#lang').onchange = async e => {
    await I18N.load(e.target.value);
    I18N.apply();
    fillCats(); fillGenders(); renderStatus(); renderList(); initMannequin();
    if (S.cur) renderEditor();
    fetch('/api/lang', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: e.target.value }) });
  };
  const pb = $('#packBtn');
  if (pb) pb.onclick = packFmm;
  const mt = $('#loadMods');
  if (mt) mt.onchange = async () => {
    const on = mt.checked;
    $('#modToggle').classList.toggle('on', on);
    const ch = $('#chip');
    if (ch) { ch.className = 'chip'; ch.textContent = T('status.reloading'); }
    await fetch('/api/mods', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on }),
    });
    setTimeout(() => location.reload(), 1500);
  };
  const gp = $('#gatePick');
  if (gp) gp.onclick = () => {
    if (S.gateMode === 'needProbe') installProbe();
    else if (S.gateMode === 'probe' || S.gateMode === 'noRef') recheckProbe();
    else askGameDir();
  };
  const gq = $('#gateQuit');
  if (gq) gq.onclick = () => {
    if (window.chrome?.webview) window.chrome.webview.postMessage('close');
    else window.close();
  };
  $('#q').oninput = e => { S.q = e.target.value.trim().toLowerCase(); renderList(); };
}

/* ---------- 三栏拖拽 ---------- */
export function initSplitters() {
  const main = document.querySelector('main');
  const saved = JSON.parse(localStorage.getItem('mmColW') || 'null');
  if (saved) main.style.gridTemplateColumns = `${saved[0]}px ${saved[1]}px 1fr`;

  const widths = () => getComputedStyle(main).gridTemplateColumns.split(' ').map(parseFloat);
  document.querySelectorAll('.sp').forEach(h => {
    h.addEventListener('pointerdown', e => {
      e.preventDefault();
      const i = Number(h.dataset.i);
      const w = widths();
      const x0 = e.clientX;
      const [a0, b0] = [w[0], w[1]];
      main.classList.add('resizing');
      const move = ev => {
        const dx = ev.clientX - x0;
        if (i === 0) main.style.gridTemplateColumns = `${Math.max(240, a0 + dx)}px ${b0}px 1fr`;
        else main.style.gridTemplateColumns = `${a0}px ${Math.max(340, b0 + dx)}px 1fr`;
      };
      const up = () => {
        main.classList.remove('resizing');
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        const w2 = widths();
        localStorage.setItem('mmColW', JSON.stringify([Math.round(w2[0]), Math.round(w2[1])]));
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    });
  });

  // 清空缓存
  const cc = document.getElementById('clearCache');
  // 跨性别修改：改一个性别时另一性别同步（默认开，记在 localStorage）
  const cg = $('#crossGender');
  if (cg) {
    const saved = localStorage.getItem('mmCrossGender');
    cg.checked = saved === null ? true : saved === '1';
    S.crossGender = cg.checked;
    cg.onchange = () => {
      S.crossGender = cg.checked;
      localStorage.setItem('mmCrossGender', cg.checked ? '1' : '0');
      hooks.updateEditedMarks();     // 一开就把当前改动同步过去
      hooks.renderList();
    };
  }

  // 重建数据库：先确认没装 MME JSON（装了就让用户停用），再清缓存 + 删旧数据 + 重装探针
  if (cc) cc.onclick = async () => {
    if (!(await dialogConfirm(T('cache.rebuildAsk'), { danger: true }))) return;

    const post = body => fetch('/api/rebuild-db', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    }).then(x => x.json()).catch(() => null);

    let r = await post({});
    // 游戏里还挂着 MME JSON：只检测、只提示，由用户自己去停用（改名/移走），程序不代办
    while (r && r.reason === 'mme_present') {
      const act = await dialogChoice(T('cache.mmeStop', { n: r.count }), {
        buttons: [
          { label: T('cache.openDir'), value: 'open' },
          { label: T('cache.retry'), value: 'retry', primary: true },
          { label: T('common.cancel'), value: 'cancel' },
        ],
        enterValue: 'retry',
      });
      if (act === 'open') { fetch('/api/open?what=mmemods'); continue; }
      if (act !== 'retry') return;
      r = await post({});
    }
    if (!r || !r.ok) { await dialogAlert(T('cache.rebuildFail')); return; }

    S.texCache.clear(); S.mdfCache.clear(); S.matCand.clear(); S.geoCache.clear(); S.deps.clear(); S.meshComp.clear();
    localStorage.removeItem('mmMeshFilter');
    await dialogAlert(T('cache.rebuildDone'));
    location.reload();
  };
}

/* ---------- 自绘标题栏 ---------- */
export function initTitleBar() {
  const inWv = !!window.chrome?.webview;
  document.body.classList.toggle('frameless', inWv);

  document.querySelectorAll('.drag').forEach(z => {
    z.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      if (e.target.closest('button,select,input,label')) return;
      window.chrome?.webview?.postMessage('drag');
    });
    z.addEventListener('dblclick', e => {
      if (e.target.closest('button,select,input,label')) return;
      window.chrome?.webview?.postMessage('max');
    });
  });

  document.querySelectorAll('#wctl button').forEach(b => {
    b.onclick = () => window.chrome?.webview?.postMessage(b.dataset.w);
  });

  // 主进程回话（选目录结果）
  window.chrome?.webview?.addEventListener('message', ev => {
    const d = ev.data;
    if (d?.type === 'gameErr') {
      picking = false;
      // 选错目录：走闸门的「目录错误」态，按钮和「无游戏目录」一致（选择 DD2.exe / 退出）
      S.status = { ...(S.status || {}), gameDir: d.dir || '', error: 'bad_dir' };
      renderStatus();
    } else if (d?.type === 'gameOk') {
      picking = false;
      S.status = { ...(S.status || {}), gameDir: d.dir };
      setTimeout(reloadApp, 800);      // 原地刷新，不再整页重载（重载会闪一下又像没选上）
    }
  });
}

/* ---------- 游戏目录闸门 ---------- */
export function updateGate(st) {
  const gate = $('#gate');
  if (!gate) return;
  st = st || {};
  S.gateMode = 'ok';
  if (!st.gameDir) S.gateMode = 'pick';
  else if (!st.probeRef) S.gateMode = 'noRef';
  // 顺序很重要：有数据表就直接放行。探针脚本拿到数据后会被自动删掉，
  // 若先判 probeLua，就会永远停在「需要安装数据探针」。
  else if (st.probeJson) S.gateMode = 'ok';
  else if (!st.probeLua) S.gateMode = 'needProbe';     // 有 REFramework 但没装探针 → 先问
  else S.gateMode = 'probe';                           // 装了探针，还没数据表
  if (st.error && !st.probeJson) S.gateMode = 'bad';
  gate.classList.toggle('show', S.gateMode !== 'ok');

  const title = gate.querySelector('h2');
  const msg = $('#gateMsg');
  const btn = $('#gatePick');
  const gh = $('#gateGitHub');
  if (gh) gh.hidden = S.gateMode !== 'noRef';      // 只有缺 REFramework 时给下载地址
  if (S.gateMode === 'pick') {
    title.textContent = T('gate.title'); msg.textContent = T('gate.tip'); btn.textContent = T('gate.pick');
  } else if (S.gateMode === 'needProbe') {
    title.textContent = T('gate.installTitle'); msg.textContent = T('gate.installTip'); btn.textContent = T('gate.install');
  } else if (S.gateMode === 'probe') {
    title.textContent = T('gate.probeTitle'); msg.textContent = T('gate.probeTip'); btn.textContent = T('gate.recheck');
  } else if (S.gateMode === 'noRef') {
    title.textContent = T('gate.noRefTitle'); msg.textContent = T('gate.noRefTip'); btn.textContent = T('gate.recheck');
  } else if (S.gateMode === 'bad') {
    title.textContent = T('gate.errTitle'); msg.textContent = T('gate.badDir', { dir: st.gameDir }); btn.textContent = T('gate.pick');
  }
}

export function askGameDir() {
  if (picking) return;                 // 连点/双击只弹一次对话框
  picking = true;
  setTimeout(() => { picking = false; }, 2000);
  if (window.chrome?.webview) { window.chrome.webview.postMessage('pick-game-dir'); return; }
  // 浏览器里退化成手填目录
  const d = prompt('DD2 folder', S.status?.gameDir || '');
  if (d) fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dir: d }) })
    .then(() => setTimeout(() => location.reload(), 1200));
}

/* 没表时：让主进程重新扫一遍（探针跑完游戏后点这个） */
export async function recheckProbe() {
  const dir = S.status?.gameDir;
  if (!dir) return askGameDir();
  $('#gateMsg').textContent = T('gate.checking');
  try {
    await fetch('/api/game', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dir }),
    });
  } catch { }
  setTimeout(() => location.reload(), 1500);
}

/* 选完目录后原地刷新状态和数据，不整页重载 */
export async function reloadApp() {
  try {
    const st = await fetch('/api/status?ts=' + Date.now()).then(r => r.json());
    S.status = st || {};
    renderStatus();
    await loadData();
    renderList();
    if (S.cur) renderEditor();
  } catch (e) { location.reload(); }
}

/* 用户点了「安装探针」 */
export function installProbe() {
  if (window.chrome?.webview) {
    $('#gateMsg').textContent = T('gate.installing');
    window.chrome.webview.postMessage('install-probe');
  } else {
    dialogAlert(T('gate.onlyInApp'));
  }
}
