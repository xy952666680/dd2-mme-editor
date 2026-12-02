'use strict';
/* 单件网格：造 THREE.Group（几何 / 材质 / 贴图 / 掩码），再交 scene.show('edit', [group])。
   本文件不碰 root —— 场景（root / clearScene / 取景 / 统计）唯一归属地是 viewer/scene.js。 */

import { S, CAT_PFX, toU64, bitOf } from '../core/state.js';
import { $, T, isNullTexPath } from '../core/util.js';
import { apiMesh, apiMdf, apiTex } from '../core/api.js';
import { hooks } from '../core/hooks.js';
import { show, fitDistance, updateCamera, highlightGid } from '../viewer/scene.js';

/* 分类 → 网格名前缀（ui/list.js 里的 filterOf 用的是同一张表，这里网格候选名要用到） */

/* ---------------- 部位件行 ---------------- */
/* 假人模式下中栏要显示分组，但预览不归这里管。
   注意：renderPart() 在假人模式下会 setTimeout 调本函数，所以本函数
   只有在「状态真的变了」时才允许 hooks.renderEditor()，否则会
   renderEditor → renderPart → ensurePartMeshForEditor → renderEditor 无限循环，
   主线程被占死，表现就是「开假人后点不动 tab」。 */
let ensuringPart = false;
export async function ensurePartMeshForEditor() {
  if (ensuringPart) return;
  ensuringPart = true;
  try {
    const v = S.cur?.p?.[S.part];
    if (!v) return;
    const idx = S.maskMode === 'sub' ? 2 : 0;
    let name = S.id2name.get(Number(v[idx]) >>> 0);
    if (!name && S.maskMode !== 'sub') name = S.id2name.get(Number(v[0]) >>> 0);
    if (!name) {                                  // 没设网格 → 中栏显示「无」
      const miss = S.maskMode === 'sub' ? 'sub' : 'none';
      if (S.mesh || S.meshName || S.meshMissing !== miss) {
        S.mesh = null; S.meshName = null; S.meshMissing = miss;
        hooks.renderEditor();
      }
      return;
    }
    const myPart = S.part, myCur = S.cur;
    let changed = false;
    if (!(S.mesh && S.meshName === name)) {          // 已经是这个网格就不重复拉
      const d = await fetchMeshData(name);
      if (!d) return;
      if (S.part !== myPart || S.cur !== myCur) return;   // 期间切走了，丢弃
      S.mesh = d; S.meshName = name; S.meshMissing = null;
      changed = true;
    }
    // 假人模式下也要把子件网格拉进来，否则「主件显示子件」缺那张只读子件分组表
    if (S.maskMode === 'main' && S.showSubMesh) {
      const subName = S.id2name.get(Number(v[2]) >>> 0);
      if (subName) {
        if (!S.subMesh || S.subMeshName !== subName) {
          const sd = await fetchMeshData(subName);
          if (sd && S.part === myPart && S.cur === myCur) {
            S.subMesh = sd; S.subMeshName = subName; changed = true;
          }
        }
      } else if (S.subMesh) { S.subMesh = null; S.subMeshName = null; changed = true; }
    } else if (S.subMesh) { S.subMesh = null; S.subMeshName = null; changed = true; }
    if (changed) hooks.renderEditor();
  } finally { ensuringPart = false; }
}

export async function ensureDeps(meshName) {
  if (!meshName || S.deps.has(meshName)) return S.deps.get(meshName);
  try {
    const r = await fetch('/api/deps?mesh=' + encodeURIComponent(meshName)).then(x => x.json());
    if (r && !r.error) { S.deps.set(meshName, r); if (S.cur) hooks.renderEditor(); return r; }
  } catch { /* 忽略 */ }
  return null;
}

export async function ensureMatCandidates(meshName, rerender = true) {
  if (S.matCand.has(meshName)) return S.matCand.get(meshName);
  try {
    const r = await fetch('/api/materials?mesh=' + encodeURIComponent(meshName)).then(x => x.json());
    if (r && !r.error) {
      S.matCand.set(meshName, r.candidates || []);
      if (r.companions) S.meshComp.set(meshName, r.companions);
      if (rerender && S.cur) hooks.renderEditor();     // 候选到位后刷新下拉
      return S.matCand.get(meshName);
    }
  } catch { /* 忽略 */ }
  return [];
}

/// 换网格后自动挑材质：优先全命中 → 同前缀 → 同性别 → 样式号最接近
export function pickMaterial(meshName, cand) {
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

/* 造 Group：几何 + 材质。不碰 root，也不写 S.groups（show 里的 clearScene 会清表，登记放在 show 之后） */
export function buildGeometry(data, append = false, host = null) {
  const group = host || new THREE.Group();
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
    group.add(mesh);
    bbox.expandByObject(mesh);
  });
  return group;
}

/* show() 里先 clearScene（清空 S.groups 与 root），所以网格只能在 show 之后登记进高亮表 */
export function registerGroups(groups) {
  for (const group of [].concat(groups || [])) {
    if (!group) continue;
    for (const mesh of group.children) {
      // 子件网格也登记（带 sub 标记）：主件模式下鼠标划子件不该点亮，
      // 这一步由 pickGid/highlightGid 按 S.maskMode 判断；不登记的话「子件」模式根本没法高亮
      const gid = mesh.userData.gid;
      if (gid == null) continue;
      if (!S.groups.has(gid)) S.groups.set(gid, []);
      S.groups.get(gid).push(mesh);
    }
  }
}

/* 取景必须在 show 之后：clearScene 会复位 pan / S.userZoom / S.fitRadius */
function frameEdit(group, data) {
  // 居中 + 相机适配：用分位数 bbox，避免个别离群顶点把整个模型缩成一点
  const box = robustBox(data.groups);
  const c = box.getCenter(new THREE.Vector3());
  group.position.copy(c).negate();   // 绝对赋值：多次载入不会累积偏移
  const size = box.getSize(new THREE.Vector3());
  S.fitRadius = Math.max(size.length() / 2, 1e-3);
  fitDistance();
  updateCamera();
}

/* 当前单件预览的容器：applyTextures 要在里面找网格（原来是遍历 root.children） */
let editGroup = null;

/* ---------------- 装配一件（唯一实现） ----------------
   编辑器 loadMesh、批量替换网关都走这里，保证「同样的入参 → 同样的画面」。
   只做：建几何 → 上台（scene.show）→ 登记 → 套贴图（主/子分段）→ 隐藏 → 聚焦。
   opt = { name, material, subName, subMaterial, mask, hidden:Set, focus:gid, fit } */
export async function assemblePreview(opt = {}) {
  const { name, material = null, subName = null, subMaterial = null,
          mask = false, hidden = null, focus = null, fit = true } = opt;
  if (!name) return null;

  const data = await fetchMeshData(name);
  if (!data) return null;

  const group = buildGeometry(data);
  const mainCount = group.children.length;

  let subData = null;
  if (subName && subName !== name) {
    const sd = await fetchMeshData(subName);
    if (sd) { subData = sd; buildGeometry(sd, true, group); }   // append：子件网格排在后面
  }

  show('edit', [group]);
  registerGroups(group);
  if (fit) frameEdit(group, data);

  if (material) {
    try { await applyTextures(data, material, group, group.children.slice(0, mainCount), { mask }); }
    catch (e) { /* 贴图缺失就保留分组色 */ }
  }
  if (subData && subMaterial) {
    try { await applyTextures(subData, subMaterial, group, group.children.slice(mainCount), { mask }); }
    catch (e) { /* 同上 */ }
  }
  // 没有 albedo 的组给中性灰（和编辑器同一口径），别留成调色板色块
  for (const m of group.children) {
    if (m.material && !m.material.map && !m.userData.baseColorSet) {
      m.material.color.setHex(0xb6bac2);
      m.material.metalness = .3;
      m.material.roughness = .55;
      m.material.needsUpdate = true;
    }
  }
  if (hidden && hidden.size) {
    for (const m of group.children) if (hidden.has(m.userData.gid)) m.visible = false;
  }
  if (focus != null) highlightGid(focus, true);

  return { data, subData, group, mainCount };
}


export async function loadMesh() {
  // 假人模式下换部位/换样式，只更新中栏用的网格，绝不重建整个假人
  if (hooks.mannequinActive()) { $('#vmsg').textContent = ''; await ensurePartMeshForEditor(); return; }
  const seq = (S.editSeq = (S.editSeq || 0) + 1);   // 过期请求作废（快速切部位/切样式时）
  const myPart = S.part, myCur = S.cur;
  const v = S.cur?.p?.[S.part];
  if (!v || S.part === 'other') {
    show('edit', []);
    $('#vmsg').textContent = S.caps ? ('BC7:' + (S.caps.bptc ? 'Y' : 'N') + '  BC5:' + (S.caps.rgtc ? 'Y' : 'N')
      + '  BC1:' + (S.caps.s3tc ? 'Y' : 'N') + '  WebGL2:' + (S.caps.webgl2 ? 'Y' : 'N')) : '';
    return;
  }
  const meshIdx = S.maskMode === 'main' ? 0 : 2;
  const name = S.id2name.get(Number(v[meshIdx]) >>> 0);
  S.meshFallback = false;
  S.meshMissing = null;
  if (!name) {                      // 子件没设网格 → 预览清空
    show('edit', []);
    S.mesh = null;
    S.meshMissing = S.maskMode === 'sub' ? 'sub' : 'none';
    $('#vmsg').textContent = T(S.maskMode === 'sub' ? 'viewer.noSub' : 'viewer.none');
    hooks.renderEditor();
    return;
  }
  $('#vmsg').textContent = T('viewer.loading');

  // 主件模式且勾了「主件显示子件」→ 子件网格一起上台
  const subName = (S.maskMode === 'main' && S.showSubMesh)
    ? (S.id2name.get(Number(v[2]) >>> 0) || null) : null;
  const subMaterial = subName ? (S.id2name.get(Number(v[3]) >>> 0) || null) : null;

  const res = await assemblePreview({
    name,
    material: S.showTex ? (S.id2name.get(Number(v[S.maskMode === 'sub' ? 3 : 1]) >>> 0) || null) : null,
    subName, subMaterial,
    fit: false,                     // 编辑器用自己的稳健取景
  });
  if (seq !== S.editSeq || S.part !== myPart || S.cur !== myCur) return;   // 期间切走了，丢弃
  if (!res) { show('edit', []); $('#vmsg').textContent = T('err.mesh_not_found', { name }); return; }

  S.mesh = res.data;
  S.meshName = name;
  S.subMesh = res.subData;
  S.subMeshName = subName;
  S.meshMissing = null;
  editGroup = res.group;

  ensureMatCandidates(name);
  applyMask();
  frameEdit(res.group, res.data);
  $('#vmsg').textContent = S.meshFallback ? T('viewer.fallback') : '';
  hooks.renderEditor();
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

export function applyMask() {
  if (hooks.mannequinActive()) { hooks.refreshMannequinVisibility(); return; }
  const m = hooks.currentMask();
  const on = m == null ? null : m;
  for (const [gid, meshes] of S.groups) {
    const vis = on == null ? true : (on & bitOf(gid)) !== 0n;
    for (const mesh of meshes) {
      // 主件模式下「随主件一起显示的子件网格」不受主件掩码管，免得整块消失
      if (mesh.userData?.sub && S.maskMode !== 'sub') continue;
      mesh.visible = vis;
    }
  }
}

/* ---------------- 候选列表 ---------------- */
export function meshCandidates(part) {
  const flt = hooks.filterOf(part);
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

export function mdfCandidates(idx) {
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

export async function loadTex(texPath, isColor) {
  const name = texPath.split('/').pop().replace(/\.tex\..*$/, '').replace(/\.tex$/i, '').toLowerCase();
  const key = name + (isColor ? '|c' : '|n');
  if (S.texCache.has(key)) return S.texCache.get(key);

  const p = (async () => {
    try {
      const buf = await apiTex(texPath);
      if (!buf) return null;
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

export async function getMdf(mdfName) {
  if (S.mdfCache.has(mdfName)) return S.mdfCache.get(mdfName);
  const p = (async () => {
    try {
      const r = await apiMdf(mdfName);
      if (r.error) return null;
      const byName = new Map((r.materials || []).map(m => [m.name, m]));
      return byName;
    } catch { return null; }
  })();
  S.mdfCache.set(mdfName, p);
  return p;
}

export async function applyTextures(meshData, skinOverride = null, host = null, meshes = null, opts = {}) {
  // 注意：批量替换那种场景没有 S.cur，必须允许只给 skinOverride
  if (!meshData?.materials) return;
  const v = S.cur?.p?.[S.part];
  // 子件模式要用“子材质”(索引 3)，否则拿主材质去套子网格的材质名 → 全不命中，渲染成素色
  const skinIdx = S.maskMode === 'sub' ? 3 : 1;
  const skinName = skinOverride || (v ? S.id2name.get(Number(v[skinIdx]) >>> 0) : null);
  if (!skinName) return;

  const byName = await getMdf(skinName);
  if (!byName) return;

  // 原来遍历 root.children；现在场景里的网格就在 loadMesh 造的那个 Group 里
  const group = host || editGroup;
  if (!group) return;

  let pending = [];
  // 只给「这一份 meshData 造出来的网格」套贴图：
  // 主件+子件同屏时，若遍历整个 group，主件网格会拿子件材质表去查 matIdx，
  // 撞上同名材质就被套上子件贴图 —— 表现为「勾上主件显示子件后纹理错乱」
  for (const mesh of (meshes || group.children)) {
    const matName = meshData.materials[mesh.userData.matIdx];
    const m = byName.get(matName);
    if (!m) continue;

    // 改色材质：贴图一样，颜色来自 mdf2 的 BaseColor 参数（不套就等于所有配色长一模一样）
    if (m.baseColor && mesh.material) {
      mesh.material.color.setRGB(m.baseColor.r, m.baseColor.g, m.baseColor.b);
      mesh.userData.baseColorSet = true;      // 兜底灰别再覆盖它
    }

    const albd = (m.textures || []).find(t => t.type === 'BaseDielectricMap');
    const nrmr = (m.textures || []).find(t => t.type === 'NormalRoughnessMap');
    const mskm = (m.textures || []).find(t => t.type === 'MaskMap');

    if (albd) pending.push(loadTex(albd.path, true).then(t => {
      if (!t || !mesh.material) return;
      mesh.material.map = t;
      if (!m.baseColor) mesh.material.color.set(0xffffff);   // 有 BaseColor 就别刷白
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

    if ((!albd || isNullTexPath(albd.path)) && !m.baseColor) {
      if (mesh.userData.tag && mesh.userData.tag !== 'body' && mesh.userData.tag !== 'head') {
        // 缺 albedo 的装备件：中性金属灰 + 靠法线/遮罩出细节，别渲染成彩色块
        mesh.material.color.set(0xb6bac2);
        mesh.material.metalness = .3; mesh.material.roughness = .55;
        mesh.material.needsUpdate = true;
      }
    }
    if (opts.mask !== false && mskm && !isNullTexPath(mskm.path)) pending.push((async () => {
      const mt = await loadTex(mskm.path, false);
      const rt = nrmr ? await loadTex(nrmr.path, false) : null;
      if (!mt || !mesh.material) return;
      applyMaskMap(mesh.material, mt, rt);
    })());
  }
  await Promise.all(pending);
}


/* ================= MaskMap -> 金属度/粗糙度 =================
   DD2 的 MSKM 四通道含义没有官方文档，这里按 RE Engine 常见布局：
     R = 金属度(metal)   G = 粗糙度(rough)   B = 细节/其它   A = AO
   three 的 metalnessMap 读 B、roughnessMap 读 G，跟这个布局对不上，
   所以用 onBeforeCompile 自己采样，通道可以在下面换。 */
// GLSL 需要真实换行，这里用 join 拼，避免转义踩坑
const NL = String.fromCharCode(10);

export function applyMaskMap(material, maskTex, roTex) {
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


export function numOrStr(v) {
  const m = toU64(v);
  if (m == null) return null;
  return (m <= 9007199254740991n) ? Number(m) : BigInt.asIntN(64, m).toString();
}

/* 假人那边也用这个缓存拉网格几何 */
export async function fetchMeshData(name) {
  if (S.geoCache.has(name)) return S.geoCache.get(name);
  const p = apiMesh(name).then(d => d || { error: 'generic' });
  S.geoCache.set(name, p);
  const d = await p;
  if (!d || d.error) { S.geoCache.delete(name); return null; }
  return d;
}
