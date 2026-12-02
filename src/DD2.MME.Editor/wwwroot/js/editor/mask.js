/* 中栏「部位件」区：四行字段下拉 + 部位件掩码表（分组行/位值/全开全关/隐藏整件）+ 依赖开关。
   只操作 DOM 与 S 里的掩码字段，不碰 root / 相机。 */
import { S, MASK64, toU64, maskHex, maskDec, maskDecU, bitOf } from '../core/state.js';
import { $, el, T } from '../core/util.js';
import { renderList, filterOf, saveFilters } from '../ui/list.js';
import { loadMesh, ensurePartMeshForEditor, ensureMatCandidates, pickMaterial, meshCandidates, mdfCandidates, ensureDeps, applyMask } from '../viewer/mesh.js';
import { mannequinActive } from '../viewer/mannequin.js';
import { highlightGid } from '../viewer/scene.js';
import { renderEditor, hideWholePart } from './fields.js';

const SCOPES = [
  ['ALL', 'filter.all'],
  ['tops', 'filter.tops'], ['pants', 'filter.pants'],
  ['tops:am', 'filter.topsAm'], ['tops:bd', 'filter.topsBd'], ['tops:bt', 'filter.topsBt'], ['tops:wb', 'filter.topsWb'],
  ['pants:lg', 'filter.pantsLg'], ['pants:wl', 'filter.pantsWl'],
  ['helm', 'filter.helm'], ['mantle', 'filter.mantle'], ['facewear', 'filter.facewear'], ['underwear', 'filter.underwear'],
];

export function renderPart(box, k) {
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

// 位表有就用表里的组（带名字），没有就退化成 0..31
export function groupsOf(flagTable) {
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
export function bitNames(mask, flagTable) {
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

/* 分组行底色：按调色板给一层淡色，悬停高亮时同一色系加深 */
export function paintRow(row, gid, baseAlpha = .10) {
  const c = S.palette[gid % S.palette.length];
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  row.style.setProperty('--gb', `rgba(${r},${g},${b},${baseAlpha})`);
  row.style.setProperty('--gh', `rgba(${r},${g},${b},0.45)`);
  row.style.setProperty('--ge', `rgb(${r},${g},${b})`);
}

export function gidsOfMesh() {
  if (!S.mesh) return [];
  return [...new Set(S.mesh.groups.map(g => g.gid))].sort((a, b) => a - b);
}

export function flagNameOf(gid) {
  // 位表里有名字就用名字，否则 G{n}
  const tableName = { am: 'TopsAmPartFlags', bd: 'TopsBdPartFlags', bt: 'TopsBtPartFlags', wb: 'TopsWbPartFlags',
                      lg: 'PantsLgPartFlags', wl: 'PantsWlPartFlags' }[S.part];
  const arr = S.flags[tableName];
  if (!arr) return '';
  const hit = arr.find(([n, v]) => toU64(v) === bitOf(gid) && n !== 'ALL');
  return hit ? hit[0] : '';
}

export function renderRows(plist) {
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
    cb.onchange = () => { toggleBit(S.maskMode, gid, cb.checked); syncMaskInputs(); applyMask(); };
    row.onclick = e => { if (e.target !== cb) { cb.checked = !cb.checked; cb.onchange(); } };
    plist.appendChild(row);
  }
  syncRows();
}

export function syncRows() {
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

export function syncInputs() {
  const inp = document.querySelector('#editor .gtable .midx');
  const m = maskOf(S.maskMode);
  if (inp) {
    inp.value = m == null ? '' : maskDecU(m);
    const hx = inp.nextElementSibling;
    if (hx) hx.textContent = maskHex(m);
  }
}

export function syncMaskInputs() {
  const row = $('#plist');
  if (!row) return;
  const inp = document.querySelector('#editor .row input[type=text]');
  const hexEl = inp?.nextElementSibling;
  const m = currentMask();
  if (inp) inp.value = maskDec(m);
  if (hexEl) hexEl.textContent = maskHex(m);
}

/* ---------------- 掩码读写 ---------------- */
export function maskIdx() { return S.maskMode === 'main' ? 4 : 5; }
export function maskIdxOf(mode) { return mode === 'sub' ? 5 : 4; }

export function maskOf(mode) {
  if (!S.cur || !S.part || S.part === 'other') return null;
  const arr = S.cur.p[S.part];
  if (!arr) return null;
  return toU64(arr[maskIdxOf(mode)]);
}
export function setMaskOf(mode, m) {
  if (!S.cur || !S.part || S.part === 'other') return;
  const arr = S.cur.p[S.part];
  if (!arr) return;
  arr[maskIdxOf(mode)] = BigInt.asIntN(64, m).toString();
}
export function currentMask() { return maskOf(S.maskMode); }
export function setMaskValue(m) { setMaskOf(S.maskMode, m); }

export function bitSet(mode, gid) {
  const m = maskOf(mode);
  return m != null && (m & bitOf(gid)) !== 0n;
}
export function toggleBit(mode, gid, on) {
  let m = maskOf(mode) ?? 0n;
  m = on ? (m | bitOf(gid)) : (m & ~bitOf(gid));
  setMaskOf(mode, m & MASK64);
}
export function setAllBits(mode, on) {
  let m = maskOf(mode) ?? 0n;
  for (const gid of gidsOfMesh()) m = on ? (m | bitOf(gid)) : (m & ~bitOf(gid));
  setMaskOf(mode, m & MASK64);
  syncInputs(); syncRows(); renderList();
}
export function resetMask(mode) {
  const o = S.orig && S.orig[S.part];
  if (!o) return;
  setMaskOf(mode, toU64(o[maskIdxOf(mode)]) ?? 0n);
  syncInputs(); syncRows(); renderList();
}
