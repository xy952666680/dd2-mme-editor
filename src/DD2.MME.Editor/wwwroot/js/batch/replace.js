/* 引用替换：把「所有引用 A 的装备」统统改成引用 B。
   例：全表凡是用 pants_001_wl_f 当网格的样式，一次性换成 pants_805_wl_f。
   只读写 S.styles 里的 p[part][0..3]（网格/材质/子网格/子材质），
   不碰 3D、不碰列表内部；刷新一律走 hooks。 */

import { S } from '../core/state.js';
import { el, T } from '../core/util.js';
import { hooks } from '../core/hooks.js';
import { updateEditedMarks } from '../export/diff.js';
import { dialogAlert } from '../ui/dialog.js';

const SLOTS = [
  { i: 0, key: 'mesh' },
  { i: 1, key: 'skin' },
  { i: 2, key: 'subMesh' },
  { i: 3, key: 'subSkin' },
];

const nameOf = id => S.id2name.get(Number(id) >>> 0) || null;
const idOfName = n => {
  const v = S.name2id.get(n);
  return v == null ? null : Number(v) >>> 0;
};

/* 作用范围 */
function scopeStyles(scope) {
  if (scope === 'all') return S.styles;
  if (scope === 'cat') return S.styles.filter(x => x.c === S.cat && (!S.gender || x.g === S.gender));
  if (scope === 'filter') {
    const ids = new Set([...document.querySelectorAll('#list .srow')].map(r => Number(r.dataset.i)));
    return S.styles.filter(x => ids.has(x.__i));
  }
  if (scope === 'edited') return S.styles.filter(x => (S.origAll[x.__i] ? diffHas(x) : false));
  return S.styles;
}
function diffHas(st) {
  const o = S.origAll[st.__i];
  if (!o) return false;
  for (const part of Object.keys(st.p || {})) {
    const a = (o.p || {})[part] || [], b = st.p[part] || [];
    for (let i = 0; i < 12; i++) if (String(a[i] ?? '') !== String(b[i] ?? '')) return true;
  }
  const xo = o.x || {}, xn = st.x || {};
  return Object.keys(xn).some(k => String(xo[k] ?? '') !== String(xn[k] ?? ''));
}

/* 扫一遍：谁引用了 srcId（在选中的槽位里） */
export function scanRefs(srcId, slots, styles) {
  const hits = [];
  const want = slots && slots.length ? slots : SLOTS.map(s => s.i);
  for (const st of styles) {
    for (const part of Object.keys(st.p || {})) {
      const arr = st.p[part];
      if (!arr) continue;
      for (const i of want) {
        if (String(Number(arr[i]) >>> 0) === String(srcId)) hits.push({ st, part, i });
      }
    }
  }
  return hits;
}

/* 执行替换，返回改动槽位数 */
export function applyRefReplace(hits, dstId) {
  let n = 0;
  for (const h of hits) {
    if (String(Number(h.st.p[h.part][h.i]) >>> 0) === String(dstId)) continue;
    h.st.p[h.part][h.i] = String(dstId);
    n++;
  }
  if (n) {
    updateEditedMarks();
    hooks.renderList();
    hooks.renderEditor();
  }
  return n;
}

/* ---------------- 面板 ---------------- */
function inputWithList(id, placeholder) {
  const box = el('span', 'refin');
  const inp = el('input');
  inp.type = 'text';
  inp.id = id;
  inp.spellcheck = false;
  inp.placeholder = placeholder;
  inp.setAttribute('list', 'refNames');
  box.appendChild(inp);
  const tip = el('span', 'reftip');
  box.appendChild(tip);
  return { box, inp, tip };
}

export function openReplacePanel() {
  if (!S.styles?.length) return;

  // 名字候选（只列真实存在的资源名，避免手打错）
  if (!document.getElementById('refNames')) {
    const dl = el('datalist');
    dl.id = 'refNames';
    for (const [, name] of S.id2name) if (name) dl.appendChild(new Option(name, name));
    document.body.appendChild(dl);
  }

  const host = document.getElementById('dialogHost') || (() => {
    const h = el('div', 'gate dialog');
    h.id = 'dialogHost';
    document.body.appendChild(h);
    return h;
  })();
  host.innerHTML = '';

  const box = el('div', 'refbox');
  box.appendChild(el('h2', null, T('batch.title')));
  box.appendChild(el('p', 'refhint', T('batch.hint')));

  const src = inputWithList('refSrc', T('batch.srcPh'));
  const dst = inputWithList('refDst', T('batch.dstPh'));
  box.appendChild(row(T('batch.src'), src.box));
  box.appendChild(row(T('batch.dst'), dst.box));

  // 从当前选中的装备带一个进来，省得手打
  const pick = el('div', 'refrow refpick');
  const cur = S.cur;
  const v = cur?.p?.[S.part];
  if (v) {
    for (const [label, idx] of [[T('field.mesh'), 0], [T('field.material'), 1]]) {
      const nm = nameOf(v[idx]);
      if (!nm) continue;
      const b = el('button', 'ghost', T('batch.useCur', { n: nm }));
      b.onclick = () => { src.inp.value = nm; refresh(); };
      pick.appendChild(b);
    }
  }
  box.appendChild(pick);

  // 范围
  const scope = el('select');
  scope.innerHTML = '';
  for (const [val, key] of [['all', 'batch.scopeAll'], ['cat', 'batch.scopeCat'], ['filter', 'batch.scopeFilter'], ['edited', 'batch.scopeEdited']]) {
    scope.appendChild(new Option(T(key), val));
  }
  scope.value = 'all';
  box.appendChild(row(T('batch.scope'), scope));

  // 槽位
  const slotBox = el('div', 'refslots');
  const slotCbs = {};
  for (const s of SLOTS) {
    const lab = el('label', 'refslot');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = true;
    slotCbs[s.i] = cb;
    lab.appendChild(cb);
    lab.appendChild(el('span', null, T('batch.slot' + s.key)));
    slotBox.appendChild(lab);
  }
  box.appendChild(row(T('batch.slots'), slotBox));

  const preview = el('div', 'refpreview');
  box.appendChild(preview);

  const foot = el('div', 'gaterow');
  const ok = el('button', 'primary', T('batch.apply'));
  const cancel = el('button', null, T('common.cancel'));
  foot.append(ok, cancel);
  box.appendChild(foot);
  host.appendChild(box);

  let hits = [];
  function refresh() {
    const srcId = idOfName(src.inp.value.trim());
    const dstId = idOfName(dst.inp.value.trim());
    src.tip.textContent = src.inp.value.trim() ? (srcId != null ? '#' + srcId : T('batch.notFound')) : '';
    dst.tip.textContent = dst.inp.value.trim() ? (dstId != null ? '#' + dstId : T('batch.notFound')) : '';
    const slots = SLOTS.filter(s => slotCbs[s.i].checked).map(s => s.i);
    if (srcId == null) { hits = []; preview.textContent = ''; ok.disabled = true; return; }
    hits = scanRefs(srcId, slots, scopeStyles(scope.value));
    const stCount = new Set(hits.map(h => h.st.__i)).size;
    preview.textContent = hits.length
      ? T('batch.preview', { s: stCount, n: hits.length })
      : T('batch.none');
    ok.disabled = !hits.length || dstId == null;
  }

  src.inp.oninput = refresh;
  dst.inp.oninput = refresh;
  scope.onchange = refresh;
  for (const k in slotCbs) slotCbs[k].onchange = refresh;

  cancel.onclick = () => { host.classList.remove('show'); };
  ok.onclick = async () => {
    const dstId = idOfName(dst.inp.value.trim());
    const srcName = src.inp.value.trim(), dstName = dst.inp.value.trim();
    const n = applyRefReplace(hits, dstId);
    host.classList.remove('show');
    await dialogAlert(T('batch.done', { n, src: srcName, dst: dstName }));
    hooks.renderEditor();
  };

  document.addEventListener('keydown', function esc(e) {
    if (e.key === 'Escape') { host.classList.remove('show'); document.removeEventListener('keydown', esc, true); }
  }, true);

  refresh();
  host.classList.add('show');
  setTimeout(() => src.inp.focus(), 0);
}

function row(label, child) {
  const r = el('div', 'refrow');
  r.appendChild(el('span', 'reflab', label));
  r.appendChild(child);
  return r;
}
