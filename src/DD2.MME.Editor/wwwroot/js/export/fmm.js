/* FMM 打包 + 底部固定操作条（导出 JSON / 导出 MOD 包 / 恢复默认 / 打开目录）。 */

import { S } from '../core/state.js';
import { el, T } from '../core/util.js';
import { postJSON } from '../core/api.js';
import { hooks } from '../core/hooks.js';
import { diffStyle, editedStyles, jsonPathOf, downloadText, updateEditedMarks } from './diff.js';

export async function packFmm() {
  const list = editedStyles();
  if (!list.length) { alert(T('pack.nothing')); return; }
  const name = prompt(T('pack.prompt'), 'MME_JSON_v1.0');
  if (!name) return;

  const files = [];
  for (const { s, d } of list) {
    const folder = `${s.c}.${String(s.n).padStart(3, '0')}.${s.g}`;
    const nl = String.fromCharCode(13, 10);
    const ini = ['[mod]', 'name=' + folder, 'version=1.0', 'author=', 'NameAsBundle=MME JSON',
                 'description=' + s.s + ' ' + s.g + ' - ' + Object.keys(d).length + ' field(s) changed', ''].join(nl);

    files.push({ folder, path: 'modinfo.ini', content: ini });
    files.push({ folder, path: jsonPathOf(s), content: JSON.stringify(d, null, 2) });
  }

  let r = await postJSON('/api/pack', { name, files });
  if (r.error === 'mods_dir_unset') {
    // 先选目录，再导出：目录用原生「选择文件夹」对话框，不让用户手打路径
    const dir = await pickModsDir();
    if (!dir) return;                       // 用户取消 → 什么也不做
    const set = await postJSON('/api/modsdir', { dir });
    if (!set.ok) { alert(T('err.dir_not_found')); return; }
    if (S.status) S.status.modsDir = dir;
    r = await postJSON('/api/pack', { name, files });
  }
  if (r.path) alert(T('pack.done', { n: list.length, path: r.path }));
  else alert(T('pack.failed', { err: r.error || '?' }));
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
  expJson.title = T('action.exportJsonTip');
  expJson.disabled = !d;
  expJson.onclick = () => {
    const j = diffStyle(S.cur);
    if (j) downloadText(S.cur.s + '.json', JSON.stringify(j, null, 2));
  };
  const resetOne = el('button', null, T('action.reset'));
  resetOne.disabled = !d;
  resetOne.onclick = () => { if (confirm(T('action.clearOneAsk', { name: S.cur.s }))) clearStyle(S.cur); };
  r1.append(expJson, resetOne);
  wrap.appendChild(r1);

  // 第二行：全局装备
  const r2 = el('div', 'arow');
  r2.appendChild(el('span', 'alabel', T('action.global')));
  const pack = el('button', 'primary', T('action.exportMod'));
  pack.title = T('action.packTip');
  pack.disabled = n === 0;
  pack.onclick = packFmm;
  const resetAll = el('button', 'danger', T('action.reset') + (n ? ' (' + n + ')' : ''));
  resetAll.disabled = n === 0;
  resetAll.onclick = () => { if (confirm(T('action.clearAllAsk', { n }))) clearAll(); };
  r2.append(pack, resetAll);
  const openBtn = el('button', 'ghost', T('json.openModsShort'));
  openBtn.onclick = async () => {
    if (!S.status?.modsDir) {
      const dir = await pickModsDir();
      if (!dir) return;
      const set = await postJSON('/api/modsdir', { dir });
      if (!set.ok) { alert(T('err.dir_not_found')); return; }
      if (S.status) S.status.modsDir = dir;
    }
    fetch('/api/open?what=mods');
  };
  r2.appendChild(openBtn);
  wrap.appendChild(r2);
  return wrap;
}

export function clearStyle(s) {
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
