/* 差异计算 + JSON 面板 + 已改标记。 */

import { S } from '../core/state.js';
import { el, T } from '../core/util.js';
import { numOrStr } from '../viewer/mesh.js';

const SUF = ['MeshID', 'SkinID', 'SubMeshID', 'SubSkinID', 'PartsEnable', 'SubPartsEnable',
                    'UseChain', 'UseGpuCloth', 'UseShellFur', 'SubUseChain', 'SubUseGpuCloth', 'SubUseShellFur'];
const FNP = { am: 'Am', bd: 'Bd', bt: 'Bt', wb: 'Wb', lg: 'Lg', wl: 'Wl', one: '' };
const CATDIR = { Tops: 'tops', Pants: 'pants', Helm: 'helms', Mantle: 'mantles',
                        Facewear: 'facewear', Underwear: 'underwear', Backpack: 'backpacks' };

export function diffStyle(s) {
  const orig = S.origAll[s.__i] || s;
  const out = {};
  for (const k of Object.keys(s.p || {})) {
    const a = (orig.p || {})[k] || [];
    const b = s.p[k] || [];
    const pre = '_' + (FNP[k] != null ? FNP[k] : '');
    for (let i = 0; i < 12; i++) {
      const av = String(a[i] ?? '');
      const bv = String(b[i] ?? '');
      if (av === bv || bv === 'U' || bv === '') continue;
      if (i < 4) {
        const n = Number(bv) >>> 0;
        if (!n) { out[pre + SUF[i]] = 0; continue; }
        out[pre + SUF[i]] = S.id2name.get(n) || n;
      } else if (i < 6) {
        out[pre + SUF[i]] = numOrStr(bv);
      } else {
        out[pre + SUF[i]] = Number(bv) === 1;
      }
    }
  }
  const xo = orig.x || {}, xn = s.x || {};
  for (const k of Object.keys(xn)) {
    if (String(xo[k] ?? '') === String(xn[k] ?? '')) continue;
    const v = numOrStr(xn[k]);
    if (v != null) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

export function editedStyles() {
  const out = [];
  for (const s of S.styles) {
    const d = diffStyle(s);
    if (d) out.push({ s, d });
  }
  return out;
}

export function jsonPathOf(s) {
  const dir = CATDIR[s.c] || 'tops';
  const g = s.g === 'F' ? 'Female' : 'Male';
  return `reframework/data/MeshModEnabler/database/${dir}/${g}/${s.s}.json`;
}

export function renderCurrentJson(host) {
  if (!S.cur) return;
  const d = diffStyle(S.cur);
  const box = el('div', 'jsonbox');
  const n = d ? Object.keys(d).length : 0;
  const head = el('div', 'jsonhead');
  head.appendChild(el('span', null, T('json.summary', { n })));
  const pre = el('pre', 'jsonpre', d ? JSON.stringify(d, null, 2) : '{}');
  const cp = el('button', null, T('json.copy'));
  cp.title = T('json.copyTip');
  cp.disabled = !d;
  cp.onclick = async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent);
      cp.textContent = T('json.copied');
      setTimeout(() => cp.textContent = T('json.copy'), 1200);
    } catch { }
  };
  head.appendChild(cp);
  box.appendChild(head);
  box.appendChild(pre);

  host.appendChild(box);
}

// 只刷新差异 JSON 面板（其他页/掩码改动后同步）
export function refreshJson() {
  const w = document.querySelector('.jsonwrap');
  if (!w || !S.cur) return;
  w.innerHTML = '';
  renderCurrentJson(w);
}

/* 跨性别：把每条已改样式的差异，原样写到同名另一性别上（幂等，值相同就跳过） */
export function mirrorAllEdited() {
  if (!S.crossGender) return 0;
  let n = 0;
  for (const st of S.styles) {
    const orig = S.origAll[st.__i];
    if (!orig) continue;
    const other = S.styles.find(x => x.s === st.s && x.g !== st.g);
    if (!other) continue;
    for (const part of Object.keys(st.p || {})) {
      const dst = other.p?.[part];
      if (!dst) continue;
      const o = (orig.p || {})[part] || [];
      for (let i = 0; i < 12; i++) {
        const cv = String(st.p[part][i] ?? '');
        if (cv === String(o[i] ?? '')) continue;         // 这项没改
        if (String(dst[i] ?? '') === cv) continue;       // 那边已经一样
        dst[i] = st.p[part][i];
        n++;
      }
    }
    const xo = orig.x || {};
    other.x = other.x || {};
    for (const k of Object.keys(st.x || {})) {
      const cv = String(st.x[k] ?? '');
      if (cv === String(xo[k] ?? '')) continue;
      if (String(other.x[k] ?? '') === cv) continue;
      other.x[k] = st.x[k];
      n++;
    }
  }
  return n;
}

export function updateEditedMarks() {
  mirrorAllEdited();            // 跨性别开关开着时，先把改动同步到另一性别
  const edited = new Set();
  for (const st of S.styles) if (diffStyle(st)) edited.add(st.__i);
  for (const row of document.querySelectorAll('#list .srow')) {
    row.classList.toggle('edited', edited.has(Number(row.dataset.i)));
  }
  const foot = document.getElementById('editedCount');
  if (foot) {
    foot.textContent = edited.size ? T('list.edited', { n: edited.size }) : '';
    foot.style.color = edited.size ? 'var(--warn)' : '';
  }
  const pb = document.getElementById('packBtn');
  if (pb) pb.disabled = edited.size === 0;

  // 底栏四个按钮也要跟着当前改动即时启用/禁用：
  // 以前只在 renderEditor 时算一次，改完掩码/隐藏整件后按钮还是灰的，必须切一下装备才亮
  const curDiff = S.cur ? diffStyle(S.cur) : null;
  const bar = document.querySelector('.actionbar');
  if (bar) {
    const set = (act, off) => { const b = bar.querySelector(`button[data-act="${act}"]`); if (b) b.disabled = off; };
    set('exportJson', !curDiff);
    set('resetOne', !curDiff);
    const sg = bar.querySelector('button[data-act="syncGender"]');
    if (sg) sg.disabled = !curDiff || sg.dataset.has !== '1';   // 没有另一性别就一直灰
    set('packMods', edited.size === 0);
    set('resetAll', edited.size === 0);
    const ra = bar.querySelector('button[data-act="resetAll"]');
    if (ra) ra.textContent = T('action.reset') + (edited.size ? ' (' + edited.size + ')' : '');
  }
  refreshJson();
  return edited.size;
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* 把当前样式的改动整体搬到「同名的另一性别」（师团头盔这种男女各一份的，
   只改一边很容易出现「游戏里没变化 / 效果反着」）。返回搬运的字段数。
   直接按原始值对比后拷贝，不做 id↔名字 转换，省得踩 SUF/FNP 的坑。 */
export function mirrorToOtherGender() {
  const cur = S.cur;
  if (!cur) return 0;
  const other = S.styles.find(x => x.s === cur.s && x.g !== cur.g);
  if (!other) return 0;
  const orig = S.origAll[cur.__i];
  if (!orig) return 0;
  let n = 0;
  for (const part of Object.keys(cur.p || {})) {
    const dst = other.p?.[part];
    if (!dst) continue;
    const o = (orig.p || {})[part] || [];
    for (let i = 0; i < 12; i++) {
      const cv = String(cur.p[part][i] ?? '');
      if (cv === String(o[i] ?? '')) continue;
      dst[i] = cur.p[part][i];
      n++;
    }
  }
  other.x = other.x || {};
  for (const k of Object.keys(cur.x || {})) {
    const cv = String(cur.x[k] ?? '');
    if (cv === String((orig.x || {})[k] ?? '')) continue;
    other.x[k] = cur.x[k];
    n++;
  }
  if (n) updateEditedMarks();      // 另一性别也进「已改」，否则打包时被漏掉
  return n;
}
