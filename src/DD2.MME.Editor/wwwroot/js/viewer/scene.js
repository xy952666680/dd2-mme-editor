/* 3D 场景唯一归属地。
   规则：整个工程只有本文件可以 root.add() / root.remove()。
   其它模块「造」THREE.Group，然后调 show(kind, groups) 交给这里。 */

import { S, bitOf } from '../core/state.js';
import { $, T } from '../core/util.js';

let renderer;
export let scene, camera, root, raycaster, ndc;
let az = .5, elv = .12, dist = 3.2, dragging = false, lx = 0, ly = 0;
const pan = new THREE.Vector3();

export function initViewer() {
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
  if (!wrap || !renderer) return;
  const w = wrap.clientWidth, h = wrap.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!S.userZoom) fitDistance();   // 用户自己缩放过就别抢镜头
  updateCamera();
}

/* 按包围球 + 视角/宽高比算距离，保证四周都留边 */
export function fitDistance() {
  if (!S.fitRadius) { dist = 2; return; }
  const vFov = camera.fov * Math.PI / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(camera.aspect, 0.0001));
  dist = S.fitRadius / Math.sin(Math.min(vFov, hFov) / 2) * 1.12;
}

export function updateCamera() {
  camera.position.set(Math.cos(elv) * Math.sin(az) * dist, Math.sin(elv) * dist, Math.cos(elv) * Math.cos(az) * dist).add(pan);
  camera.lookAt(pan);
}

function clearScene() {
  for (const child of [...root.children]) {
    root.remove(child);
    child.traverse(o => {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach(m => m?.dispose?.());
      else o.material?.dispose?.();
    });
  }
  S.groups.clear();
  S.hoverGid = null;
  S.userZoom = false;        // 换场景要重新取景，别沿用上一次的缩放
  S.fitRadius = 0;
  S.sceneKind = 'none';
  pan.set(0, 0, 0);          // 复位右键平移
}

/* 唯一的「换场景」入口：先清空，再按 items 添加。
   items 由 viewer/mesh.js（单件预览）或 viewer/mannequin.js（假人）造好。 */
export function show(kind, items) {
  clearScene();
  S.sceneKind = kind;
  for (const it of items || []) if (it) root.add(it);
  if (kind === 'mannequin') { if (!S.userZoom) frameAll(); }
  else if (kind === 'edit') { root.position.set(0, 0, 0); }
  setStats(kind, items);
}

/* 顶点统计：edit 用 viewer.stats，mannequin 用 mq.stats */
function setStats(kindOrItems, maybeItems) {
  let kind = typeof kindOrItems === 'string' ? kindOrItems : (S.sceneKind || 'edit');
  let items = maybeItems || (typeof kindOrItems === 'string' ? [] : kindOrItems) || [];
  const vstats = $('#vstats');
  if (!vstats) return;
  let verts = 0, tris = 0;
  const gids = new Set();
  const walk = o => {
    if (o.geometry?.attributes?.position) {
      verts += o.geometry.attributes.position.count;
      if (o.geometry.index) tris += o.geometry.index.count / 3;
      if (o.userData?.gid != null) gids.add(o.userData.gid);
    }
  };
  for (const it of items) it?.traverse?.(walk);
  if (kind === 'mannequin') {
    let n = 0;
    for (const it of items) it?.traverse?.(o => { if (o.isMesh) n++; });
    vstats.textContent = T('mq.stats', { n, v: verts });
  } else if (!items.length && !root.children.length) {
    vstats.textContent = '';
  } else {
    vstats.textContent = T('viewer.stats', { g: gids.size, v: verts, t: Math.round(tris) }) + '  · tex ' + S.texCache.size;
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

export function highlightGid(gid, on) {
  let meshes = S.groups.get(gid) || [];
  // 假人场景：同一个 gid 会同时挂在身体/上衣/裤子/头盔上。
  // 只点亮「当前样式的当前部位」，其次「当前样式的任意部位」，再退回全部。
  // 注意 userData.style 存的是样式对象，不是名字，比较必须取 .s
  if (meshes.length > 1 && S.cur) {
    const curS = S.cur.s;
    // 先按「主件/子件」对口径：子件模式点亮子件网格，主件模式点亮主件网格
    const wantSub = S.maskMode === 'sub';
    const sameKind = meshes.filter(m => !!m.userData.sub === wantSub);
    if (sameKind.length) meshes = sameKind;
    const byPart = meshes.filter(m => m.userData.style && m.userData.style.s === curS
      && (!S.part || m.userData.part === S.part));
    const byStyle = byPart.length ? byPart : meshes.filter(m => m.userData.style && m.userData.style.s === curS);
    if (byStyle.length) meshes = byStyle;
    else meshes = meshes.filter(m => !m.userData.style);   // 当前样式没这个位 → 只允许身体/头部这类无主网格亮，绝不点亮别的装备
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
  if (!cv || !raycaster) return null;
  const r = cv.getBoundingClientRect();
  ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
  ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(root.children, true);
  // 主件模式：子件网格不可拾取（用户要求「划到子件不该高亮」）；
  // 子件模式：只认子件网格，否则点上去永远点亮主件那半边
  const wantSub = S.maskMode === 'sub';
  for (const h of hits) {
    const isSub = !!h.object.userData?.sub;
    if (isSub !== wantSub) continue;
    if (h.object.userData?.gid != null) return h.object.userData.gid;
  }
  return null;
}

/* 复位相机（切性别/换装备时用） */
function resetPan() { pan.set(0, 0, 0); updateCamera(); }
