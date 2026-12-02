/* 批量组件替换（顶栏「批量组件替换」进入）
   左栏：三重筛选 → 选原组件 → 列出引用它的装备（点行=勾选+预览）
   中栏：三重筛选 → 选目标组件 → 手风琴列出「替换后」的装备（展开=材质 + 组别）
   右栏：3D 预览，三档焦点：原组件 / 目标组件 / 某件装备（最后点的优先）

   硬边界：只读写 S.styles 里的 p[part][0..5]；
   不 import ui/list.js / editor/*；刷新走 hooks；分组行/颜色/高亮一律用 ui/groups.js。 */

import { S } from '../core/state.js';
import { el, T } from '../core/util.js';
import { hooks } from '../core/hooks.js';
import { previewMesh, clearPreview, groupIdsOf } from '../viewer/preview.js';
import { highlightGid } from '../viewer/scene.js';
import { groupRow, setRowHighlight } from '../ui/groups.js';
import { updateEditedMarks } from '../export/diff.js';
import { dialogAlert, dialogConfirm } from '../ui/dialog.js';

const SLOTS = [
  { i: 0, kind: 'mesh' }, { i: 1, kind: 'mat' },
  { i: 2, kind: 'submesh' }, { i: 3, kind: 'submat' },
];

/* ---------------- 数据索引 ---------------- */
let IDX = null;
function buildIndex() {
  if (IDX) return IDX;
  IDX = new Map();
  for (const st of S.styles) {
    for (const part of Object.keys(st.p || {})) {
      const arr = st.p[part];
      if (!arr) continue;
      for (const sl of SLOTS) {
        const id = Number(arr[sl.i]) >>> 0;
        if (!id) continue;
        const key = sl.kind + '|' + id;
        let e = IDX.get(key);
        if (!e) {
          e = { id, kind: sl.kind, name: S.id2name.get(id) || null, refs: [] };
          IDX.set(key, e);
        }
        e.refs.push({ st, part, slot: sl.i });
      }
    }
  }
  return IDX;
}
export function dropIndex() { IDX = null; }

/* 按 分类 / 部位 / 性别 过滤组件 */
function compsFor(cat, part, gen) {
  const out = [];
  for (const e of buildIndex().values()) {
    const hit = e.refs.filter(r =>
      (!cat || r.st.c === cat) &&
      (!part || r.part === part) &&
      (!gen || r.st.g === gen));
    if (hit.length) out.push({ ...e, hit });
  }
  out.sort((a, b) => b.hit.length - a.hit.length || String(a.name).localeCompare(String(b.name)));
  return out;
}

/* ---------------- 状态 ---------------- */
const B = {
  open: false,
  src: null,
  dst: null,
  items: [],
  openIdx: -1,
  groupFocus: null,
};
const $b = id => document.getElementById(id);

/* ---------------- 开关 ---------------- */
export function isBatchOpen() { return B.open; }
export const batchActive = () => B.open;

function setOpen(on) {
  B.open = on;
  document.body.classList.toggle('batch', on);
  const s = $b('batchSrc'), d = $b('batchDst');
  if (s) s.hidden = !on;
  if (d) d.hidden = !on;
  if (on) {
    if (s && !s.childElementCount) { buildPane(s, 'src'); buildPane(d, 'dst'); }
    refreshCompSelect('src');
    refreshCompSelect('dst');
    previewComp('src');
  } else {
    clearPreview();
    $b('vbatch')?.remove();
    hooks.renderList();
    hooks.renderEditor();
  }
}
export function toggleBatch() { setOpen(!B.open); }

/* ---------------- 面板骨架 ---------------- */
function buildPane(host, side) {
  host.innerHTML = '';
  host.dataset.side = side;

  const head = el('div', 'bhead');
  head.appendChild(el('b', null, side === 'src' ? T('batch.srcHead') : T('batch.dstHead')));
  head.appendChild(el('span', 'n', ''));
  host.appendChild(head);

  // 三重筛选
  const f = el('div', 'bfilters');
  const cat = el('select'), part = el('select'), gen = el('select');
  cat.appendChild(new Option(T('batch.all'), ''));
  const cats = [...new Set(S.styles.map(x => x.c))].sort();
  for (const c of cats) {
    const label = T('cat.' + c);
    cat.appendChild(new Option(label && label !== 'cat.' + c ? label : c, c));
  }
  // 部位选项跟着分类走（上衣不该出现 wl/lg 这种裤子的部位）
  fillParts(part, '');
  gen.appendChild(new Option(T('gender.all'), ''));
  gen.appendChild(new Option(T('gender.F'), 'F'));
  gen.appendChild(new Option(T('gender.M'), 'M'));
  f.append(cat, part, gen);
  host.appendChild(f);

  // 组件选择
  const pick = el('div', 'bpick');
  const sel = el('select');
  pick.appendChild(sel);
  const idTag = el('em', null, '');
  pick.appendChild(idTag);
  host.appendChild(pick);

  const chips = el('div', 'bchips');
  host.appendChild(chips);

  // 列表头
  const lh = el('div', 'bhead sub');
  lh.appendChild(el('b', null, side === 'src' ? T('batch.listHead') : T('batch.afterHead')));
  lh.appendChild(el('span', 'n', ''));
  if (side === 'src') {
    const all = el('button', 'mini', T('batch.allSel'));
    const none = el('button', 'mini', T('batch.noneSel'));
    all.onclick = () => { B.items.forEach(x => { x.on = true; }); renderItems(); };
    none.onclick = () => { B.items.forEach(x => { x.on = false; }); B.openIdx = -1; renderItems(); };
    lh.append(all, none);
  }
  host.appendChild(lh);

  const list = el('div', 'blist');
  host.appendChild(list);

  host.__ctx = { side, cat, part, gen, sel, idTag, chips, list, head, lh };

  // 底部操作条只放一份（中栏）
  if (side === 'dst') {
    const bar = el('div', 'bbar');
    const cancel = el('button', null, T('common.cancel'));
    cancel.onclick = () => setOpen(false);
    const apply = el('button', 'primary', T('batch.apply2'));
    apply.onclick = () => applyAll();
    bar.append(cancel, apply);
    host.appendChild(bar);
  }
  cat.onchange = () => { fillParts(part, cat.value); refreshCompSelect(side); };
  part.onchange = () => refreshCompSelect(side);
  gen.onchange = () => refreshCompSelect(side);
  sel.addEventListener('mousedown', () => previewComp(side));   // 点一下就预览这个组件
  sel.addEventListener('focus', () => previewComp(side));
  sel.onchange = () => {
    applyComp(side);
    if (side === 'dst') { syncMaterialsToTarget(); renderItems(); }
    previewComp(side);
  };
}

/* 一级分类变了，二级部位只留这个分类里真的有的 */
function fillParts(sel, cat) {
  const cur = sel.value;
  const parts = [...new Set(S.styles.filter(x => !cat || x.c === cat).flatMap(x => Object.keys(x.p || {})))].sort();
  sel.innerHTML = '';
  sel.appendChild(new Option(T('batch.all'), ''));
  for (const p of parts) sel.appendChild(new Option(p, p));
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}

function refreshCompSelect(side) {
  const c = $b(side === 'src' ? 'batchSrc' : 'batchDst')?.__ctx;
  if (!c) return;
  const list = compsFor(c.cat.value, c.part.value, c.gen.value);
  c.sel.innerHTML = '';
  list.slice(0, 500).forEach(e => {
    c.sel.appendChild(new Option((e.name || ('#' + e.id)) + '  ·  ' + e.hit.length, e.kind + '|' + e.id));
  });
  c.sel.selectedIndex = 0;
  if (side === 'dst' && list.length > 1) {
    // 优先同性别（_f/_m 后缀一致），其次任意一个跟原组件不同的
    const g = (B.src?.refs?.[0]?.st?.g) || '';
    const suffix = g === 'M' ? '_m' : (g === 'F' ? '_f' : '');
    let idx = list.findIndex(e => e.id !== B.src?.id && suffix && String(e.name).endsWith(suffix));
    if (idx < 0) idx = list.findIndex(e => e.id !== B.src?.id);
    c.sel.selectedIndex = Math.max(0, idx);
  }
  applyComp(side);
}

function applyComp(side) {
  const c = $b(side === 'src' ? 'batchSrc' : 'batchDst')?.__ctx;
  if (!c) return;
  const [kind, idStr] = String(c.sel.value || '|').split('|');
  const id = Number(idStr) >>> 0;
  const e = buildIndex().get(kind + '|' + id);
  if (!e) { c.idTag.textContent = ''; c.chips.innerHTML = ''; return; }
  const ent = { id, kind, name: e.name, refs: e.refs };
  if (side === 'src') B.src = ent; else B.dst = ent;

  c.idTag.textContent = '#' + id;
  c.chips.innerHTML = '';
  c.chips.appendChild(el('span', 'bchip ' + side, '<i></i>' + (e.name || '#' + id)));
  c.chips.appendChild(el('span', 'bchip', T('batch.refsN', { n: e.refs.length })));

  if (side === 'src') {
    buildItemsFromSrc();
    // 目标栏跟着原组件走：同类、同部位、同性别（否则会推荐成 tops 的网格）
    const dctx = $b('batchDst')?.__ctx;
    const r0 = B.src?.refs?.[0];
    if (dctx && r0) {
      dctx.cat.value = r0.st.c;
      dctx.part.value = r0.part;
      dctx.gen.value = r0.st.g;
      refreshCompSelect('dst');
    }
  } else {
    syncMaterialsToTarget();
    renderItems();
  }
}

/* 原组件 → 涉及装备 */
function buildItemsFromSrc() {
  B.items = [];
  B.openIdx = -1;
  B.groupFocus = null;
  if (!B.src) { renderItems(); return; }
  const seen = new Set();
  for (const r of B.src.refs) {
    const key = r.st.__i + '|' + r.part;
    if (seen.has(key)) continue;
    seen.add(key);
    B.items.push({ st: r.st, part: r.part, slot: r.slot, on: true,
                   mat: null, matId: null, matOrig: null, matTouched: false,
                   groups: null, groupState: null });
  }
  B.items.sort((a, b) => (a.st.s + a.part).localeCompare(b.st.s + b.part));
  syncMaterialsToTarget();
  renderItems();
}

/* 默认材质 = 目标组件最常用的材质。
   原材质是跟原网格配套的，换网格后材质表名对不上 → 渲染全灰，所以不能默认沿用。 */
function syncMaterialsToTarget() {
  if (!B.dst) return;
  const def = matCandidates(B.dst)[0] || null;
  for (const it of B.items) {
    if (it.matTouched) continue;
    if (it.matOrig == null) {
      const raw = it.st.p[it.part][1];
      it.matOrig = { id: Number(raw) >>> 0, name: S.id2name.get(Number(raw) >>> 0) || null };
    }
    it.mat = def?.name || it.matOrig.name;
    it.matId = def?.id ?? it.matOrig.id;
  }
}
/* 材质候选：优先用 <网格名>_NN 这种配套材质（游戏里就是这套命名），
   找不到再退回「用这个网格的样式实际填过的材质」。 */
function matCandidates(dstEnt) {
  if (!dstEnt) return [];
  const base = dstEnt.name || '';
  const out = [];
  if (base) {
    for (const e of buildIndex().values()) {
      if (e.kind !== 'mat' && e.kind !== 'submat') continue;
      if (!e.name || e.name === base) continue;
      if (!String(e.name).startsWith(base + '_')) continue;
      out.push({ id: e.id, name: e.name, n: e.refs.length });
    }
  }
  if (!out.length) {
    const meshId = String(dstEnt.id);
    const seen = new Map();
    for (const e of buildIndex().values()) {
      if (e.kind !== 'mesh' && e.kind !== 'submesh') continue;
      if (String(e.id) !== meshId) continue;
      for (const r of e.refs) {
        const mid = Number(r.st.p[r.part][1]) >>> 0;
        if (!mid) continue;
        const cur = seen.get(mid);
        if (cur) cur.n++;
        else seen.set(mid, { id: mid, name: S.id2name.get(mid) || ('#' + mid), n: 1 });
      }
    }
    out.push(...seen.values());
  }
  out.sort((a, b) => (b.n || 0) - (a.n || 0) || String(a.name).localeCompare(String(b.name)));
  return out;
}

/* 目标网格的组 */
const sigCache = new Map();
async function matSigOf(name) {
  if (!name) return '';
  if (sigCache.has(name)) return sigCache.get(name);
  let sig = '';
  try {
    const r = await fetch('/api/mdf?name=' + encodeURIComponent(name)).then(x => x.json());
    if (r && r.materials) {
      sig = r.materials.map(m =>
        (m.name || '') + '|' +
        (m.textures || []).map(t => t.type + ':' + t.path).sort().join(',') + '|' +
        (m.baseColor ? [m.baseColor.r, m.baseColor.g, m.baseColor.b].join('/') : '-')
      ).join(';');
    }
  } catch { /* 查不到就当未知 */ }
  sigCache.set(name, sig);
  return sig;
}

const gCache = {};
async function groupsOfTarget() {
  if (!B.dst?.name) return [];
  const nm = B.dst.name;
  if (!gCache[nm]) gCache[nm] = await groupIdsOf(nm);
  return gCache[nm];
}

/* ---------------- 渲染 ---------------- */
function renderItems() {
  const srcList = $b('batchSrc')?.__ctx?.list;
  const dstList = $b('batchDst')?.__ctx?.list;
  if (!srcList || !dstList) return;

  srcList.innerHTML = '';
  if (!B.items.length) srcList.appendChild(el('div', 'bempty', T('batch.noRefs')));
  B.items.forEach((it, i) => {
    const row = el('div', 'brow');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = it.on; cb.tabIndex = -1;
    row.appendChild(cb);
    row.appendChild(el('span', 'tag', '[' + it.st.s + ']'));
    row.appendChild(el('span', 'nm' + (it.st.i ? '' : ' none'), it.st.i || T('editor.noName')));
    row.appendChild(el('span', 'g', it.st.g + ' · ' + it.part));
    row.onclick = () => {
      it.on = !it.on;
      cb.checked = it.on;
      if (it.on) { B.openIdx = i; ensureGroups(it, i); previewItem(i); }
      else if (B.openIdx === i) { B.openIdx = -1; previewComp('dst'); }
      renderItems();
    };
    srcList.appendChild(row);
  });

  const c = $b('batchDst')?.__ctx;
  if (c) c.lh.querySelector('.n').textContent = T('batch.follow', { n: B.items.filter(x => x.on).length });

  dstList.innerHTML = '';
  const picked = B.items.map((it, i) => ({ it, i })).filter(x => x.it.on);
  if (!picked.length) dstList.appendChild(el('div', 'bempty', T('batch.noneChecked')));
  picked.forEach(({ it, i }) => {
    const acc = el('div', 'bacc' + (B.openIdx === i ? ' open' : ''));
    const head = el('div', 'brow acc');
    head.appendChild(el('span', 'arrow', '▶'));
    head.appendChild(el('span', 'tag', '[' + it.st.s + ']'));
    head.appendChild(el('span', 'nm' + (it.st.i ? '' : ' none'), it.st.i || T('editor.noName')));
    head.onclick = () => {
      B.openIdx = B.openIdx === i ? -1 : i;
      B.groupFocus = null;
      if (B.openIdx === i) { ensureGroups(it, i); previewItem(i); }
      else previewComp('dst');
      renderItems();
    };
    acc.appendChild(head);
    if (B.openIdx === i) acc.appendChild(buildDetail(it, i));
    dstList.appendChild(acc);
  });

  const sel = $b('batchSrc')?.__ctx?.lh?.querySelector('.n');
  if (sel) sel.textContent = T('batch.selN', { n: B.items.filter(x => x.on).length, t: B.items.length });
}

/* 展开详情：第一行材质，下面是组 */
function buildDetail(it, i) {
  const det = el('div', 'bdetail');

  const mrow = el('div', 'bmatrow');
  mrow.appendChild(el('span', 'lbl', T('batch.material')));
  const msel = el('select');
  const mats = matCandidates(B.dst);
  if (!it.matOrig) {
    const raw = it.st.p[it.part][1];
    it.matOrig = { id: Number(raw) >>> 0, name: S.id2name.get(Number(raw) >>> 0) || null };
  }
  for (const m of mats) msel.appendChild(new Option(m.name, String(m.id)));
  if (it.matOrig.name) msel.appendChild(new Option(it.matOrig.name + ' ←' + T('batch.keep'), String(it.matOrig.id)));
  msel.value = String(it.matId ?? '');
  msel.onchange = () => {
    it.matId = Number(msel.value) >>> 0;
    it.mat = S.id2name.get(it.matId) || null;
    it.matTouched = true;
    previewItem(i);
    renderItems();
  };
  mrow.appendChild(msel);
  const same = el('span', 'bsame', '');
  mrow.appendChild(same);
  det.appendChild(mrow);

  // 异步标出「跟当前材质完全一样」的项（贴图 + BaseColor 都相同 → 换了画面也不会变）
  (async () => {
    const curSig = await matSigOf(S.id2name.get(it.matId) || '');
    if (!curSig) return;
    let marked = 0;
    for (const op of msel.options) {
      if (String(op.value) === String(it.matId)) continue;
      const sig = await matSigOf(S.id2name.get(Number(op.value)) || '');
      if (sig && sig === curSig) { op.textContent += ' ≡'; marked++; }
    }
    if (marked) same.textContent = T('batch.sameMat');
  })();

  det.appendChild(el('div', 'gdhead', T('batch.groupsHead')));
  const glist = el('div', 'glist');
  if (!it.groups || !it.groups.length) {
    glist.appendChild(el('div', 'bempty', T('viewer.loading')));
  } else {
    for (const g of it.groups) {
      glist.appendChild(groupRow({
        gid: g,
        checked: it.groupState[g].on,
        part: it.part,
        onChange: (gid, on) => {
          it.groupState[gid].on = on;
          writeMask(it);
          previewItem(i);
          updateEditedMarks();
        },
        onHover: (gid, on) => { highlightGid(gid, on); setRowHighlight(gid, on, glist); },
      }));
    }
  }
  det.appendChild(glist);
  return det;
}

async function ensureGroups(it, i) {
  if (it.groups) return;
  const gids = await groupsOfTarget();
  if (!gids.length) { it.groups = []; renderItems(); return; }
  const raw = it.st.p[it.part][4];
  let mask = 0n;
  try { mask = BigInt(String(raw ?? '0')); } catch { mask = 0n; }
  it.groupState = {};
  for (const g of gids) it.groupState[g] = { on: ((mask >> BigInt(g)) & 1n) === 1n };
  it.groups = gids;
  if (B.openIdx === i) { renderItems(); previewItem(i); }   // 组加载完再刷一次预览（隐藏才有依据）
}

function writeMask(it) {
  let m = 0n;
  for (const g of it.groups) if (it.groupState[g].on) m |= 1n << BigInt(g);
  it.st.p[it.part][4] = String(m);
}

/* ---------------- 3D（只通过网关传数据） ---------------- */
function setBadge(text) {
  const msg = $b('vmsg');
  if (msg) msg.textContent = '';          // 3D 正中间不写字
  let tag = $b('vbatch');
  if (!tag) {
    tag = el('div', 'vbatch mono');
    tag.id = 'vbatch';
    document.getElementById('cvWrap')?.appendChild(tag);
  }
  tag.textContent = text;
}

/* 组件自带的子网格：从「引用它的样式」里找一个非空的子网格 id */
function subNameOf(ent) {
  for (const r of ent?.refs || []) {
    const id = Number(r.st.p[r.part][2]) >>> 0;
    if (id) return S.id2name.get(id) || null;
  }
  return null;
}

function previewComp(side) {
  const e = side === 'src' ? B.src : B.dst;
  if (!e) return;
  const mats = matCandidates(e);
  previewMesh({
    name: e.name,
    material: mats[0]?.name || null,
    subName: subNameOf(e),
    subMaterial: mats[0]?.name || null,
  });
  setBadge((side === 'src' ? T('batch.srcBadge') : T('batch.dstBadge')) + ' · ' + (e.name || '#' + e.id));
}

function previewItem(i) {
  const it = B.items[i];
  if (!it) return;
  const hidden = new Set();
  if (it.groups) for (const g of it.groups) if (it.groupState[g] && !it.groupState[g].on) hidden.add(g);
  const matName = (it.matId != null ? S.id2name.get(it.matId) : null)
    || it.mat || it.matOrig?.name || null;
  const subId = Number(it.st.p[it.part][2]) >>> 0;
  const subMat = it.matTouched ? (S.id2name.get(Number(it.st.p[it.part][3]) >>> 0) || null) : null;
  previewMesh({
    name: B.dst?.name, material: matName,
    subName: subId ? (S.id2name.get(subId) || null) : null,
    subMaterial: subMat,
    hidden, focus: B.groupFocus,
  });
  setBadge(T('batch.itemBadge') + ' · [' + it.st.s + '] ' + (it.st.i || T('editor.noName')) + ' · ' + matName);
}

/* ---------------- 执行 ---------------- */
async function applyAll() {
  const picked = B.items.filter(x => x.on);
  if (!picked.length) { await dialogAlert(T('batch.noneChecked')); return; }
  if (!B.dst) { await dialogAlert(T('batch.needDst')); return; }
  const ok = await dialogConfirm(T('batch.ask', { n: picked.length, src: B.src?.name || '', dst: B.dst.name || '' }));
  if (!ok) return;

  let n = 0, matN = 0;
  const srcId = String(B.src.id), dstId = String(B.dst.id);
  for (const it of picked) {
    const arr = it.st.p[it.part];
    for (const sl of SLOTS) {
      if (String(Number(arr[sl.i]) >>> 0) === srcId) { arr[sl.i] = dstId; n++; }
    }
    if (it.matId != null && String(it.matId) !== String(Number(arr[1]) >>> 0)) { arr[1] = String(it.matId); matN++; }
    if (it.groups && it.groups.length) {
      const before = String(arr[4] ?? '0');
      writeMask(it);
      if (String(arr[4]) !== before) n++;
    }
  }
  updateEditedMarks();
  hooks.renderList();
  hooks.renderEditor();
  dropIndex();
  await dialogAlert(T('batch.done2', { n, m: matN }));
}

/* ---------------- 入口 ---------------- */
let wired = false;
export function initBatch() {
  if (wired) return;
  wired = true;
  const btn = document.getElementById('btnBatch');
  if (btn) btn.onclick = () => toggleBatch();
  const cancel = document.getElementById('batchCancel');
  const apply = document.getElementById('batchApply');
  if (cancel) cancel.onclick = () => setOpen(false);
  if (apply) apply.onclick = () => applyAll();
}
