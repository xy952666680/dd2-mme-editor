'use strict';
/* 假人模式：六槽位 + 身体/头部 + 头发，造好 THREE.Group 数组后交 scene.show('mannequin', groups)。
   本文件不碰 root —— 场景（root / clearScene / 取景 / 统计）唯一归属地是 viewer/scene.js。 */

import { S, toU64, bitOf } from '../core/state.js';
import { $, el, T, isNullTexPath } from '../core/util.js';
import { hooks } from '../core/hooks.js';
import { show } from '../viewer/scene.js';
import { fetchMeshData, getMdf, loadTex, applyMaskMap, registerGroups } from './mesh.js';

const MQ_SLOTS = [['Tops', 'cat.Tops'], ['Pants', 'cat.Pants'], ['Helm', 'cat.Helm'],
                  ['Mantle', 'cat.Mantle'], ['Facewear', 'cat.Facewear'], ['Underwear', 'cat.Underwear']];
const MQ_PARTS = { Tops: ['am', 'bd', 'bt', 'wb'], Pants: ['lg', 'wl'],
                   Helm: ['one'], Mantle: ['one'], Facewear: ['one'], Underwear: ['one'] };

export function mannequinActive() {
  return !!(S.mq && (S.mq.g || Object.values(S.mq.slots || {}).some(Boolean)));
}


// 没勾选性别时隐藏组件（六个槽位 + 头发）
export function updateMqVisibility() {
  const on = !!(S.mq && S.mq.g);
  // 选了性别才允许淡显（没选性别时面板保持正常亮度）
  const panel = document.getElementById('mqPanel');
  if (panel) panel.classList.toggle('active', on);
  const slots = document.getElementById('mqSlots');
  if (slots) slots.style.display = on ? '' : 'none';
  const hs = document.getElementById('mqHair');
  const row = hs && hs.closest('.mqrow');
  if (row) row.style.display = on ? '' : 'none';
}

export function initMannequin() {
  S.mq = S.mq || { g: null, slots: {} };
  S.geoCache = S.geoCache || new Map();
  const mqM = document.getElementById('mqM');
  const mqF = document.getElementById('mqF');
  const onGender = g => {
    mqM.checked = g === 'M';
    mqF.checked = g === 'F';
    const changed = S.mq.g !== g;
    S.mq.g = g;
    if (!g) {
      // 取消假人 = 全部脱掉。否则 mannequinActive() 仍因槽位非空而为真，
      // 关掉性别后装备继续留在场景里（用户看到的就是「取消假人 装备不消失」）
      for (const cat of Object.keys(S.mq.slots)) S.mq.slots[cat] = null;
    }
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
      hooks.renderList();
    }
    if (!g) {                                   // 下拉恢复「— 不穿 —」
      for (const sel of document.querySelectorAll('#mqSlots select')) sel.value = '';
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
      if (st && st !== S.cur) { hooks.selectStyle(st); return; }   // 联动左边列表和中间数据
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

export function fillSlotSelect(sel, cat) {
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
export function syncSlotSelects() {
  const host = document.getElementById('mqSlots');
  if (!host) return;
  for (const sel of host.querySelectorAll('select')) {
    const cat = sel.dataset.cat;
    const st = S.mq.slots[cat];
    sel.value = st ? st.s : '';
  }
}

/* 造一件（一件 = 一个 Group）：网格 + 材质，交出去由调用者 show */
export function addMeshGroups(data, opt, host) {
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
    mesh.userData = { gid: g.gid, matIdx: g.mat, style: opt.style || null, part: opt.part || null,
                      tag: opt.tag, sub: !!opt.sub };
    if (host) host.add(mesh);
    meshes.push(mesh);
    // 登记进 S.groups 统一放在 show 之后做（clearScene 会清表），见 renderMannequin
  }
  applyTexToMeshes(meshes, data, opt.mdfName, opt.alts);
  return meshes;
}

export async function applyTexToMeshes(meshes, data, mdfName, alts) {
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

export async function renderMannequin() {
  if (!S.mq) return;
  // 没勾性别、也没选任何装备 → 回到单件预览（原来这层判断丢了，关掉假人后 3D 会空着）
  if (!mannequinActive()) { await hooks.loadMesh(); return; }
  const seq = (S.mqSeq = (S.mqSeq || 0) + 1);
  $('#vmsg').textContent = mannequinActive() ? T('mq.loading') : '';
  const jobs = [];
  const groups = [];        // 每件装备一个 Group，最后一起交给 scene.show
  const allMeshes = [];     // 含子件网格：S.groups 不收子件，可见性刷新要单独用这张表
  const g = S.mq.g;

  // 每个网格加载完都先确认这次装配还是最新的，避免过期结果混进新场景
  const load = async (name, opt) => {
    const d = await fetchMeshData(name);
    if (!d || seq !== S.mqSeq) return;
    const group = new THREE.Group();
    const ms = addMeshGroups(d, opt, group);
    allMeshes.push(...ms);
    groups.push(group);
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
      // 主件 + 子件都要装：915 个部件两者都有（少了子件就是「显示不全」），
      // 另有 99 个部件只有子件（arr[0]=0），漏掉就整件看不见
      const mainName = S.id2name.get(Number(arr[0]) >>> 0);
      const mainSkin = S.id2name.get(Number(arr[1]) >>> 0);
      const subName = S.id2name.get(Number(arr[2]) >>> 0);
      const subSkin = S.id2name.get(Number(arr[3]) >>> 0);
      if (mainName) jobs.push(load(mainName, { mdfName: mainSkin || mainName, tag: cat, style: st, part, alts: [mainName] }));
      if (subName) jobs.push(load(subName, { mdfName: subSkin || subName, tag: cat, style: st, part, sub: true, alts: [subName] }));
    }
  }

  // 头发
  if (S.mq.hair) {
    jobs.push(load(S.mq.hair, { mdfName: S.mq.hair, tag: 'hair', alts: [S.mq.hair] }));
  }

  await Promise.all(jobs);
  if (seq !== S.mqSeq) return;      // 期间又切了一次性别/装备，这次结果作废
  show('mannequin', groups);        // 清场景 + 挂上去 + 取景 + 统计都归 scene.js
  S.mqMeshes = allMeshes;           // 含子件，可见性刷新用
  registerGroups(groups);
  refreshMannequinVisibility();
  $('#vmsg').textContent = mannequinActive() ? '' : T('mq.tip');
}

/* 遮挡字段 → 作用目标（类别, 部位）。字段名里的前缀指被遮的那件。 */
const HIDE_TARGET = {
  _HelmHideParts:     ['Helm', null],
  _TopsAmHideParts:   ['Tops', 'am'],
  _TopsBdHideParts:   ['Tops', 'bd'],
  _PantsLgHideParts:  ['Pants', 'lg'],
  _PantsWlHideParts:  ['Pants', 'wl'],
  _FacewearHideParts: ['Facewear', null],
  _HeadHideParts:     ['head', null],
  _BeardHideParts:    ['beard', null],
};

export function refreshMannequinVisibility() {
  // S.groups 不含子件网格（那是给高亮/拾取用的），所以这里用 renderMannequin 记的全量表
  const list = (S.mqMeshes && S.mqMeshes.length) ? S.mqMeshes : [...S.groups.values()].flat();

  // 1) 各件自己的 PartsEnable / SubPartsEnable
  for (const mesh of list) {
    const ud = mesh.userData || {};
    if (!ud.style || !ud.part) continue;        // 身体/头部常显
    const arr = ud.style.p && ud.style.p[ud.part];
    if (!arr) continue;
    const idx = ud.sub ? 5 : 4;
    const m = toU64(arr[idx]);
    mesh.visible = m == null ? true : (m & bitOf(ud.gid)) !== 0n;
  }

  // 2) 遮挡：把每件装备 x 里的 *_HideParts 作用到目标件上
  //    （头盔的 _HairDisp ≥1 就是把头发藏起来；上衣的 _HelmHideParts 就是遮头盔的组）
  const worn = Object.values(S.mq.slots || {}).filter(Boolean);
  const hides = [];
  let hideHair = false;
  for (const st of worn) {
    const x = st.x || {};
    if (Number(x._HairDisp) >= 1) hideHair = true;
    for (const [field, raw] of Object.entries(x)) {
      const t = HIDE_TARGET[field];
      if (!t) continue;
      const m = toU64(raw);
      if (m == null || m === 0n) continue;
      hides.push({ cat: t[0], part: t[1], mask: m });
    }
  }
  if (hideHair) for (const mesh of list) if (mesh.userData?.tag === 'hair') mesh.visible = false;
  if (!hides.length) return;
  for (const mesh of list) {
    if (!mesh.visible) continue;
    const ud = mesh.userData || {};
    for (const h of hides) {
      if (h.cat !== ud.tag) continue;
      if (h.part && h.part !== ud.part) continue;
      if ((h.mask & bitOf(ud.gid)) !== 0n) { mesh.visible = false; break; }
    }
  }
}
