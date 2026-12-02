/* 预览网关：给「不是编辑器自己」的调用方（批量替换等）用。
   装配实现只有一份 —— viewer/mesh.js 的 assemblePreview()。
   调用方只传数据（网格名、材质名、子件、要藏哪些组、聚焦哪个组），
   不碰 THREE / root / applyTextures，画面与编辑器完全同源。 */

import { fetchMeshData, assemblePreview } from './mesh.js';
import { show } from './scene.js';

/* opt = { name, material?, subName?, subMaterial?, mask?, hidden?: Set<gid>, focus?: gid } */
export async function previewMesh(opt = {}) {
  const res = await assemblePreview({ mask: false, fit: true, ...opt });
  const stat = document.getElementById('vstats');
  if (stat && res?.data) {
    stat.textContent = opt.name + '  ·  ' + (res.data.groups?.length || 0) + ' 网格'
      + (res.subData ? ' + 子 ' + (res.subData.groups?.length || 0) : '');
  }
  return res;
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
  show('edit', []);
}
