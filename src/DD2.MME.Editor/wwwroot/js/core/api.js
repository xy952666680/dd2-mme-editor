'use strict';
// 数据通道：/api/* 的 JSON/二进制请求薄封装，并负责启动时拉样式表填充 S（loadData）。

import { S } from '../core/state.js';
import { $, T } from '../core/util.js';
import { fillCats, renderList } from '../ui/list.js';
import { renderStatus } from '../ui/shell.js';
import { initMannequin } from '../viewer/mannequin.js';

/* ---------------- 传输层 ---------------- */

export const getJSON = path =>
  fetch(path).then(r => r.json()).catch(e => ({ error: 'generic', detail: e.message }));

async function postJson(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) { return { error: String(e) }; }
}

export { postJson as postJSON };

/* ---------------- 端点（路径照抄 app.js 里的真实用法） ---------------- */

export const apiStatus = () => getJSON('/api/status');
export const apiData = () => getJSON('/api/data');
export const apiMesh = name => getJSON('/api/mesh?name=' + encodeURIComponent(name));
export const apiDeps = mesh => getJSON('/api/deps?mesh=' + encodeURIComponent(mesh));
export const apiMdf = name => getJSON('/api/mdf?name=' + encodeURIComponent(name));

/* 贴图是原始 DDS 字节流，不能走 JSON：成功给 ArrayBuffer，失败给 null */
export async function apiTex(path) {
  const name = path.split('/').pop().replace(/\.tex\..*$/, '').replace(/\.tex$/i, '').toLowerCase();
  const r = await fetch('/api/tex?name=' + encodeURIComponent(name) + '&mips=3&path=' + encodeURIComponent(path));
  if (!r.ok) return null;
  return r.arrayBuffer();
}

export const apiClearCache = () =>
  fetch('/api/clear-cache', { method: 'POST' }).then(x => x.json()).catch(() => null);

export const apiLang = lang => postJson('/api/lang', { lang });
export const apiMods = on => postJson('/api/mods', { on });
export const apiPack = (name, files) => postJson('/api/pack', { name, files });

/* ---------------- 样式表 ---------------- */

export async function loadData(tries = 0) {
  const r = await fetch('/api/data').then(x => x.json()).catch(e => ({ error: 'generic', detail: e.message }));
  // 启动时窗口可能比索引快：数据还没就绪就轮询，别停在那儿
  if (r.error === 'data_not_ready' && tries < 60) {
    await new Promise(res => setTimeout(res, 500));
    return loadData(tries + 1);
  }
  if (r.error) {
    const che = $('#chip');
    if (che) { che.className = 'chip err'; che.textContent = T('err.' + r.error) || r.error; }
    $('#vmsg').textContent = T('err.' + r.error);
    return;
  }
  S.styles = r.styles || [];
  S.flags = r.flags || {};
  S.present = r.present || {};
  for (const [name, hash, isMesh, isMdf] of (r.res || [])) {
    S.id2name.set(hash, name);
    if (!S.name2id.has(name)) S.name2id.set(name, hash);
  }
  S.origAll = JSON.parse(JSON.stringify(S.styles));
  S.styles.forEach((x, i) => { x.__i = i; });
  fillCats();
  renderList();
  renderStatus();
  initMannequin();
  const sc = $('#stylesCount');
  if (sc) sc.textContent = T('status.styles', { n: S.styles.length });
}
