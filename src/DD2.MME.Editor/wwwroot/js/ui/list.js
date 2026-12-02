'use strict';
// 左栏列表：分类/性别下拉、样式行渲染与本地筛选、选中样式后分发到 editor/viewer。

import { S, CAT_PFX } from '../core/state.js';
import { $, el, T } from '../core/util.js';
import { hooks } from '../core/hooks.js';
import { mannequinActive } from '../viewer/mannequin.js';
import { updateEditedMarks } from '../export/diff.js';

const CAT_ORDER = ['Tops', 'Pants', 'Helm', 'Mantle', 'Facewear', 'Underwear', 'Backpack'];

export function fillCats() {
  const have = new Set(S.styles.map(s => s.c));
  const cats = CAT_ORDER.filter(c => have.has(c)).concat([...have].filter(c => !CAT_ORDER.includes(c)));
  const sel = $('#cat');
  sel.innerHTML = '';
  const all = el('option', null, T('cat.all')); all.value = 'all'; sel.appendChild(all);
  for (const c of cats) { const o = el('option', null, T('cat.' + c) || c); o.value = c; sel.appendChild(o); }
  sel.value = S.cat;
  sel.onchange = () => { S.cat = sel.value; renderList(); };
}

export function fillGenders() {
  const sel = $('#gen');
  sel.innerHTML = '';
  for (const [v, k] of [['all', 'gender.all'], ['F', 'gender.F'], ['M', 'gender.M']]) {
    const o = el('option', null, T(k)); o.value = v; sel.appendChild(o);
  }
  sel.value = S.gen = 'all';
  sel.onchange = () => { S.gen = sel.value; renderList(); };
}

/* ---------------- 左栏列表 ---------------- */
const mmeKey = s => s.s + '|' + s.g;
function mmeModdedSet() {
  const out = new Set();
  for (const m of (S.status?.mmeMods || [])) {
    out.add(m.style + '|' + (m.gender === 'Female' ? 'F' : (m.gender === 'Male' ? 'M' : '?')));
  }
  return out;
}

export function renderList() {
  const list = $('#list');
  list.innerHTML = '';
  // 假人模式：性别筛选强制跟随假人，界面上的下拉锁住并显示对应值
  const gsel = $('#gen');
  if (gsel) {
    if (mannequinActive() && S.mq.g) { gsel.value = S.mq.g; gsel.disabled = true; gsel.title = T('mq.genderLocked'); }
    else { gsel.disabled = false; gsel.title = ''; if (gsel.value !== S.gen) gsel.value = S.gen; }
  }
  const kw = S.q;
  const modded = mmeModdedSet();
  let n = 0;
  for (const s of S.styles) {
    if (S.cat !== 'all' && s.c !== S.cat) continue;
    const effGen = mannequinActive() && S.mq.g ? (S.mq.g === 'M' ? 'M' : 'F') : S.gen;
    if (effGen !== 'all' && s.g !== effGen) continue;
    if (kw) {
      const hay = (s.s + ' ' + String(s.n).padStart(3, '0') + ' ' + (s.i || '')).toLowerCase();
      if (!hay.includes(kw)) continue;
    }
    n++;
    const row = el('div', 'srow' + (S.cur === s ? ' sel' : ''));
    row.dataset.i = s.__i;
    row.appendChild(el('span', 'dot', '●'));
    row.appendChild(el('span', 'no', '[' + String(s.n).padStart(3, '0') + ']'));
    row.appendChild(el('span', 'nm' + (s.i ? '' : ' none'), s.i || s.s || T('editor.noName')));
    row.appendChild(el('span', 'badge', T('list.editedBadge')));
    if (modded.has(mmeKey(s))) {
      const mb = el('span', 'mbadge', 'MOD');
      mb.title = T('status.mmeRowTip');
      row.appendChild(mb);
    }
    row.appendChild(el('span', 'g', T('gender.' + s.g)));
    row.onclick = () => selectStyle(s);
    list.appendChild(row);
  }
  $('#count').textContent = T('list.count', { n });
  updateEditedMarks();
  if (!n) list.appendChild(el('div', 'empty', T('list.empty')));
}

export function selectStyle(s) {
  S.cur = s;
  S.orig = JSON.parse(JSON.stringify(s.p || {}));   // 原始值快照，用来标黄“有变动”
  const parts = Object.keys(s.p || {});
  S.part = parts[0] || null;
  renderList();
  hooks.renderEditor();
  // 假人模式下：选中什么就穿什么，槽位下拉同步
  if (mannequinActive()) {
    S.mq.slots[s.c] = s;
    hooks.syncSlotSelects();
  }
  // 假人模式下选样式 = 往身上穿，必须重建假人；单件模式才走网格预览
  if (mannequinActive()) hooks.renderMannequin();
  else hooks.loadMesh();
  updateEditedMarks();
}

/* ---------------- 部位筛选 ---------------- */
// 不再有“本类”，默认就是当前样式所属分类（上衣样式默认选中上衣）
export function filterOf(part) {
  const cat = CAT_PFX[S.cur?.c] || 'ALL';
  const gen = S.cur?.g === 'M' ? 'M' : (S.cur?.g === 'F' ? 'F' : 'ALL');   // 默认跟当前样式同性别
  // 默认再落到具体部位（上装·手臂 / 下装·腿 …），单部位分类就用分类本身
  const scope = (part && part !== 'one' && cat !== 'ALL') ? cat + ':' + part : cat;
  let f = S.meshFilter[part];
  if (!f) f = S.meshFilter[part] = { scope, gen };
  if (f.scope === 'SELF') f.scope = cat;      // 老数据里存过“本类”，迁移成具体分类
  return f;
}

export function saveFilters() {
  localStorage.setItem('mmMeshFilter', JSON.stringify(S.meshFilter));
}
