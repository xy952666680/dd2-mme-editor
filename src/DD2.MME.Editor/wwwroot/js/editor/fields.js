/* 中栏「编辑」骨架：样式标题、部位标签页、其他字段区（含位表折叠）、
   固定头/滚动体/固定底栏的布局，以及隐藏整件。 */
import { S, MASK64, toU64, maskHex, maskDecU } from '../core/state.js';
import { $, el, T } from '../core/util.js';
import { hooks } from '../core/hooks.js';
import { renderCurrentJson, updateEditedMarks } from '../export/diff.js';
import { renderPart, groupsOf } from './mask.js';

export function partLabel(k) { return T('part.' + k) || k.toUpperCase(); }

export function renderEditor() {
  const box = $('#editor');
  setTimeout(updateEditedMarks, 0);
  box.innerHTML = '';
  const s = S.cur;
  if (!s) { box.appendChild(el('div', 'empty', T('editor.empty'))); return; }

  const h = el('div', 'ehdr');
  h.appendChild(el('span', 'no', '[' + String(s.n).padStart(3, '0') + ']'));
  h.appendChild(el('span', 'nm', s.i || s.s || T('editor.noName')));
  if (!s.i) h.lastChild.classList.add('none');
  h.appendChild(el('span', 'dim', s.s + ' · ' + T('gender.' + s.g)));
  box.appendChild(h);

  const tabs = el('div', 'tabs');
  for (const k of Object.keys(s.p)) {
    const b = el('button', k === S.part ? 'on' : '', partLabel(k) + ' ' + k.toUpperCase());
    b.dataset.part = k;
    tabs.appendChild(b);
  }
  const bOther = el('button', S.part === 'other' ? 'on' : '', T('btn.other'));
  bOther.dataset.part = 'other';
  tabs.appendChild(bOther);
  // 事件委托：整个 tabs 容器只挂一个 handler。
  // 每次切换都会 renderEditor() 重建按钮，若把 onclick 挂在按钮上，
  // 快速连点或点在“即将被替换的按钮”上时点击可能落空（表现成“点不回 LG”）。
  tabs.onclick = e => {
    const b = e.target.closest('button[data-part]');
    if (!b || !tabs.contains(b)) return;
    const k = b.dataset.part;
    if (k === S.part) return;                 // 点当前页不做无谓重建
    S.part = k;
    for (const btn of tabs.children) btn.classList.toggle('on', btn === b);
    renderEditor();
    if (k !== 'other') hooks.loadMesh();       // 其他页没有网格
  };
  box.appendChild(tabs);

  if (S.part === 'other') renderOther(box);
  else renderPart(box, S.part);

  // 顺序：差异 JSON 紧跟开关，操作条固定在底部
  const jw = el('div', 'jsonwrap');
  box.appendChild(jw);
  renderCurrentJson(jw);
  // 顶部固定：标题 + 部位切换；底部固定：操作条；中间滚动
  const bar = hooks.renderActionBar();
  const fixed = el('div', 'efixed');
  const sc = el('div', 'ecscroll');
  const kids = [...box.children];
  const cut = kids.indexOf(tabs);            // 到 tabs 为止都固定在顶部
  kids.slice(0, cut + 1).forEach(c => fixed.appendChild(c));
  kids.slice(cut + 1).forEach(c => sc.appendChild(c));
  box.appendChild(fixed);
  box.appendChild(sc);
  box.appendChild(bar);
}


/* 隐藏整件：MeshID / SkinID（含子件）全部写 0 */
export function hideWholePart() {
  const v = S.cur?.p?.[S.part];
  if (!v) return;
  v[0] = '0'; v[1] = '0'; v[2] = '0'; v[3] = '0';
  updateEditedMarks && updateEditedMarks();
  renderEditor();
  if (hooks.mannequinActive()) { hooks.renderMannequin(); }
  else { hooks.loadMesh(); }
}

export function renderOther(box) {
  const s = S.cur;
  const xs = s.x || {};
  const keys = Object.keys(xs);
  const head = el('div', 'oheader');
  head.appendChild(el('div', 'otitle', T('other.title')));
  head.appendChild(el('div', 'odesc', T('other.desc')));
  box.appendChild(head);
  if (!keys.length) { box.appendChild(el('div', 'empty', T('other.empty'))); return; }

  const list = el('div', 'otherlist');
  for (const key of keys) {
    list.appendChild(otherField(key, xs));
  }
  box.appendChild(list);
}

// 字段 → 中文名 + 位表（位表决定折叠区里列哪些组；没有表就列 0..31）
const OTHER_FIELDS = {
  _PantsLgHideParts: ['other.pantsLg', 'PantsLgPartFlags'],
  _PantsWlHideParts: ['other.pantsWl', 'PantsWlPartFlags'],
  _HelmHideParts: ['other.helm', null],
  _BtPartsKeep: ['other.btKeep', 'TopsBtPartFlags'],
  _TopsAmHideParts: ['other.topsAm', 'TopsAmPartFlags'],
  _TopsBdHideParts: ['other.topsBd', 'TopsBdPartFlags'],
  _HeadHideParts: ['other.head', null],
  _BeardHideParts: ['other.beard', null],
  _FacewearHideParts: ['other.facewear', null],
  _HeadPartsEnable: ['other.headOn', null],
  _BeardPartsEnable: ['other.beardOn', null],
  _FootPartsEnable: ['other.footOn', null],
  _HairDisp: ['other.hair', null],
  _EarDisp: ['other.ear', null],
  _VisorControl: ['other.visor', null],
  _SubVisorControl: ['other.subVisor', null],
  _FaceJointMask: ['other.faceJoint', null],
  _JointOffset: ['other.jointOffset', null],
  _BodyEditJointOffsetScale: ['other.jointScale', null],
};

// 这些字段不是位掩码而是枚举/标量（实测取值只有 0/1/2），当掩码展示会误导
const ENUM_FIELDS = {
  _HairDisp:               { label: 'other.hairDisp', opts: [0, 1, 2] },
  _EarDisp:                { label: 'other.earDisp', opts: [0, 1] },
  _VisorControl:           { label: 'other.visorControl', opts: [0, 1, 2, 3] },
  _SubVisorControl:        { label: 'other.subVisorControl', opts: [0, 1, 2, 3] },
  _BodyEditJointOffsetScale: { label: 'other.jointScale', opts: [0, 1, 2] },
  _JointOffset:            { label: 'other.jointOffset', opts: [0, 1, 2] },
};

const isEnumField = k => Object.prototype.hasOwnProperty.call(ENUM_FIELDS, k);
const isMaskField = k => !isEnumField(k) && /(HideParts|PartsKeep|PartsEnable|Disp|Control|FaceJointMask)$/.test(k);

export function otherField(key, xs) {
  const [labelKey, flagTable] = OTHER_FIELDS[key] || [null, null];
  const title = labelKey ? T(labelKey) : key.replace(/^_/, '');
  const origStyle = S.origAll && S.origAll[S.cur.__i];
  const orig = origStyle && origStyle.x ? origStyle.x[key] : undefined;
  // 原始字段是“保留(Keep)”含义时，界面统一取反成“勾选=隐藏”，数据仍是原字段
  const isKeep = /PartsKeep$/.test(key);

  const wrap = el('div', 'ofield');
  const head = el('div', 'ohead');
  head.appendChild(el('span', null, title));
  if (isKeep) head.appendChild(el('span', 'oinv', T('other.inverted')));
  wrap.appendChild(head);

  // 枚举字段（显示模式 / 面罩控制）：给 0/1/2 这种下拉，别拿 64 位掩码糊弄
  if (isEnumField(key)) {
    const cfg = ENUM_FIELDS[key];
    const line = el('div', 'oline');
    line.appendChild(el('span', 'olab', T('other.value')));
    const sel = el('select');
    const have = new Set(cfg.opts.map(String));
    const curRaw = String(xs[key] ?? '0');
    if (!have.has(curRaw)) sel.appendChild(new Option(curRaw + ' (current)', curRaw));
    for (const v of cfg.opts) {
      // 键名是扁平的 other.hairDisp0 / other.earDisp1，别写成 a.b.0（会被当字符串下标取到单个汉字）
      const key = cfg.label + v;
      const txt = T(key);
      sel.appendChild(new Option(txt && txt !== key ? `${v} · ${txt}` : String(v), String(v)));
    }
    sel.value = curRaw;
    sel.onchange = () => { xs[key] = String(sel.value); updateEditedMarks(); };
    line.appendChild(sel);
    wrap.appendChild(line);
    return wrap;
  }

  const cur = toU64(xs[key]) ?? 0n;
  const line = el('div', 'oline');
  line.appendChild(el('span', 'olab', T('other.mask')));
  const mi = el('input'); mi.type = 'text'; mi.value = maskDecU(cur);
  const hx = el('span', 'hex', maskHex(cur));
  line.appendChild(mi); line.appendChild(hx);
  wrap.appendChild(line);

  if (!isMaskField(key)) {
    mi.oninput = () => { xs[key] = mi.value; hx.textContent = ''; updateEditedMarks(); };
    return wrap;
  }

  const groups = groupsOf(flagTable);
  const body = el('div', 'obody');
  body.style.display = 'none';

  const apply = m => {
    xs[key] = BigInt.asIntN(64, m & MASK64).toString();
    mi.value = maskDecU(m & MASK64);
    hx.textContent = maskHex(m & MASK64);
    for (const cb of body.querySelectorAll('input[data-bit]')) {
      const on = (m & (1n << BigInt(cb.dataset.bit))) !== 0n;
      cb.checked = isKeep ? !on : on;          // 统一：勾上 = 隐藏
    }
    updateEditedMarks();
  };

  const btnRow = el('div', 'oline');
  btnRow.appendChild(el('span', 'olab', T('group.group')));
  const mkBtn = (txt, fn) => { const b = el('button', null, txt); b.onclick = fn; return b; };
  // 全部隐藏 / 全部显示 / 默认 —— 语义统一，Keep 字段内部取反
  const hideAll = () => {
    let m = 0n;
    if (isKeep) { for (const g of groups) m |= 1n << BigInt(g.bit); m = 0n; }
    else { for (const g of groups) m |= 1n << BigInt(g.bit); }
    apply(m);
  };
  const showAll = () => {
    let m = 0n;
    if (isKeep) { for (const g of groups) m |= 1n << BigInt(g.bit); }   // 保留=全部显示
    apply(m);
  };
  btnRow.appendChild(mkBtn(T('other.hideAll'), hideAll));
  btnRow.appendChild(mkBtn(T('other.showAll'), showAll));
  btnRow.appendChild(mkBtn(T('btn.default'), () => apply(toU64(orig) ?? 0n)));
  wrap.appendChild(btnRow);

  const toggle = el('div', 'otoggle', T('other.showGroups', { n: groups.length }) + '  ▾');
  toggle.onclick = () => {
    const open = body.style.display === 'none';
    body.style.display = open ? '' : 'none';
    toggle.textContent = T('other.showGroups', { n: groups.length }) + (open ? '  ▴' : '  ▾');
  };

  for (const g of groups) {
    const bit = g.bit;
    const row = el('label', 'orow');
    const cb = el('input'); cb.type = 'checkbox'; cb.dataset.bit = bit;
    const isSet = ((cur & (1n << BigInt(bit))) !== 0n);
    cb.checked = isKeep ? !isSet : isSet;      // 勾上 = 隐藏
    cb.onchange = () => {
      let m = toU64(xs[key]) ?? 0n;
      const hidden = cb.checked;
      const shouldSet = isKeep ? !hidden : hidden;
      m = shouldSet ? (m | (1n << BigInt(bit))) : (m & ~(1n << BigInt(bit)));
      apply(m);
    };
    row.appendChild(cb);
    row.appendChild(el('span', 'gno', String(bit)));
    row.appendChild(el('span', 'nm', g.name || ''));
    body.appendChild(row);
  }

  mi.oninput = () => {
    const m = toU64(mi.value);
    if (m == null && mi.value.trim() !== '') { hx.textContent = T('mask.bad'); return; }
    apply(m ?? 0n);
  };

  wrap.appendChild(toggle);
  wrap.appendChild(body);
  return wrap;
}
