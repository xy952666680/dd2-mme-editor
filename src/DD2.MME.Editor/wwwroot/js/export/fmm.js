/* FMM 打包 + 底部固定操作条（导出 JSON / 导出 MOD 包 / 恢复默认 / 打开目录）。 */

import { S } from '../core/state.js';
import { el, T } from '../core/util.js';
import { postJSON } from '../core/api.js';
import { dialogConfirm, dialogAlert } from '../ui/dialog.js';
import { mirrorToOtherGender } from './diff.js';
import { hooks } from '../core/hooks.js';
import { diffStyle, editedStyles, jsonPathOf, downloadText, updateEditedMarks } from './diff.js';

export async function packFmm() {
  const list = editedStyles();
  if (!list.length) { await dialogAlert(T('pack.nothing')); return; }

  // 先选保存位置（另存为），默认文件名 MME_JSON_v1.0.zip
  const target = await saveFileNative('MME_JSON_v1.0.zip', 'zip');
  if (window.chrome?.webview && !target) return;   // 用户取消
  const name = target ? target.split(/[\\/]/).pop().replace(/\.zip$/i, '') : 'MME_JSON_v1.0';

  const files = [];
  for (const { s, d } of list) {
    const folder = `${s.c}.${String(s.n).padStart(3, '0')}.${s.g}`;
    const nl = String.fromCharCode(13, 10);
    const ini = ['[mod]', 'name=' + folder, 'version=1.0', 'author=', 'NameAsBundle=MME JSON',
                 'description=' + s.s + ' ' + s.g + ' - ' + Object.keys(d).length + ' field(s) changed', ''].join(nl);

    files.push({ folder, path: 'modinfo.ini', content: ini });
    files.push({ folder, path: jsonPathOf(s), content: JSON.stringify(d, null, 2) });
  }

  let r = await postJSON('/api/pack', target ? { path: target, files } : { name, files });
  if (r.error === 'mods_dir_unset') {
    // 浏览器调试 / 没拿到路径时：先选目录再打包
    const dir = await pickModsDir();
    if (!dir) return;
    const set = await postJSON('/api/modsdir', { dir });
    if (!set.ok) { await dialogAlert(T('err.dir_not_found')); return; }
    if (S.status) S.status.modsDir = dir;
    r = await postJSON('/api/pack', { name, files });
  }
  if (r.path) await dialogAlert(T('pack.done', { n: list.length, path: r.path }));
  else await dialogAlert(T('pack.failed', { err: r.error || '?' }));
}

/* 原生「另存为」对话框：返回用户选的完整路径，取消返回 null。
   浏览器里调试（无 chrome.webview）时返回 null，调用方退回浏览器下载。 */
export function saveFileNative(defaultName, kind) {
  const wv = window.chrome?.webview;
  if (!wv) return Promise.resolve(null);
  return new Promise(resolve => {
    window.__saveFileCb = path => {
      window.__saveFileCb = null;
      resolve(path || null);
    };
    wv.postMessage(JSON.stringify({ type: 'save-file', name: defaultName, kind }));
  });
}

/* 选 FMM Mods 目录：走 WebView2 消息通道，由 C# 弹原生「选择文件夹」对话框
   （和选 DD2.exe 那套一模一样，用户在窗口里点，不用手打路径）。
   浏览器里调试（没有 chrome.webview）时才退回 prompt。 */
export function pickModsDir() {
  const wv = window.chrome?.webview;
  if (!wv) return Promise.resolve(prompt(T('pack.pickDir'), S.status?.modsDir || '') || null);
  return new Promise(resolve => {
    window.__pickFolderCb = dir => {
      window.__pickFolderCb = null;
      resolve(dir || null);
    };
    wv.postMessage('pick-folder');
  });
}

export function renderActionBar() {
  const wrap = el('div', 'actionbar');
  const d = S.cur ? diffStyle(S.cur) : null;
  const n = editedStyles().length;

  // 第一行：当前装备
  const r1 = el('div', 'arow');
  r1.appendChild(el('span', 'alabel', T('action.local')));
  const expJson = el('button', null, T('action.exportJson'));
  expJson.dataset.act = 'exportJson';
  expJson.title = T('action.exportJsonTip');
  expJson.disabled = !d;
  expJson.onclick = async () => {
    const j = diffStyle(S.cur);
    if (!j) return;
    const text = JSON.stringify(j, null, 2);
    const defaultName = (S.cur.s || 'style') + '.json';
    const target = await saveFileNative(defaultName, 'json');
    if (window.chrome?.webview) {
      if (!target) return;                       // 取消
      const r = await postJSON('/api/save-file', { path: target, content: text });
      if (!r.ok) await dialogAlert(T('pack.failed', { err: r.error || '?' }));
      return;
    }
    downloadText(defaultName, text);             // 浏览器里调试：直接下载
  };
  // 男女各一份的装备（师团头盔等）：只改一边，游戏里可能看不出变化甚至像反了
  const otherG = S.cur ? S.styles.find(x => x.s === S.cur.s && x.g !== S.cur.g) : null;
  const syncG = el('button', null, otherG ? T('action.syncGender', { g: otherG.g === 'F' ? T('gender.F') : T('gender.M') }) : T('action.syncGenderNone'));
  syncG.dataset.act = 'syncGender';
  syncG.dataset.has = otherG ? '1' : '0';
  syncG.disabled = !otherG || !d;
  syncG.title = T('action.syncGenderTip');
  syncG.onclick = async () => {
    if (!(await dialogConfirm(T('action.syncGenderAsk', { s: S.cur.s, g: otherG.g === 'F' ? T('gender.F') : T('gender.M') })))) return;
    const n = mirrorToOtherGender();
    await dialogAlert(n ? T('action.syncGenderDone', { n }) : T('action.syncGenderNone'));
  };

  const resetOne = el('button', null, T('action.reset'));
  resetOne.dataset.act = 'resetOne';
  resetOne.disabled = !d;
  resetOne.onclick = async () => { if (await dialogConfirm(T('action.clearOneAsk', { name: S.cur.s }), { danger: true, okText: T('common.ok') })) clearStyle(S.cur); };
  r1.append(expJson, syncG, resetOne);
  wrap.appendChild(r1);

  // 第二行：全局装备
  const r2 = el('div', 'arow');
  r2.appendChild(el('span', 'alabel', T('action.global')));
  const pack = el('button', 'primary', T('action.exportMod'));
  pack.dataset.act = 'packMods';
  pack.title = T('action.packTip');
  pack.disabled = n === 0;
  pack.onclick = packFmm;
  const resetAll = el('button', 'danger', T('action.reset') + (n ? ' (' + n + ')' : ''));
  resetAll.dataset.act = 'resetAll';
  resetAll.disabled = n === 0;
  resetAll.onclick = async () => { if (await dialogConfirm(T('action.clearAllAsk', { n }), { danger: true })) clearAll(); };
  r2.append(pack, resetAll);
  // 打开目录：固定到游戏里 MME JSON 的存放目录（reframework/data/MeshModEnabler/database）
  const openBtn = el('button', 'ghost', T('json.openMmeDir'));
  openBtn.title = T('json.openMmeDirTip');
  openBtn.onclick = async () => {
    const r = await fetch('/api/open?what=mmemods').then(x => x.json()).catch(() => null);
    if (r && r.ok) return;
    if (r?.error === 'dir_not_found') {
      await dialogAlert(T('json.openMmeDirMissing'));
    } else {
      await dialogAlert(T('err.dir_not_found'));
    }
  };
  r2.appendChild(openBtn);
  wrap.appendChild(r2);
  return wrap;
}

export function clearStyle(s) {
  // 跨性别开关开着时，另一性别那份也一起还原
  if (S.crossGender) {
    const other = S.styles.find(x => x.s === s.s && x.g !== s.g);
    const oo = other ? S.origAll[other.__i] : null;
    if (other && oo) {
      other.p = JSON.parse(JSON.stringify(oo.p || {}));
      other.x = JSON.parse(JSON.stringify(oo.x || {}));
    }
  }
  const o = S.origAll[s.__i];
  if (!o) return;
  s.p = JSON.parse(JSON.stringify(o.p || {}));
  s.x = JSON.parse(JSON.stringify(o.x || {}));
  hooks.renderList();
  hooks.renderEditor();
  hooks.loadMesh();
}

export function clearAll() {
  for (const s of S.styles) {
    const o = S.origAll[s.__i];
    if (!o) continue;
    s.p = JSON.parse(JSON.stringify(o.p || {}));
    s.x = JSON.parse(JSON.stringify(o.x || {}));
  }
  hooks.renderList();
  if (S.cur) { hooks.renderEditor(); hooks.loadMesh(); }
  updateEditedMarks();
}
