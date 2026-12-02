'use strict';
/* DD2 MME 编辑器 · 前端主逻辑
   数据：/api/data（样式表+资源）、/api/mesh（网格几何）、/api/mdf（材质）
   掩码：64 位，一律 BigInt 字符串，禁止用 Number */

const $ = (s, r) => (r || document).querySelector(s);
const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};

/* ---------------- 状态 ---------------- */
const S = {
  status: null,
  styles: [], res: [],
  id2name: new Map(), name2id: new Map(),
  flags: {}, present: {},
  cat: 'Tops', gen: 'all', q: '',
  cur: null, part: null, maskMode: 'main', showSubMesh: false,
  mesh: null,
  groups: new Map(),        // gid -> [THREE.Mesh]
  hoverGid: null,
  matCand: new Map(),   // meshName -> [{mdf2,hit,total}]
  onlyFull: localStorage.getItem('mmFilterFull') !== '0',
  meshFilter: JSON.parse(localStorage.getItem('mmMeshFilter') || '{}'),   // part -> {scope, gen}
  meshComp: new Map(),   // meshName -> {chain, clsp, gpuc}
  deps: new Map(),       // meshName -> /api/deps 解析结果
  texCache: new Map(),   // texName -> THREE.Texture|Promise
  mdfCache: new Map(),   // mdfName -> 材质表
  showTex: localStorage.getItem('mmShowTex') !== '0',
  origAll: [],           // 全部样式的原始值快照（导出差异用）

  palette: [0x7fb2ff, 0x7fd18d, 0xe0a34a, 0xe06c6c, 0xb98cff, 0x54d6d0, 0xf2a6c0,
            0x9fd3ff, 0xc8e06a, 0xffa07a, 0xa0e0ff, 0xd4a6ff, 0x8ce0b0, 0xffd08a],
};

/* ---------------- 掩码工具（BigInt） ---------------- */
const MASK64 = (1n << 64n) - 1n;
function toU64(v) {
  if (v === 'U' || v == null || v === '') return null;
  try {
    let s = String(v).trim();
    if (s.toLowerCase().startsWith('0x')) return BigInt.asUintN(64, BigInt(s));
    return BigInt.asUintN(64, BigInt(s));
  } catch { return null; }
}
const maskHex = m => m == null ? '—' : '0x' + m.toString(16);
const maskDec = m => m == null ? '' : BigInt.asIntN(64, m).toString();
const maskDecU = m => m == null ? '' : BigInt.asUintN(64, m).toString();
const bitOf = gid => (1n << BigInt(gid)) & MASK64;

/* ---------------- i18n 小工具 ---------------- */
const T = (k, v) => I18N.t(k, v);

/* ---------------- 启动 ---------------- */
(async function boot() {
  const st = await fetch('/api/status').then(r => r.json()).catch(() => null);
  S.status = st || {};
  await I18N.load(st?.lang || 'zh-CN');
  $('#lang').value = I18N.lang;
  I18N.apply();
  fillCats();
  fillGenders();
  renderStatus();
  wireTop();
  await loadData();
  initViewer();
  initSplitters();
  initTitleBar();
})();

function renderStatus() {
  const st = S.status || {};
  const chip = $('#chip');
  const gd = $('#gameDir');
  if (gd) gd.textContent = st.gameDir || '';
  if (chip) {
    if (!st.gameDir) { chip.className = 'chip warn'; chip.textContent = T('status.noGame'); }
    else if (st.error) { chip.className = 'chip err'; chip.textContent = st.error; }
    else { chip.className = 'chip ok'; chip.textContent = st.state || T('status.loading'); }
  }
  const mt = $('#loadMods'), mtl = $('#modToggle');
  if (mt) { mt.checked = !!st.mods; mtl.classList.toggle('on', !!st.mods); }
  updateGate(st);
}

function wireTop() {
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

const CAT_ORDER = ['Tops', 'Pants', 'Helm', 'Mantle', 'Facewear', 'Underwear', 'Backpack'];
function fillCats() {
  const have = new Set(S.styles.map(s => s.c));
  const cats = CAT_ORDER.filter(c => have.has(c)).concat([...have].filter(c => !CAT_ORDER.includes(c)));
  const sel = $('#cat');
  sel.innerHTML = '';
  const all = el('option', null, T('cat.all')); all.value = 'all'; sel.appendChild(all);
  for (const c of cats) { const o = el('option', null, T('cat.' + c) || c); o.value = c; sel.appendChild(o); }
  sel.value = S.cat;
  sel.onchange = () => { S.cat = sel.value; renderList(); };
}

function fillGenders() {
  const sel = $('#gen');
  sel.innerHTML = '';
  for (const [v, k] of [['all', 'gender.all'], ['F', 'gender.F'], ['M', 'gender.M']]) {
    const o = el('option', null, T(k)); o.value = v; sel.appendChild(o);
  }
  sel.value = S.gen = 'all';
  sel.onchange = () => { S.gen = sel.value; renderList(); };
}

/* ---------------- 数据 ---------------- */
async function loadData(tries = 0) {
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

/* ---------------- 左栏列表 ---------------- */
function renderList() {
  const list = $('#list');
  list.innerHTML = '';
  // 假人模式：性别筛选强制跟随假人，界面上的下拉锁住并显示对应值
  const gsel = $('#gen');
  if (gsel) {
    if (mannequinActive() && S.mq.g) { gsel.value = S.mq.g; gsel.disabled = true; gsel.title = T('mq.genderLocked'); }
    else { gsel.disabled = false; gsel.title = ''; if (gsel.value !== S.gen) gsel.value = S.gen; }
  }
  const kw = S.q;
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
    row.appendChild(el('span', 'g', T('gender.' + s.g)));
    row.onclick = () => selectStyle(s);
    list.appendChild(row);
  }
  $('#count').textContent = T('list.count', { n });
  updateEditedMarks();
  if (!n) list.appendChild(el('div', 'empty', T('list.empty')));
}

function updateEditedMarks() {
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
  refreshJson();
  return edited.size;
}

// 只刷新差异 JSON 面板（其他页/掩码改动后同步）
function refreshJson() {
  const w = document.querySelector('.jsonwrap');
  if (!w || !S.cur) return;
  w.innerHTML = '';
  renderCurrentJson(w);
}

function selectStyle(s) {
  S.cur = s;
  S.orig = JSON.parse(JSON.stringify(s.p || {}));   // 原始值快照，用来标黄“有变动”
  const parts = Object.keys(s.p || {});
  S.part = parts[0] || null;
  renderList();
  renderEditor();
  // 假人模式下：选中什么就穿什么，槽位下拉同步
  if (mannequinActive()) {
    S.mq.slots[s.c] = s;
    syncSlotSelects();
  }
  loadMesh();
  updateEditedMarks();
}

/* ---------------- 中栏 ---------------- */
// 不再有“本类”，默认就是当前样式所属分类（上衣样式默认选中上衣）
const CAT_PFX = { Tops: 'tops', Pants: 'pants', Helm: 'helm', Mantle: 'mantle', Facewear: 'facewear', Underwear: 'underwear' };

const SCOPES = [
  ['ALL', 'filter.all'],
  ['tops', 'filter.tops'], ['pants', 'filter.pants'],
  ['tops:am', 'filter.topsAm'], ['tops:bd', 'filter.topsBd'], ['tops:bt', 'filter.topsBt'], ['tops:wb', 'filter.topsWb'],
  ['pants:lg', 'filter.pantsLg'], ['pants:wl', 'filter.pantsWl'],
  ['helm', 'filter.helm'], ['mantle', 'filter.mantle'], ['facewear', 'filter.facewear'], ['underwear', 'filter.underwear'],
];

function filterOf(part) {
  const cat = CAT_PFX[S.cur?.c] || 'ALL';
  const gen = S.cur?.g === 'M' ? 'M' : (S.cur?.g === 'F' ? 'F' : 'ALL');   // 默认跟当前样式同性别
  // 默认再落到具体部位（上装·手臂 / 下装·腿 …），单部位分类就用分类本身
  const scope = (part && part !== 'one' && cat !== 'ALL') ? cat + ':' + part : cat;
  let f = S.meshFilter[part];
  if (!f) f = S.meshFilter[part] = { scope, gen };
  if (f.scope === 'SELF') f.scope = cat;      // 老数据里存过“本类”，迁移成具体分类
  return f;
}
function saveFilters() {
  localStorage.setItem('mmMeshFilter', JSON.stringify(S.meshFilter));
}

function partLabel(k) { return T('part.' + k) || k.toUpperCase(); }

function renderEditor() {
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
    b.onclick = () => { S.part = k; renderEditor(); loadMesh(); };
    tabs.appendChild(b);
  }
  const bOther = el('button', S.part === 'other' ? 'on' : '', T('btn.other'));
  bOther.onclick = () => { S.part = 'other'; renderEditor(); };
  tabs.appendChild(bOther);
  box.appendChild(tabs);

  if (S.part === 'other') renderOther(box);
  else renderPart(box, S.part);

  // 顺序：差异 JSON 紧跟开关，操作条固定在底部
  const jw = el('div', 'jsonwrap');
  box.appendChild(jw);
  renderCurrentJson(jw);
  // 顶部固定：标题 + 部位切换；底部固定：操作条；中间滚动
  const bar = renderActionBar();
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
function hideWholePart() {
  const v = S.cur?.p?.[S.part];
  if (!v) return;
  v[0] = '0'; v[1] = '0'; v[2] = '0'; v[3] = '0';
  updateEditedMarks && updateEditedMarks();
  renderEditor();
  if (mannequinActive()) { renderMannequin(); }
  else { loadMesh(); }
}

function renderPart(box, k) {
  const s = S.cur;
  const v = s.p[k];

  // ---------- 四行字段（网格 / 材质 / 子网格 / 子材质）----------
  const f = el('div', 'efields');
  const FIELDS = [[T('field.mesh'), 0, true], [T('field.material'), 1, false],
                  [T('field.subMesh'), 2, true], [T('field.subMaterial'), 3, false]];
  for (const [label, idx, isMesh] of FIELDS) {
    const fd = el('div', 'field');

    // 材质行：标签上带「材质 N / 全命中 K」，筛选复选框挪到同一行右端
    let labText = label;
    if (!isMesh) {
      const mIdx = idx === 1 ? 0 : 2;
      const mn = S.id2name.get(Number(v[mIdx]) >>> 0) || '';
      let cands = mn ? S.matCand.get(mn) : null;
      if (mn && !cands) ensureMatCandidates(mn);
      const tot = cands && cands[0] ? cands[0].total : 0;
      const full = cands ? cands.filter(c => c.hit === c.total).length : 0;
      labText = label + ' ' + tot + '   ' + T('mat.fullHit') + ' ' + full;
    }
    const lab = el('label', isMesh ? null : 'labrow');
    lab.appendChild(el('span', null, labText));
    if (!isMesh) {
      const mini = el('span', 'mini');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = S.onlyFull;
      cb.onchange = () => { S.onlyFull = cb.checked; localStorage.setItem('mmFilterFull', cb.checked ? '1' : '0'); renderEditor(); };
      mini.appendChild(cb);
      mini.appendChild(el('span', null, T('mat.filterFull')));
      mini.title = T('mat.onlyFullTip');
      lab.appendChild(mini);
    }
    fd.appendChild(lab);
    const row = el('div', 'row');
    if (isMesh) {
      const flt = filterOf(k);
      const scopeSel = el('select', 'filt');
      scopeSel.title = T('filter.scopeTip');
      for (const [val, key] of SCOPES) scopeSel.appendChild(new Option(T(key), val));
      scopeSel.value = flt.scope;
      scopeSel.onchange = () => { flt.scope = scopeSel.value; saveFilters(); renderEditor(); };
      const genSel = el('select', 'filt');
      genSel.title = T('filter.genderTip');
      for (const [val, key] of [['ALL', 'gender.all'], ['F', 'gender.F'], ['M', 'gender.M']])
        genSel.appendChild(new Option(T(key), val));
      genSel.value = flt.gen;
      genSel.onchange = () => { flt.gen = genSel.value; saveFilters(); renderEditor(); };
      row.appendChild(scopeSel); row.appendChild(genSel);
    }
    const sel = el('select');
    sel.style.flex = '1';
    sel.appendChild(new Option(T('field.none'), ''));
    for (const n of (isMesh ? meshCandidates(k) : mdfCandidates(idx))) sel.appendChild(new Option(n, n));
    const curName = S.id2name.get(Number(v[idx]) >>> 0) || '';
    if (curName) {
      if (![...sel.options].some(o => o.value === curName)) sel.appendChild(new Option(curName + ' (current)', curName));
      sel.value = curName;
    }
    sel.onchange = async () => {
      v[idx] = sel.value ? String(S.name2id.get(sel.value) || 0) : '0';
      if (isMesh && sel.value) {
        const matIdx = idx + 1;
        const cand = await ensureMatCandidates(sel.value, false);
        const curMat = S.id2name.get(Number(v[matIdx]) >>> 0);
        if (!cand.some(c => c.mdf2 === curMat && c.hit === c.total)) {
          const best = pickMaterial(sel.value, cand);
          if (best) v[matIdx] = String(S.name2id.get(best.mdf2) || 0);
        }
      }
      const previewIdx = S.maskMode === 'main' ? 0 : 2;
      renderEditor();
      if (idx === previewIdx) loadMesh();
    };
    row.appendChild(sel);
    fd.appendChild(row);
    f.appendChild(fd);
  }
  box.appendChild(f);

  // ---------- 部位件：主件/子件 切换 + 单掩码 + 分组 ----------
  const gids = gidsOfMesh();
  const table = el('div', 'gtable');

  const segRow = el('div', 'gtrow');
  segRow.appendChild(el('span', 'c0', T('group.part')));
  const seg = el('div', 'seg');
  for (const mode of ['main', 'sub']) {
    const b = el('button', S.maskMode === mode ? 'on' : '', T(mode === 'main' ? 'mask.mainShort' : 'mask.subShort'));
    b.onclick = () => {
      if (S.maskMode !== mode) { S.maskMode = mode; loadMesh(); }
      renderEditor();
    };
    seg.appendChild(b);
  }
  segRow.appendChild(seg);

  // 主件模式下把子件网格一起显示出来
  const subLbl = el('label', 'mini');
  const subCb = el('input'); subCb.type = 'checkbox';
  subCb.checked = !!S.showSubMesh;
  subCb.onchange = () => { S.showSubMesh = subCb.checked; loadMesh(); };
  subLbl.appendChild(subCb);
  subLbl.appendChild(document.createTextNode(' ' + T('mask.showSub')));
  subLbl.style.marginLeft = '10px';
  segRow.appendChild(subLbl);
  table.appendChild(segRow);

  const mrow = el('div', 'gtrow');
  mrow.appendChild(el('span', 'c0 dim', T('group.mask')));
  const mcell = el('div', 'cell wide');
  const val = maskOf(S.maskMode);
  const inp = el('input'); inp.type = 'text'; inp.className = 'midx';
  inp.value = val == null ? '' : maskDecU(val);
  inp.placeholder = T('mask.unknown');
  const hx = el('span', 'hex', maskHex(val));
  inp.oninput = () => {
    const nm = toU64(inp.value);
    if (nm == null && inp.value.trim() !== '') { hx.textContent = T('mask.bad'); return; }
    setMaskOf(S.maskMode, nm || 0n);
    hx.textContent = maskHex(nm || 0n);
    applyMask(); syncRows(); renderList();
  };
  mcell.append(inp, hx);
  mrow.appendChild(mcell);
  table.appendChild(mrow);

  const brow = el('div', 'gtrow');
  brow.appendChild(el('span', 'c0 dim', T('group.group')));
  const bcell = el('div', 'cell btns');
  const on = el('button', null, T('btn.allOn')); on.onclick = () => setAllBits(S.maskMode, true);
  const off = el('button', null, T('btn.allOff')); off.onclick = () => setAllBits(S.maskMode, false);
  const def = el('button', null, T('btn.default')); def.onclick = () => resetMask(S.maskMode);
  // 隐藏整件：把这个部位的网格/材质（含子件）全部清 0，模型上就不显示这件了
  const whole = el('button', 'danger', T('btn.hidePart'));
  whole.title = T('btn.hidePartTip');
  whole.onclick = () => hideWholePart();
  bcell.append(on, off, def, whole);
  brow.appendChild(bcell);
  table.appendChild(brow);

  const glist = el('div', 'glist');
  // 假人模式下预览不进 loadMesh，这里保证编辑用的网格跟着“部位/主件子件”切
  if (mannequinActive()) setTimeout(ensurePartMeshForEditor, 0);
  if (!gids.length) {
    let tip = T('viewer.loading');
    if (S.meshMissing === 'sub') tip = T('viewer.noSub');      // 子件没设网格
    else if (S.meshMissing === 'none') tip = T('viewer.none');  // 主件没设网格
    else if (S.mesh) tip = T('viewer.none');
    else if (mannequinActive()) tip = T('mq.editingTip');
    glist.appendChild(el('div', 'empty', tip));
  }
  for (const gid of gids) {
    const row = el('div', 'gtrow gitem');
    row.dataset.gid = gid;
    const cell = el('div', 'cell left');
    const cb = el('input'); cb.type = 'checkbox'; cb.dataset.mode = S.maskMode;
    cb.checked = bitSet(S.maskMode, gid);
    cb.onchange = () => { toggleBit(S.maskMode, gid, cb.checked); syncInputs(); applyMask(); renderList(); };
    cell.appendChild(cb);
    const sw = el('span', 'sw');
    sw.style.background = '#' + S.palette[gid % S.palette.length].toString(16).padStart(6, '0');
    cell.appendChild(sw);
    cell.appendChild(el('span', 'gno', 'G' + gid));
    cell.appendChild(el('span', 'nm', flagNameOf(gid) || ''));
    cell.appendChild(el('span', 'v', maskHex(bitOf(gid)).replace(/^0x0+/, '0x')));
    row.appendChild(cell);
    paintRow(row, gid);
    row.onmouseenter = () => highlightGid(gid, true);
    row.onmouseleave = () => highlightGid(gid, false);
    // 整行可点：点名称/色块/位值都能切换勾选
    row.classList.add('clk');
    row.onclick = e => {
      if (e.target === cb || e.target.closest('input')) return;   // 复选框自己会触发 change
      cb.checked = !cb.checked;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    };
    glist.appendChild(row);
  }
  // 主件 + 显示子件：子件的分组也要能看到（只读，避免和主件掩码混淆）
  if (S.maskMode === 'main' && S.showSubMesh && S.subMesh && S.subMesh !== S.mesh) {
    const subGids = [...new Set(S.subMesh.groups.map(g => g.gid))].sort((a, b) => a - b);
    if (subGids.length) {
      const sh = el('div', 'gtrow gitem subhead');
      sh.appendChild(el('span', 'nm dim', T('mask.subGroups')));
      glist.appendChild(sh);
      for (const gid of subGids) {
        const row = el('div', 'gtrow gitem sub');
        row.dataset.gid = gid;
        row.dataset.sub = '1';
        const cell = el('div', 'cell left');
        const cb = el('input'); cb.type = 'checkbox'; cb.disabled = true;
        cb.checked = bitSet('sub', gid);
        cell.appendChild(cb);
        const sw = el('span', 'sw');
        sw.style.background = '#' + S.palette[gid % S.palette.length].toString(16).padStart(6, '0');
        cell.appendChild(sw);
        cell.appendChild(el('span', 'gno', 'G' + gid));
        cell.appendChild(el('span', 'nm', flagNameOf(gid) || ''));
        cell.appendChild(el('span', 'v', maskHex(bitOf(gid)).replace(/^0x0+/, '0x')));
        row.appendChild(cell);
        paintRow(row, gid, .06);
        glist.appendChild(row);
      }
    }
  }
  table.appendChild(glist);
  box.appendChild(table);

  // ---------- 开关：布料 / 骨骼链 / 毛皮（带伴随文件计数）----------
  const bottom = el('div', 'ebottom');
  const meshName = S.id2name.get(Number(v[0]) >>> 0) || '';
  const info = S.deps.get(meshName);
  if (meshName) ensureDeps(meshName);
  const mark = {
    cloth: info && info.clsp ? String(info.clsp.presets) : '0',
    chain: info && info.chain ? String(info.chain.groups) : '0',
    fur: '0'
  };

  const bar = el('div', 'warnrow');
  if (Number(v[7] || 0) === 1 && info && info.clsp == null) bar.appendChild(el('span', 'warn', T('dep.clothWarn')));
  const alignBtn = el('button', null, T('dep.align'));
  alignBtn.title = T('dep.alignTip');
  alignBtn.onclick = () => {
    const comp = S.meshComp.get(meshName);
    if (!comp) return;
    v[7] = comp.clsp ? '1' : '0';
    if (comp.chain) v[6] = '1';
    renderEditor();
  };
  const resetBtn = el('button', null, T('dep.reset'));
  resetBtn.title = T('dep.resetTip');
  resetBtn.onclick = () => { const o = S.orig && S.orig[k]; if (o) for (let i = 6; i < 12; i++) v[i] = o[i]; renderEditor(); };
  bar.appendChild(alignBtn); bar.appendChild(resetBtn);

  const sw = el('div', 'switches');
  const SW = [[7, 'switch.cloth', 'cloth'], [6, 'switch.chain', 'chain'], [8, 'switch.fur', 'fur'],
              [10, 'switch.subCloth', 'cloth'], [9, 'switch.subChain', 'chain'], [11, 'switch.subFur', 'fur']];
  const orig = S.orig && S.orig[k];
  for (const [i, key, mk] of SW) {
    const lb = el('label');
    const cb = el('input'); cb.type = 'checkbox';
    cb.checked = !!Number(v[i] || 0);
    cb.onchange = () => { v[i] = cb.checked ? '1' : '0'; renderEditor(); };
    if (orig && String(orig[i]) !== String(v[i])) lb.classList.add('chg');
    lb.appendChild(cb);
    lb.appendChild(el('span', null, T(key) + (mark[mk] ? ' ' + mark[mk] : '')));
    sw.appendChild(lb);
  }
  bottom.appendChild(sw);
  bottom.appendChild(bar);
  box.appendChild(bottom);
}

function renderOther(box) {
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

const isMaskField = k => /(HideParts|PartsKeep|PartsEnable|Disp|Control)$/.test(k);

function otherField(key, xs) {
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

// 位表有就用表里的组（带名字），没有就退化成 0..31
function groupsOf(flagTable) {
  const arr = flagTable ? S.flags[flagTable] : null;
  if (arr && arr.length) {
    const out = [];
    for (const [name, v] of arr) {
      if (name === 'ALL') continue;
      const m = toU64(v);
      if (m == null || m === 0n) continue;
      const bit = Number(BigInt.asUintN(64, m).toString(2).length) - 1;
      out.push({ bit, name });
    }
    if (out.length) return out.sort((a, b) => a.bit - b.bit);
  }
  return Array.from({ length: 32 }, (_, i) => ({ bit: i, name: '' }));
}

// 把掩码拆成“组 2, 3, 4”，有名字表就带名字
function bitNames(mask, flagTable) {
  if (mask == null) return '';
  const arr = flagTable ? S.flags[flagTable] : null;
  const out = [];
  for (let i = 0; i < 64; i++) {
    if ((mask & (1n << BigInt(i))) === 0n) continue;
    let nm = '';
    if (arr) {
      const hit = arr.find(([n, v]) => toU64(v) === (1n << BigInt(i)) && n !== 'ALL');
      if (hit) nm = hit[0];
    }
    out.push(nm ? (i + ' ' + nm) : String(i));
  }
  return out.length ? T('other.groups') + ' ' + out.join(', ') : T('other.noneSet');
}

/* ---------------- 部位件行 ---------------- */
async function ensurePartMeshForEditor() {
  const v = S.cur?.p?.[S.part];
  if (!v) return;
  const idx = S.maskMode === 'sub' ? 2 : 0;
  let name = S.id2name.get(Number(v[idx]) >>> 0);
  if (!name && S.maskMode !== 'sub') name = S.id2name.get(Number(v[0]) >>> 0);
  if (!name) {                                  // 子件没设网格 → 中栏显示「无」
    S.mesh = null; S.meshName = null;
    S.meshMissing = S.maskMode === 'sub' ? 'sub' : 'none';
    renderEditor();
    return;
  }
  if (S.mesh && S.meshName === name) return;    // 已经是这个网格就不重复拉
  const d = await fetchMeshData(name);
  if (d) { S.mesh = d; S.meshName = name; renderEditor(); }
}


/* 分组行底色：按调色板给一层淡色，悬停高亮时同一色系加深 */
function paintRow(row, gid, baseAlpha = .10) {
  const c = S.palette[gid % S.palette.length];
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  row.style.setProperty('--gb', `rgba(${r},${g},${b},${baseAlpha})`);
  row.style.setProperty('--gh', `rgba(${r},${g},${b},0.45)`);
  row.style.setProperty('--ge', `rgb(${r},${g},${b})`);
}

function gidsOfMesh() {
  if (!S.mesh) return [];
  return [...new Set(S.mesh.groups.map(g => g.gid))].sort((a, b) => a - b);
}

function flagNameOf(gid) {
  // 位表里有名字就用名字，否则 G{n}
  const tableName = { am: 'TopsAmPartFlags', bd: 'TopsBdPartFlags', bt: 'TopsBtPartFlags', wb: 'TopsWbPartFlags',
                      lg: 'PantsLgPartFlags', wl: 'PantsWlPartFlags' }[S.part];
  const arr = S.flags[tableName];
  if (!arr) return '';
  const hit = arr.find(([n, v]) => toU64(v) === bitOf(gid) && n !== 'ALL');
  return hit ? hit[0] : '';
}

function renderRows(plist) {
  plist.innerHTML = '';
  const gids = gidsOfMesh();
  if (!gids.length) {
    plist.appendChild(el('div', 'empty', S.mesh ? T('viewer.none') : T('viewer.loading')));
    return;
  }
  plist.appendChild(el('div', 'pcount', T('viewer.groups') + ' ' + gids.length + ' · ' + T('viewer.hoverTip')));
  for (const gid of gids) {
    const row = el('div', 'prow');
    row.dataset.gid = gid;
    const cb = el('input'); cb.type = 'checkbox';
    const sw = el('span', 'sw');
    sw.style.background = '#' + S.palette[gid % S.palette.length].toString(16).padStart(6, '0');
    const nm = flagNameOf(gid) || ('G' + gid);
    row.appendChild(cb);
    row.appendChild(sw);
    row.appendChild(el('span', 'gno', 'G' + gid));
    row.appendChild(el('span', 'nm', nm));
    row.appendChild(el('span', 'v', maskHex(bitOf(gid))));
    row.addEventListener('mouseenter', () => highlightGid(gid, true));
    row.addEventListener('mouseleave', () => highlightGid(gid, false));
    cb.onchange = () => { toggleBit(gid, cb.checked); syncMaskInputs(); applyMask(); };
    row.onclick = e => { if (e.target !== cb) { cb.checked = !cb.checked; cb.onchange(); } };
    plist.appendChild(row);
  }
  syncRows();
}

function syncRows() {
  const m = maskOf(S.maskMode);
  for (const row of document.querySelectorAll('.gitem')) {
    const gid = Number(row.dataset.gid);
    const cb = row.querySelector('input[type=checkbox]');
    if (cb) {
      cb.dataset.mode = S.maskMode;
      cb.checked = m == null ? false : (m & bitOf(gid)) !== 0n;
    }
  }
  applyMask();
}

function syncInputs() {
  const inp = document.querySelector('#editor .gtable .midx');
  const m = maskOf(S.maskMode);
  if (inp) {
    inp.value = m == null ? '' : maskDecU(m);
    const hx = inp.nextElementSibling;
    if (hx) hx.textContent = maskHex(m);
  }
}

function syncMaskInputs() {
  const row = $('#plist');
  if (!row) return;
  const inp = document.querySelector('#editor .row input[type=text]');
  const hexEl = inp?.nextElementSibling;
  const m = currentMask();
  if (inp) inp.value = maskDec(m);
  if (hexEl) hexEl.textContent = maskHex(m);
}

/* ---------------- 掩码读写 ---------------- */
function maskIdx() { return S.maskMode === 'main' ? 4 : 5; }
function maskIdxOf(mode) { return mode === 'sub' ? 5 : 4; }

function maskOf(mode) {
  if (!S.cur || !S.part || S.part === 'other') return null;
  const arr = S.cur.p[S.part];
  if (!arr) return null;
  return toU64(arr[maskIdxOf(mode)]);
}
function setMaskOf(mode, m) {
  if (!S.cur || !S.part || S.part === 'other') return;
  const arr = S.cur.p[S.part];
  if (!arr) return;
  arr[maskIdxOf(mode)] = BigInt.asIntN(64, m).toString();
}
function currentMask() { return maskOf(S.maskMode); }
function setMaskValue(m) { setMaskOf(S.maskMode, m); }

function bitSet(mode, gid) {
  const m = maskOf(mode);
  return m != null && (m & bitOf(gid)) !== 0n;
}
function toggleBit(mode, gid, on) {
  let m = maskOf(mode) ?? 0n;
  m = on ? (m | bitOf(gid)) : (m & ~bitOf(gid));
  setMaskOf(mode, m & MASK64);
}
function setAllBits(mode, on) {
  let m = maskOf(mode) ?? 0n;
  for (const gid of gidsOfMesh()) m = on ? (m | bitOf(gid)) : (m & ~bitOf(gid));
  setMaskOf(mode, m & MASK64);
  syncInputs(); syncRows(); renderList();
}
function resetMask(mode) {
  const o = S.orig && S.orig[S.part];
  if (!o) return;
  setMaskOf(mode, toU64(o[maskIdxOf(mode)]) ?? 0n);
  syncInputs(); syncRows(); renderList();
}

/* ---------------- 3D ---------------- */
let renderer, scene, camera, root, raycaster, ndc, az = .5, elv = .12, dist = 3.2, dragging = false, lx = 0, ly = 0;

function initViewer() {
  const cv = $('#cv'), wrap = $('#cvWrap');
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14161a);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x22262e, 0.55));
  const d1 = new THREE.DirectionalLight(0xffffff, 1.35); d1.position.set(.8, 1.4, 1.2); scene.add(d1);
  const d2 = new THREE.DirectionalLight(0x9ab4ff, 0.45); d2.position.set(-1.2, -.3, -.8); scene.add(d2);
  // 诊断：WebView2 的压缩贴图扩展（BC7=BPTC / BC5=RGTC / BC1=S3TC）
  try {
    const gl = renderer.getContext();
    S.caps = {
      webgl2: renderer.capabilities.isWebGL2,
      bptc: !!gl.getExtension('EXT_texture_compression_bptc'),
      rgtc: !!gl.getExtension('EXT_texture_compression_rgtc'),
      s3tc: !!gl.getExtension('WEBGL_compressed_texture_s3tc'),
    };
    console.log('caps', JSON.stringify(S.caps));
  } catch (e) { S.caps = { err: String(e) }; }

  camera = new THREE.PerspectiveCamera(40, 1, .01, 100);
  root = new THREE.Group(); scene.add(root);
  raycaster = new THREE.Raycaster();
  ndc = new THREE.Vector2();

  cv.addEventListener('contextmenu', e => e.preventDefault());
  // 左键旋转，右键/中键平移
  cv.addEventListener('mousedown', e => {
    if (e.button === 0) dragging = 'rot';
    else if (e.button === 2 || e.button === 1) dragging = 'pan';
    else return;
    e.preventDefault();
    lx = e.clientX; ly = e.clientY;
  });
  addEventListener('mouseup', () => { dragging = null; });
  cv.addEventListener('mousemove', e => {
    if (dragging === 'rot') {
      az -= (e.clientX - lx) * .01;
      elv = Math.max(-1.3, Math.min(1.3, elv + (e.clientY - ly) * .01));
      lx = e.clientX; ly = e.clientY; updateCamera();
      return;
    }
    if (dragging === 'pan') {
      // 按当前视角的右/上方向平移目标点
      const k = dist * .0016;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
      pan.copy(pan).addScaledVector(right, -(e.clientX - lx) * k).addScaledVector(up, (e.clientY - ly) * k);
      lx = e.clientX; ly = e.clientY; updateCamera();
      return;
    }
    const gid = pickGid(e);
    if (gid !== S.hoverGid) {
      if (S.hoverGid != null) highlightGid(S.hoverGid, false);
      S.hoverGid = gid;
      if (gid != null) highlightGid(gid, true);
    }
  });
  cv.addEventListener('mouseleave', () => {
    if (S.hoverGid != null) { highlightGid(S.hoverGid, false); S.hoverGid = null; }
  });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    S.userZoom = true;
    dist = Math.max(.6, Math.min(8, dist * (e.deltaY > 0 ? 1.1 : .9)));
    updateCamera();
  }, { passive: false });

  addEventListener('resize', resizeViewer);
  new ResizeObserver(resizeViewer).observe(wrap);
  resizeViewer();
  (function loop() { requestAnimationFrame(loop); renderer.render(scene, camera); })();
}

function resizeViewer() {
  const wrap = $('#cvWrap');
  const w = wrap.clientWidth, h = wrap.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!S.userZoom) fitDistance();   // 用户自己缩放过就别抢镜头
  updateCamera();
}

/* 按包围球 + 视角/宽高比算距离，保证四周都留边 */
function fitDistance() {
  if (!S.fitRadius) { dist = 2; return; }
  const vFov = camera.fov * Math.PI / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(camera.aspect, 0.0001));
  dist = S.fitRadius / Math.sin(Math.min(vFov, hFov) / 2) * 1.12;
}

const pan = new THREE.Vector3();
function updateCamera() {
  camera.position.set(Math.cos(elv) * Math.sin(az) * dist, Math.sin(elv) * dist, Math.cos(elv) * Math.cos(az) * dist).add(pan);
  camera.lookAt(pan);
}

function clearScene() {
  for (const child of [...root.children]) { root.remove(child); child.geometry?.dispose(); child.material?.dispose(); }
  S.groups.clear();
  S.hoverGid = null;
  S.userZoom = false;        // 换场景要重新取景，别沿用上一次的缩放
  pan.set(0, 0, 0);          // 复位右键平移
}

async function loadMesh() {
  if (mannequinActive()) { $('#vmsg').textContent = ''; renderMannequin(); return; }
  const v = S.cur?.p?.[S.part];
  if (!v || S.part === 'other') {
    clearScene(); $('#vstats').textContent = '';
    $('#vmsg').textContent = S.caps ? ('BC7:' + (S.caps.bptc ? 'Y' : 'N') + '  BC5:' + (S.caps.rgtc ? 'Y' : 'N')
      + '  BC1:' + (S.caps.s3tc ? 'Y' : 'N') + '  WebGL2:' + (S.caps.webgl2 ? 'Y' : 'N')) : '';
    return;
  }
  const meshIdx = S.maskMode === 'main' ? 0 : 2;
  const name = S.id2name.get(Number(v[meshIdx]) >>> 0);
  S.meshFallback = false;
  S.meshMissing = null;
  if (!name) {                      // 子件没设网格 → 预览清空
    clearScene();
    S.mesh = null;
    S.meshMissing = S.maskMode === 'sub' ? 'sub' : 'none';   // 让中栏显示「无」而不是「正在读取」
    $('#vmsg').textContent = T(S.maskMode === 'sub' ? 'viewer.noSub' : 'viewer.none');
    $('#vstats').textContent = '';
    if ($('#plist')) renderRows($('#plist')); else renderEditor();
    return;
  }
  $('#vmsg').textContent = T('viewer.loading');
  const data = await fetch('/api/mesh?name=' + encodeURIComponent(name)).then(r => r.json()).catch(e => ({ error: 'generic', detail: e.message }));
  if (data.error) {
    clearScene();
    $('#vmsg').textContent = T('err.' + data.error, { name });
    return;
  }
  S.mesh = data;
  S.meshName = name;
  S.meshMissing = null;
  S.subMesh = null;
  buildGeometry(data);
  // 主件模式：可选把子件网格一起画出来
  if (S.maskMode === 'main' && S.showSubMesh) {
    const subName = S.id2name.get(Number(v[2]) >>> 0);
    if (subName) {
      const sd = await fetch('/api/mesh?name=' + encodeURIComponent(subName)).then(r => r.json()).catch(() => null);
      if (sd && !sd.error) {
        S.subMesh = sd;
        buildGeometry(sd, true);
        // 追加进来的子件网格单独套子材质的贴图
        const subSkin = S.id2name.get(Number(v[3]) >>> 0);
        if (subSkin) applyTextures(sd, subSkin);
      }
    }
  }
  ensureMatCandidates(name);
  $('#vmsg').textContent = S.meshFallback ? T('viewer.fallback') : '';
  const verts = data.groups.reduce((a, g) => a + g.v.length / 3, 0);
  const tris = data.groups.reduce((a, g) => a + g.i.length / 3, 0);
  $('#vstats').textContent = T('viewer.stats', { g: new Set(data.groups.map(g => g.gid)).size, v: verts, t: tris }) + '  · tex ' + S.texCache.size;
  if ($('#plist')) renderRows($('#plist'));
  else renderEditor();
}

async function ensureDeps(meshName) {
  if (!meshName || S.deps.has(meshName)) return S.deps.get(meshName);
  try {
    const r = await fetch('/api/deps?mesh=' + encodeURIComponent(meshName)).then(x => x.json());
    if (r && !r.error) { S.deps.set(meshName, r); if (S.cur) renderEditor(); return r; }
  } catch { /* 忽略 */ }
  return null;
}

async function ensureMatCandidates(meshName, rerender = true) {
  if (S.matCand.has(meshName)) return S.matCand.get(meshName);
  try {
    const r = await fetch('/api/materials?mesh=' + encodeURIComponent(meshName)).then(x => x.json());
    if (r && !r.error) {
      S.matCand.set(meshName, r.candidates || []);
      if (r.companions) S.meshComp.set(meshName, r.companions);
      if (rerender && S.cur) renderEditor();     // 候选到位后刷新下拉
      return S.matCand.get(meshName);
    }
  } catch { /* 忽略 */ }
  return [];
}

/// 换网格后自动挑材质：优先全命中 → 同前缀 → 同性别 → 样式号最接近
function pickMaterial(meshName, cand) {
  if (!cand || !cand.length) return null;
  const full = cand.filter(c => c.hit === c.total);
  const pool = full.length ? full : cand;
  const base = meshName.replace(/_(am|bd|bt|wb|lg|wl)?_?([fm])$/, '');
  const gen = (meshName.match(/_([fm])$/) || [])[1] || '';
  const score = c => {
    let s = 0;
    if (c.mdf2 === meshName) s += 100;
    if (c.mdf2.startsWith(base)) s += 20;
    if (gen && c.mdf2.endsWith('_' + gen)) s += 10;
    if (c.mdf2.endsWith('_' + (gen === 'f' ? 'm' : 'f'))) s -= 2;
    return s;
  };
  return pool.slice().sort((a, b) => score(b) - score(a) || a.mdf2.localeCompare(b.mdf2))[0];
}

function buildGeometry(data, append = false) {
  if (!append) clearScene();
  const bbox = new THREE.Box3();
  data.groups.forEach(g => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.v, 3));
    geo.setIndex(g.i);
    if (g.n && g.n.length === g.v.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    else geo.computeVertexNormals();
    if (g.t && g.t.length === (g.v.length / 3) * 2) geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.t, 2));
    const color = S.palette[g.gid % S.palette.length];
    const mat = new THREE.MeshStandardMaterial({
      color, metalness: .12, roughness: .62, side: THREE.DoubleSide, flatShading: false,
      emissive: new THREE.Color(0x000000),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.gid = g.gid;
    mesh.userData.matIdx = g.mat;
    mesh.userData.sub = append;      // 子件网格：不参与鼠标拾取
    root.add(mesh);
    bbox.expandByObject(mesh);
    if (!append) {                 // 子件网格不进高亮表，鼠标划子件不该点亮
      if (!S.groups.has(g.gid)) S.groups.set(g.gid, []);
      S.groups.get(g.gid).push(mesh);
    }
  });

  if (append) return;    // 追加子件网格：沿用主件的居中/取景，别重算

  // 居中 + 相机适配：用分位数 bbox，避免个别离群顶点把整个模型缩成一点
  const box = robustBox(data.groups);
  const c = box.getCenter(new THREE.Vector3());
  root.position.copy(c).negate();   // 绝对赋值：多次载入不会累积偏移
  const size = box.getSize(new THREE.Vector3());
  S.fitRadius = Math.max(size.length() / 2, 1e-3);
  pan.set(0, 0, 0);
  fitDistance();
  updateCamera();
  applyMask();
  if (S.showTex) applyTextures(data);   // 贴图异步加载，失败就保持分组色块
}

/* 2%~98% 分位数的包围盒（离群点不参与取景） */
function robustBox(groups) {
  const xs = [], ys = [], zs = [];
  for (const g of groups) {
    for (let i = 0; i < g.v.length; i += 3) {
      xs.push(g.v[i]); ys.push(g.v[i + 1]); zs.push(g.v[i + 2]);
    }
  }
  if (!xs.length) return new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const q = (arr, p) => {
    arr.sort((a, b) => a - b);
    return arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))];
  };
  const lo = new THREE.Vector3(q(xs, .02), q(ys, .02), q(zs, .02));
  const hi = new THREE.Vector3(q(xs, .98), q(ys, .98), q(zs, .98));
  if (hi.x <= lo.x) hi.x = lo.x + 1e-3;
  if (hi.y <= lo.y) hi.y = lo.y + 1e-3;
  if (hi.z <= lo.z) hi.z = lo.z + 1e-3;
  return new THREE.Box3(lo, hi);
}

function applyMask() {
  if (mannequinActive()) { refreshMannequinVisibility(); return; }
  const m = currentMask();
  const on = m == null ? null : m;
  for (const [gid, meshes] of S.groups) {
    const vis = on == null ? true : (on & bitOf(gid)) !== 0n;
    for (const mesh of meshes) mesh.visible = vis;
  }
}

function highlightGid(gid, on) {
  let meshes = S.groups.get(gid) || [];
  // 假人场景：同 gid 可能挂着多件装备，优先点亮当前样式/部件的那几块
  if (meshes.length > 1 && S.cur) {
    const cur = S.cur.s;
    const own = meshes.filter(m => m.userData.style === cur || (!m.userData.style && m.userData.tag));
    if (own.length) meshes = own;
  }
  if (!meshes.length) return;
  for (const mesh of meshes) {
    const m = mesh.material;
    if (!m?.emissive) continue;
    if (on) {
      // 记住原自发光（皮肤/头发本身带底色自发光），高亮用混色而不是直接覆盖
      if (!mesh.userData.hlSaved) {
        mesh.userData.hlSaved = { hex: m.emissive.getHex(), intensity: m.emissiveIntensity };
      }
      m.emissive.setHex(mesh.userData.hlSaved.hex).lerp(new THREE.Color(0x6fa8ff), .55);
      m.emissiveIntensity = 1;
      m.needsUpdate = true;
    } else {
      const sv = mesh.userData.hlSaved;
      m.emissive.setHex(sv ? sv.hex : 0x000000);
      m.emissiveIntensity = sv ? sv.intensity : 1;
      mesh.userData.hlSaved = null;
      m.needsUpdate = true;
    }
  }
  for (const sel of ['.prow[data-gid="' + gid + '"]', '.gitem[data-gid="' + gid + '"]']) {
    const row = document.querySelector(sel);
    if (!row) continue;
    row.classList.toggle('hl', on);
    if (on) row.scrollIntoView({ block: 'nearest' });
  }
}

function pickGid(ev) {
  const cv = $('#cv');
  const r = cv.getBoundingClientRect();
  ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
  ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(root.children, false);
  for (const h of hits) { if (h.object.userData.sub) continue; if (h.object.userData.gid != null) return h.object.userData.gid; }
  return null;
}

/* ---------------- 候选列表 ---------------- */
function meshCandidates(part) {
  const flt = filterOf(part);
  const catPfx = CAT_PFX[S.cur?.c] || 'tops';
  const scope = flt.scope || catPfx;

  let catPfxFilter = null, partFilter = null;
  if (scope === 'SELF') catPfxFilter = catPfx;
  else if (scope === 'ALL') { /* 全部 */ }
  else if (scope.includes(':')) { const [c, p] = scope.split(':'); catPfxFilter = c; partFilter = p; }
  else catPfxFilter = scope;

  const out = [];
  for (const [name] of S.name2id) {
    const m = name.match(/^([a-z]+)_(\d+)(?:_(am|bd|bt|wb|lg|wl))?_([fm])$/);
    if (!m) continue;
    if (flt.gen !== 'ALL' && m[4] !== flt.gen.toLowerCase()) continue;
    if (catPfxFilter && m[1] !== catPfxFilter) continue;
    if (partFilter && m[3] !== partFilter) continue;
    out.push(name);
  }
  return out.sort((a, b) => {
    const na = Number((a.match(/_(\d+)_/) || [])[1] || 9999);
    const nb = Number((b.match(/_(\d+)_/) || [])[1] || 9999);
    return na - nb || a.localeCompare(b);
  });
}

function mdfCandidates(idx) {
  const v = S.cur?.p?.[S.part];
  const meshIdx = (idx === 3) ? 2 : 0;
  const mesh = S.id2name.get(Number(v?.[meshIdx] || 0) >>> 0);
  if (!mesh) return [];

  // 1) 真实反查：网格的材质名被哪些 mdf2 覆盖
  const cand = S.matCand.get(mesh);
  if (cand && cand.length) {
    const full = S.onlyFull ? cand.filter(c => c.hit === c.total) : cand;
    return (full.length ? full : cand).map(c => c.mdf2);
  }

  // 2) 索引还没回来时，退化成同名/同前缀
  const base = mesh.replace(/_(am|bd|bt|wb|lg|wl)_([fm])$/, '');
  const out = [];
  for (const [name] of S.name2id) {
    if (!/^([a-z]+)_\d+/.test(name)) continue;
    if (base && name.startsWith(base)) out.push(name);
  }
  out.sort();
  return out.slice(0, 200);
}


/* ================= 贴图：DDS（BC1/BC5/BC7）直接用 WebGL 压缩格式上传 ================= */

const DXGI = {
  71: ['DXT1', 8], 72: ['DXT1', 8],
  74: ['DXT3', 16], 75: ['DXT3', 16],
  77: ['DXT5', 16], 78: ['DXT5', 16],
  80: ['RGTC1', 8],
  83: ['RGTC2', 16],
  98: ['BPTC', 16], 99: ['BPTC', 16],
};

function parseDDS(buffer) {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x20534444) throw new Error('not a DDS');
  const height = dv.getUint32(12, true);
  const width = dv.getUint32(16, true);
  const mipCount = Math.max(1, dv.getUint32(28, true));
  const fourCC = String.fromCharCode(dv.getUint8(84), dv.getUint8(85), dv.getUint8(86), dv.getUint8(87));
  let dxgi = 0, offset = 128;
  if (fourCC === 'DX10') { dxgi = dv.getUint32(128, true); offset = 148; }

  const fmt = DXGI[dxgi];
  if (!fmt) throw new Error('unsupported DXGI ' + dxgi);
  const [kind, blockBytes] = fmt;

  const mips = [];
  let w = width, h = height, off = offset;
  for (let i = 0; i < mipCount; i++) {
    const bw = Math.max(1, Math.ceil(w / 4));
    const bh = Math.max(1, Math.ceil(h / 4));
    const size = bw * bh * blockBytes;
    if (off + size > buffer.byteLength) break;
    mips.push({ data: new Uint8Array(buffer, off, size), width: w, height: h });
    off += size;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  return { width, height, mips, kind };
}

const THREE_FMT = {
  DXT1: () => THREE.RGB_S3TC_DXT1_Format,
  DXT3: () => THREE.RGBA_S3TC_DXT3_Format,
  DXT5: () => THREE.RGBA_S3TC_DXT5_Format,
  RGTC1: () => THREE.RED_RGTC1_Format,
  RGTC2: () => THREE.RED_GREEN_RGTC2_Format,
  BPTC: () => THREE.RGBA_BPTC_Format,
};

async function loadTex(texPath, isColor) {
  const name = texPath.split('/').pop().replace(/\.tex\..*$/, '').replace(/\.tex$/i, '').toLowerCase();
  const key = name + (isColor ? '|c' : '|n');
  if (S.texCache.has(key)) return S.texCache.get(key);

  const p = (async () => {
    try {
      const r = await fetch('/api/tex?name=' + encodeURIComponent(name) + '&mips=3&path=' + encodeURIComponent(texPath));
      if (!r.ok) return null;
      const buf = await r.arrayBuffer();
      const dds = parseDDS(buf);
      const fmt = THREE_FMT[dds.kind]();
      if (fmt == null) return null;
      const tex = new THREE.CompressedTexture(dds.mips, dds.width, dds.height, fmt, THREE.UnsignedByteType);
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.flipY = false;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    } catch (e) {
      return null;
    }
  })();
  S.texCache.set(key, p);
  return p;
}

async function getMdf(mdfName) {
  if (S.mdfCache.has(mdfName)) return S.mdfCache.get(mdfName);
  const p = (async () => {
    try {
      const r = await fetch('/api/mdf?name=' + encodeURIComponent(mdfName)).then(x => x.json());
      if (r.error) return null;
          const byName = new Map((r.materials || []).map(m => [m.name, m]));
      return byName;
    } catch { return null; }
  })();
  S.mdfCache.set(mdfName, p);
  return p;
}

const isNullTexPath = p => !p || /NullWhite|NullBlack|NullNormal/i.test(p);

async function applyTextures(meshData, skinOverride = null) {
  const v = S.cur?.p?.[S.part];
  if (!v || !meshData?.materials) return;
  // 子件模式要用“子材质”(索引 3)，否则拿主材质去套子网格的材质名 → 全不命中，渲染成素色
  const skinIdx = S.maskMode === 'sub' ? 3 : 1;
  const skinName = skinOverride || S.id2name.get(Number(v[skinIdx]) >>> 0);
  if (!skinName) return;

  const byName = await getMdf(skinName);
  if (!byName) return;

  let pending = [];
  for (const mesh of root.children) {
    const matName = meshData.materials[mesh.userData.matIdx];
    const m = byName.get(matName);
    if (!m) continue;

    const albd = (m.textures || []).find(t => t.type === 'BaseDielectricMap');
    const nrmr = (m.textures || []).find(t => t.type === 'NormalRoughnessMap');
    const mskm = (m.textures || []).find(t => t.type === 'MaskMap');

    if (albd) pending.push(loadTex(albd.path, true).then(t => {
      if (!t || !mesh.material) return;
      mesh.material.map = t;
      mesh.material.color.set(0xffffff);
      mesh.material.metalness = 0.0;
      mesh.material.roughness = 0.85;
      mesh.material.needsUpdate = true;
    }));
    if (nrmr && !isNullTexPath(nrmr.path)) pending.push(loadTex(nrmr.path, false).then(t => {
      if (!t || !mesh.material) return;
      mesh.material.normalMap = t;
      // RE Engine 的 NRMR：RG=法线XY，B=粗糙度（A 常见是 AO）。three 的 roughnessMap 只读 G，
      // 所以先只当法线用，粗糙度交给 MaskMap/默认值，避免把法线通道当粗糙度用。
      mesh.material.normalScale = new THREE.Vector2(1, 1);
      mesh.material.needsUpdate = true;
    }));

    if (!albd || isNullTexPath(albd.path)) {
      if (mesh.userData.tag && mesh.userData.tag !== 'body' && mesh.userData.tag !== 'head') {
        // 缺 albedo 的装备件：中性金属灰 + 靠法线/遮罩出细节，别渲染成彩色块
        mesh.material.color.set(0xb6bac2);
        mesh.material.metalness = .3; mesh.material.roughness = .55;
        mesh.material.needsUpdate = true;
      }
    }
    if (mskm && !isNullTexPath(mskm.path)) pending.push((async () => {
      const mt = await loadTex(mskm.path, false);
      const rt = nrmr ? await loadTex(nrmr.path, false) : null;
      if (!mt || !mesh.material) return;
      applyMaskMap(mesh.material, mt, rt);
    })());
  }
  await Promise.all(pending);
}


/* ================= 差异 JSON + FMM 打包 ================= */

const SUF = ['MeshID', 'SkinID', 'SubMeshID', 'SubSkinID', 'PartsEnable', 'SubPartsEnable',
             'UseChain', 'UseGpuCloth', 'UseShellFur', 'SubUseChain', 'SubUseGpuCloth', 'SubUseShellFur'];
const FNP = { am: 'Am', bd: 'Bd', bt: 'Bt', wb: 'Wb', lg: 'Lg', wl: 'Wl', one: '' };
const CATDIR = { Tops: 'tops', Pants: 'pants', Helm: 'helms', Mantle: 'mantles',
                 Facewear: 'facewear', Underwear: 'underwear', Backpack: 'backpacks' };

function numOrStr(v) {
  const m = toU64(v);
  if (m == null) return null;
  return (m <= 9007199254740991n) ? Number(m) : BigInt.asIntN(64, m).toString();
}

/** 只输出和原始值不同的字段 */
function diffStyle(s) {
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

function editedStyles() {
  const out = [];
  for (const s of S.styles) {
    const d = diffStyle(s);
    if (d) out.push({ s, d });
  }
  return out;
}

function jsonPathOf(s) {
  const dir = CATDIR[s.c] || 'tops';
  const g = s.g === 'F' ? 'Female' : 'Male';
  return `reframework/data/MeshModEnabler/database/${dir}/${g}/${s.s}.json`;
}

function renderCurrentJson(host) {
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

async function packFmm() {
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

  let r = await postJson('/api/pack', { name, files });
  if (r.error === 'mods_dir_unset') {
    const dir = prompt(T('pack.askDir'), S.status?.modsDir || '');
    if (!dir) return;
    const set = await postJson('/api/modsdir', { dir });
    if (!set.ok) { alert(T('err.dir_not_found')); return; }
    r = await postJson('/api/pack', { name, files });
  }
  if (r.path) alert(T('pack.done', { n: list.length, path: r.path }));
  else alert(T('pack.failed', { err: r.error || '?' }));
}

async function postJson(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) { return { error: String(e) }; }
}


/* ================= MaskMap -> 金属度/粗糙度 =================
   DD2 的 MSKM 四通道含义没有官方文档，这里按 RE Engine 常见布局：
     R = 金属度(metal)   G = 粗糙度(rough)   B = 细节/其它   A = AO
   three 的 metalnessMap 读 B、roughnessMap 读 G，跟这个布局对不上，
   所以用 onBeforeCompile 自己采样，通道可以在下面换。 */
// GLSL 需要真实换行，这里用 join 拼，避免转义踩坑
const NL = String.fromCharCode(10);

function applyMaskMap(material, maskTex, roTex) {
  material.metalness = 1.0;   // 由 MSKM.R 调制
  material.roughness = 1.0;   // 由 NRMR.B 调制
  material.defines = Object.assign({}, material.defines, { USE_UV: '' });
  // 不加缓存 key 的话，three 会把所有材质当成同一个 program，onBeforeCompile 的改动被复用丢掉
  material.customProgramCacheKey = () => 'mask' + (roTex ? '+ro' : '');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.maskMap = { value: maskTex };
    if (roTex) shader.uniforms.roMap = { value: roTex };
    let common = ['#include <common>', 'uniform sampler2D maskMap;'];
    if (roTex) common.push('uniform sampler2D roMap;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', common.join(NL))
      .replace('#include <roughnessmap_fragment>', [
        'float roughnessFactor = roughness;',
        roTex ? 'roughnessFactor *= texture2D( roMap, vUv ).b;' : '',
        'vec4 maskTexel = texture2D( maskMap, vUv );',
      ].filter(Boolean).join(NL))
      .replace('#include <metalnessmap_fragment>', [
        'float metalnessFactor = metalness;',
        'metalnessFactor *= maskTexel.r;',
      ].join(NL));
  };
  material.needsUpdate = true;
}


function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}


/* ================= 操作条：导出单件 / 打包 / 清除 ================= */

function renderActionBar() {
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
  openBtn.onclick = () => fetch('/api/open?what=mods');
  r2.appendChild(openBtn);
  wrap.appendChild(r2);
  return wrap;
}

function clearStyle(s) {
  const o = S.origAll[s.__i];
  if (!o) return;
  s.p = JSON.parse(JSON.stringify(o.p || {}));
  s.x = JSON.parse(JSON.stringify(o.x || {}));
  renderList();
  renderEditor();
  loadMesh();
}

function clearAll() {
  for (const s of S.styles) {
    const o = S.origAll[s.__i];
    if (!o) continue;
    s.p = JSON.parse(JSON.stringify(o.p || {}));
    s.x = JSON.parse(JSON.stringify(o.x || {}));
  }
  renderList();
  if (S.cur) { renderEditor(); loadMesh(); }
  updateEditedMarks();
}


/* ================= 假人模式 ================= */

const MQ_SLOTS = [['Tops', 'cat.Tops'], ['Pants', 'cat.Pants'], ['Helm', 'cat.Helm'],
                  ['Mantle', 'cat.Mantle'], ['Facewear', 'cat.Facewear'], ['Underwear', 'cat.Underwear']];
const MQ_PARTS = { Tops: ['am', 'bd', 'bt', 'wb'], Pants: ['lg', 'wl'],
                   Helm: ['one'], Mantle: ['one'], Facewear: ['one'], Underwear: ['one'] };

function mannequinActive() {
  return !!(S.mq && (S.mq.g || Object.values(S.mq.slots || {}).some(Boolean)));
}


// 没勾选性别时隐藏组件（六个槽位 + 头发）
function updateMqVisibility() {
  const show = !!(S.mq && S.mq.g);
  // 选了性别才允许淡显（没选性别时面板保持正常亮度）
  const panel = document.getElementById('mqPanel');
  if (panel) panel.classList.toggle('active', show);
  const slots = document.getElementById('mqSlots');
  if (slots) slots.style.display = show ? '' : 'none';
  const hs = document.getElementById('mqHair');
  const row = hs && hs.closest('.mqrow');
  if (row) row.style.display = show ? '' : 'none';
}

function initMannequin() {
  S.mq = S.mq || { g: null, slots: {} };
  S.geoCache = S.geoCache || new Map();
  const mqM = document.getElementById('mqM');
  const mqF = document.getElementById('mqF');
  const onGender = g => {
    mqM.checked = g === 'M';
    mqF.checked = g === 'F';
    const changed = S.mq.g !== g;
    S.mq.g = g;
    if (changed) {
      // 换性别：清掉不同性别的槽位，重建下拉
      for (const [cat] of MQ_SLOTS) {
        const st = S.mq.slots[cat];
        if (st && g && st.g !== g) S.mq.slots[cat] = null;
      }
      for (const sel of document.querySelectorAll('#mqSlots select')) {
        fillSlotSelect(sel, sel.dataset.cat);
        sel.value = S.mq.slots[sel.dataset.cat] ? S.mq.slots[sel.dataset.cat].s : '';
      }
      renderList();
    }
    updateMqVisibility();
    renderMannequin();
  };
  mqM.onchange = () => onGender(mqM.checked ? 'M' : null);
  mqF.onchange = () => onGender(mqF.checked ? 'F' : null);

  const host = document.getElementById('mqSlots');
  host.innerHTML = '';        // 重复初始化（数据重载/切语言）时不要叠加
  for (const [cat, key] of MQ_SLOTS) {
    const row = el('div', 'mqrow');
    row.appendChild(el('span', 'mqlab', T(key)));
    const sel = el('select', 'mqsel');
    sel.dataset.cat = cat;
    fillSlotSelect(sel, cat);
    sel.onchange = () => {
      const st = sel.value ? S.styles.find(x => x.s === sel.value) : null;
      S.mq.slots[cat] = st;
      if (st && st !== S.cur) { selectStyle(st); return; }   // 联动左边列表和中间数据
      renderMannequin();
    };
    row.appendChild(sel);
    host.appendChild(row);
  }

  // 头发（hair_XXX，男女通用）
  const hs = document.getElementById('mqHair');
  if (hs) {
    hs.innerHTML = '';
    hs.appendChild(new Option(T('mq.none'), ''));
    const hairs = [...S.name2id.keys()].filter(n => /^hair_\d+$/.test(n)).sort();
    for (const h of hairs) hs.appendChild(new Option(h, h));
    hs.onchange = () => { S.mq.hair = hs.value || null; renderMannequin(); };
    S.mq.hair = S.mq.hair || null;      // 默认不穿头发
    hs.value = S.mq.hair || '';
  }
  updateMqVisibility();
}

function fillSlotSelect(sel, cat) {
  const cur = sel.value;
  sel.innerHTML = '';
  sel.appendChild(new Option(T('mq.none'), ''));
  const g = S.mq && S.mq.g;
  for (const st of S.styles) {
    if (st.c !== cat) continue;
    if (g && st.g !== g) continue;              // 只列同性别
    sel.appendChild(new Option('[' + String(st.n).padStart(3, '0') + '] ' + st.s, st.s));
  }
  if (cur) sel.value = cur;
}

// 把当前穿着的样式同步回六个下拉
function syncSlotSelects() {
  const host = document.getElementById('mqSlots');
  if (!host) return;
  for (const sel of host.querySelectorAll('select')) {
    const cat = sel.dataset.cat;
    const st = S.mq.slots[cat];
    sel.value = st ? st.s : '';
  }
}

async function fetchMeshData(name) {
  if (S.geoCache.has(name)) return S.geoCache.get(name);
  const p = fetch('/api/mesh?name=' + encodeURIComponent(name))
    .then(r => r.json()).catch(() => ({ error: 'generic' }));
  S.geoCache.set(name, p);
  const d = await p;
  if (!d || d.error) { S.geoCache.delete(name); return null; }
  return d;
}

function addMeshGroups(data, opt) {
  const meshes = [];
  for (const g of data.groups) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.v, 3));
    geo.setIndex(g.i);
    if (g.n && g.n.length === g.v.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    else geo.computeVertexNormals();
    if (g.t && g.t.length === (g.v.length / 3) * 2) geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.t, 2));
    const mat = new THREE.MeshStandardMaterial({
      color: S.palette[g.gid % S.palette.length],
      metalness: .12, roughness: .62, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData = { gid: g.gid, matIdx: g.mat, style: opt.style || null, part: opt.part || null, tag: opt.tag };
    root.add(mesh);
    meshes.push(mesh);
    if (!S.groups.has(g.gid)) S.groups.set(g.gid, []);
    S.groups.get(g.gid).push(mesh);
  }
  applyTexToMeshes(meshes, data, opt.mdfName, opt.alts);
  return meshes;
}

async function applyTexToMeshes(meshes, data, mdfName, alts) {
  if (!data?.materials) return;
  let byName = mdfName ? await getMdf(mdfName) : null;
  for (const alt of (alts || [])) {            // mdf 名对不上时依次回退
    if (byName) break;
    if (alt) byName = await getMdf(alt);
  }
  if (!byName) return;
  const pending = [];
  for (const mesh of meshes) {
    const matName = data.materials[mesh.userData.matIdx];
    const m = byName.get(matName);
    if (!m) continue;
    const albd = (m.textures || []).find(t => t.type === 'BaseDielectricMap' || t.type === 'AlbedoMap');
    const nrmr = (m.textures || []).find(t => t.type === 'NormalRoughnessMap')
             || (m.textures || []).find(t => t.type === 'NormalMap_Low');
    const mskm = (m.textures || []).find(t => t.type === 'MaskMap')
              || (m.textures || []).find(t => t.type === 'OcclusionCavityNormalMaskMap');
    if (albd && !isNullTexPath(albd.path)) {
      pending.push(loadTex(albd.path, true).then(t => {
        if (!t) return;
        mesh.material.map = t; mesh.material.color.set(0xffffff);
        mesh.material.needsUpdate = true;
      }));
    } else if (mesh.userData.tag === 'hair') {
      mesh.material.color.set(0x4a3a30);       // 发色由捏脸决定，这里给自然深棕
      mesh.material.roughness = .78; mesh.material.metalness = 0;
      mesh.material.needsUpdate = true;
    } else if (mesh.userData.tag && (mesh.userData.tag === 'body' || mesh.userData.tag === 'head')) {
      // 皮肤没有 albedo（由捏脸系统给）：给“白里透红”的浅肤色 + 一点血色自发光
      mesh.material.color.set(0xfff6f1);
      mesh.material.roughness = .5;
      mesh.material.metalness = 0;
      mesh.material.emissive.setHex(0x8f6a66);   // 把暗部提亮成血色，避免整体发灰
      mesh.material.emissiveIntensity = 1.0;
      mesh.material.needsUpdate = true;
    }
    if (nrmr && !isNullTexPath(nrmr.path)) pending.push(loadTex(nrmr.path, false).then(t => {
      if (!t) return;
      mesh.material.normalMap = t; mesh.material.normalScale = new THREE.Vector2(1, 1);
      mesh.material.needsUpdate = true;
    }));
    if (!albd || isNullTexPath(albd.path)) {
      if (mesh.userData.tag && mesh.userData.tag !== 'body' && mesh.userData.tag !== 'head') {
        // 缺 albedo 的装备件：中性金属灰 + 靠法线/遮罩出细节，别渲染成彩色块
        mesh.material.color.set(0xb6bac2);
        mesh.material.metalness = .3; mesh.material.roughness = .55;
        mesh.material.needsUpdate = true;
      }
    }
    if (mskm && !isNullTexPath(mskm.path)) pending.push((async () => {
      const mt = await loadTex(mskm.path, false);
      const rt = nrmr ? await loadTex(nrmr.path, false) : null;
      if (!mt) return;
      applyMaskMap(mesh.material, mt, rt);
    })());
  }
  await Promise.all(pending);
}

async function renderMannequin() {
  if (!S.mq) return;
  const seq = (S.mqSeq = (S.mqSeq || 0) + 1);
  clearScene();
  $('#vmsg').textContent = mannequinActive() ? T('mq.loading') : '';
  const jobs = [];
  const g = S.mq.g;

  // 每个网格加载完都先确认这次装配还是最新的，避免过期结果混进新场景
  const load = async (name, opt) => {
    const d = await fetchMeshData(name);
    if (!d || seq !== S.mqSeq) return;
    addMeshGroups(d, opt);
  };

  // 身体 + 头部
  if (g) {
    const sex = g === 'M' ? 'm' : 'f';
    const bodyName = 'body_000_' + sex;
    const headName = 'head_000_' + sex;
    const bodyMdf = bodyName + '_mannequin';
    const headMdf = headName === 'head_000_m' ? headName : headName + '_mannequin';
    jobs.push(load(bodyName, { mdfName: bodyMdf, tag: 'body', alts: [bodyName] }));
    jobs.push(load(headName, { mdfName: headMdf, tag: 'head', alts: [headName] }));
  }

  // 各槽位装备
  for (const [cat] of MQ_SLOTS) {
    const st = S.mq.slots[cat];
    if (!st) continue;
    for (const part of MQ_PARTS[cat]) {
      const arr = st.p && st.p[part];
      if (!arr) continue;
      const meshName = S.id2name.get(Number(arr[0]) >>> 0);
      if (!meshName) continue;
      const mdfName = S.id2name.get(Number(arr[1]) >>> 0) || meshName;
      jobs.push(load(meshName, { mdfName, tag: cat, style: st, part, alts: [meshName] }));
    }
  }

  // 头发
  if (S.mq.hair) {
    jobs.push(load(S.mq.hair, { mdfName: S.mq.hair, tag: 'hair', alts: [S.mq.hair] }));
  }

  await Promise.all(jobs);
  if (seq !== S.mqSeq) return;      // 期间又切了一次性别/装备，这次结果作废
  refreshMannequinVisibility();
  frameAll();
  $('#vmsg').textContent = mannequinActive() ? '' : T('mq.tip');
  const verts = root.children.reduce((a, m) => a + (m.geometry?.attributes?.position?.count || 0), 0);
  $('#vstats').textContent = T('mq.stats', { n: root.children.length, v: verts });
}

function refreshMannequinVisibility() {
  for (const mesh of root.children) {
    const ud = mesh.userData || {};
    if (!ud.style || !ud.part) continue;      // 身体/头部常显
    const arr = ud.style.p && ud.style.p[ud.part];
    if (!arr) continue;
    const idx = (S.maskMode === 'sub' ? 5 : 4);
    const m = toU64(arr[idx]);
    mesh.visible = m == null ? true : (m & bitOf(ud.gid)) !== 0n;
  }
}

function frameAll() {
  if (!root.children.length) return;
  pan.set(0, 0, 0);
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);      // 关键：不算世界矩阵，包围盒会沿用上一次的偏移 → 模型越换越偏
  const box = new THREE.Box3();
  for (const m of root.children) box.expandByObject(m);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const sz = box.getSize(new THREE.Vector3());
  root.position.set(-c.x, -c.y, -c.z);
  S.fitRadius = sz.length() / 2;   // 用包围球半径，整件装备才装得下
  root.updateMatrixWorld(true);
  if (!S.userZoom) fitDistance();
  updateCamera();
}

/* ---------- 三栏拖拽 ---------- */
function initSplitters() {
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
  if (cc) cc.onclick = async () => {
    if (!confirm(T('cache.confirm'))) return;
    const r = await fetch('/api/clear-cache', { method: 'POST' }).then(x => x.json()).catch(() => null);
    S.texCache.clear(); S.mdfCache.clear(); S.matCand.clear(); S.geoCache.clear(); S.deps.clear(); S.meshComp.clear();
    localStorage.removeItem('mmMeshFilter'); localStorage.removeItem('mmColW');
    alert(r && r.ok ? T('cache.done') : T('cache.fail'));
    location.reload();
  };
}

/* ---------- 游戏目录闸门 ---------- */
function updateGate(st) {
  const gate = $('#gate');
  if (!gate) return;
  st = st || {};
  S.gateMode = 'ok';
  if (!st.gameDir) S.gateMode = 'pick';
  else if (!st.probeRef) S.gateMode = 'noRef';
  else if (!st.probeLua) S.gateMode = 'needProbe';     // 有 REFramework 但没装探针 → 先问
  else if (!st.probeJson) S.gateMode = 'probe';        // 装了探针，还没数据表
  else if (st.error) S.gateMode = 'bad';
  gate.classList.toggle('show', S.gateMode !== 'ok');

  const title = gate.querySelector('h2');
  const msg = $('#gateMsg');
  const btn = $('#gatePick');
  if (S.gateMode === 'pick') {
    title.textContent = T('gate.title'); msg.textContent = T('gate.tip'); btn.textContent = T('gate.pick');
  } else if (S.gateMode === 'needProbe') {
    title.textContent = T('gate.installTitle'); msg.textContent = T('gate.installTip'); btn.textContent = T('gate.install');
  } else if (S.gateMode === 'probe') {
    title.textContent = T('gate.probeTitle'); msg.textContent = T('gate.probeTip'); btn.textContent = T('gate.recheck');
  } else if (S.gateMode === 'noRef') {
    title.textContent = T('gate.noRefTitle'); msg.textContent = T('gate.noRefTip'); btn.textContent = T('gate.recheck');
  } else if (S.gateMode === 'bad') {
    title.textContent = T('gate.title'); msg.textContent = T('gate.badDir', { dir: st.gameDir }); btn.textContent = T('gate.pick');
  }
}

let picking = false;
function askGameDir() {
  if (picking) return;                 // 连点/双击只弹一次对话框
  picking = true;
  setTimeout(() => { picking = false; }, 2000);
  if (window.chrome?.webview) { window.chrome.webview.postMessage('pick-game-dir'); return; }
  // 浏览器里退化成手填目录
  const d = prompt('DD2 folder', S.status?.gameDir || '');
  if (d) fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dir: d }) })
    .then(() => setTimeout(() => location.reload(), 1200));
}

/* ---------- 自绘标题栏 ---------- */
function initTitleBar() {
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
      alert(T('gate.errPak', { f: d.detail }));
    } else if (d?.type === 'gameOk') {
      picking = false;
      S.status = { ...(S.status || {}), gameDir: d.dir };
      setTimeout(reloadApp, 800);      // 原地刷新，不再整页重载（重载会闪一下又像没选上）
    }
  });
}

/* 没表时：让主进程重新扫一遍（探针跑完游戏后点这个） */
async function recheckProbe() {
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
async function reloadApp() {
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
function installProbe() {
  if (window.chrome?.webview) {
    $('#gateMsg').textContent = T('gate.installing');
    window.chrome.webview.postMessage('install-probe');
  } else {
    alert(T('gate.onlyInApp'));
  }
}
