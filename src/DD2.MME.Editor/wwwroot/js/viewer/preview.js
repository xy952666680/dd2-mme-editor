/* 预览网关：给「不是编辑器自己」的调用方（批量替换等）用。
   调用方只传数据（网格名、材质名、要藏哪些组、聚焦哪个组），
   不碰 THREE、不碰 root、不自己套贴图 —— 这样渲染结果一定和编辑器里看到的一模一样。

   编辑器自己的 loadMesh 有额外逻辑（子件拼接、editGroup、材质候选），
   它内部也走 buildGeometry/show/applyTextures 这套，路径同源。 */

import { S } from '../core/state.js';
import { fetchMeshData, buildGeometry, registerGroups, applyTextures } from './mesh.js';
import { show, frameAll, highlightGid } from './scene.js';

let seq = 0;

/* opt = { name, material?, mask?, hidden?: Set<gid>, focus?: gid } */
export async function previewMesh(opt = {}) {
  // mask 默认关：MaskMap 会把金属度顶到 1，没有环境贴图时整片发黑
  const { name, material = null, mask = false, hidden = null, focus = null } = opt;
  if (!name) return null;

  const my = ++seq;
  const d = await fetchMeshData(name);
  if (my !== seq || !d) return null;       // 已被更新的请求取代

  const group = buildGeometry(d);
  show('edit', [group]);
  registerGroups(group);
  frameAll();

  if (material) {
    try { await applyTextures(d, material, group, group.children, { mask }); }
    catch (e) { /* 贴图缺失就保留分组色 */ }
    if (my !== seq) return null;
  }
  // 没有 albedo 的组：按编辑器同样口径给中性灰，别留成紫色块
  for (const m of group.children) {
    if (m.material && !m.material.map) {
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

  const stat = document.getElementById('vstats');
  if (stat) stat.textContent = name + '  ·  ' + (d.groups?.length || 0) + ' 网格';
  return { data: d, group };
}

/* 某个网格有哪些组（调用方只拿 gid 数组，不碰网格结构） */
export async function groupIdsOf(name) {
  if (!name) return [];
  const d = await fetchMeshData(name);
  if (!d || !d.groups) return [];
  return [...new Set(d.groups.map(g => g.gid))].sort((a, b) => a - b);
}

/* 清掉预览（退出批量时用） */
export function clearPreview() {
  seq++;
  show('edit', []);
}
