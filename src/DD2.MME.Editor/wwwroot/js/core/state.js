/* 全局状态与 64 位掩码工具。
   规则：只有本文件持有 S；其它模块 import { S } 直接读写字段，
   不许在别处 new 一个状态对象，也不许把 S 存到 window 上。 */

export const S = {
  status: null,
  styles: [], res: [],
  id2name: new Map(), name2id: new Map(),
  meshFiles: new Set(),       // /api/meshes：游戏里真实存在的网格（皮肤名不混进来）
  crossGender: true,          // 改一个性别时另一性别同步（顶栏开关，默认开）
  flags: {}, present: {},
  cat: 'Tops', gen: 'all', q: '',
  cur: null, part: null, maskMode: 'main',
  // 主件显示子件网格：默认勾选（换新键名，避免旧 localStorage 里的 0 把默认值压掉）
  showSubMesh: localStorage.getItem('mmShowSubMesh') !== '0',
  mesh: null,
  meshName: null,
  meshMissing: null,        // null | 'sub' | 'none'
  meshFallback: false,
  groups: new Map(),        // gid -> [THREE.Mesh]
  hoverGid: null,
  matCand: new Map(),       // meshName -> [{mdf2,hit,total}]
  onlyFull: localStorage.getItem('mmFilterFull') !== '0',
  meshFilter: JSON.parse(localStorage.getItem('mmMeshFilter') || '{}'),
  meshComp: new Map(),      // meshName -> {chain, clsp, gpuc}
  deps: new Map(),          // meshName -> /api/deps 解析结果
  texCache: new Map(),      // texName -> THREE.Texture|Promise
  mdfCache: new Map(),      // mdfName -> 材质表
  showTex: localStorage.getItem('mmShowTex') !== '0',
  origAll: [],              // 全部样式的原始值快照（导出差异用）
  mq: { g: null, hair: null, slots: {} },   // 假人：性别/头发/六槽位

  palette: [0x7fb2ff, 0x7fd18d, 0xe0a34a, 0xe06c6c, 0xb98cff, 0x54d6d0, 0xf2a6c0,
            0x9fd3ff, 0xc8e06a, 0xffa07a, 0xa0e0ff, 0xd4a6ff, 0x8ce0b0, 0xffd08a],
};

export const MASK64 = (1n << 64n) - 1n;

export const CAT_PFX = { Tops: 'tops', Pants: 'pants', Helm: 'helm', Mantle: 'mantle', Facewear: 'facewear', Underwear: 'underwear' };

export function toU64(v) {
  if (v === 'U' || v == null || v === '') return null;
  try {
    const s = String(v).trim();
    return BigInt.asUintN(64, BigInt(s));
  } catch { return null; }
}

export const maskHex = m => (m == null ? '—' : '0x' + m.toString(16));
export const maskDec = m => (m == null ? '' : BigInt.asIntN(64, m).toString());
export const maskDecU = m => (m == null ? '' : BigInt.asUintN(64, m).toString());
export const bitOf = gid => (1n << BigInt(gid)) & MASK64;
