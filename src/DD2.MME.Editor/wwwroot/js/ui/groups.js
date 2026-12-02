/* 分组的统一口径：颜色、名称、行 DOM、行高亮。
   编辑器（editor/mask.js）、批量替换（batch/replace.js）、3D（viewer/scene.js）
   都用这里，保证「同色 / 同名 / 同一个高亮样式」。 */

import { S, bitOf, maskHex, toU64 } from '../core/state.js';
import { el } from '../core/util.js';

/* ---------- 颜色 ---------- */
export function groupColorHex(gid) {
  return '#' + S.palette[gid % S.palette.length].toString(16).padStart(6, '0');
}
export function groupRGB(gid) {
  const c = S.palette[gid % S.palette.length];
  return { r: (c >> 16) & 255, g: (c >> 8) & 255, b: c & 255 };
}

/* ---------- 名称（位表里有就叫名字，没有就空） ---------- */
const FLAG_TABLE = {
  am: 'TopsAmPartFlags', bd: 'TopsBdPartFlags', bt: 'TopsBtPartFlags', wb: 'TopsWbPartFlags',
  lg: 'PantsLgPartFlags', wl: 'PantsWlPartFlags',
};
export function groupName(gid, part = S.part) {
  const arr = S.flags[FLAG_TABLE[part]];
  if (!arr) return '';
  const hit = arr.find(([n, v]) => toU64(v) === bitOf(gid) && n !== 'ALL');
  return hit ? hit[0] : '';
}

/* ---------- 某个网格有哪些组 ---------- */
export function gidsOf(mesh) {
  if (!mesh || !mesh.groups) return [];
  return [...new Set(mesh.groups.map(g => g.gid))].sort((a, b) => a - b);
}

/* ---------- 行底色（按组色给一层淡色，高亮时同色系加深） ---------- */
export function paintRow(row, gid, baseAlpha = .10) {
  const { r, g, b } = groupRGB(gid);
  row.style.setProperty('--gb', `rgba(${r},${g},${b},${baseAlpha})`);
  row.style.setProperty('--gh', `rgba(${r},${g},${b},0.45)`);
  row.style.setProperty('--ge', `rgb(${r},${g},${b})`);
}

/* ---------- 单行 ----------
   opt = { gid, checked, disabled, sub, alpha, onChange(gid, checked), onHover(gid, bool) } */
export function groupRow(opt) {
  const { gid, checked = false, disabled = false, sub = false, alpha = .10 } = opt;
  const row = el('div', 'gtrow gitem' + (sub ? ' sub' : ''));
  row.dataset.gid = gid;
  if (sub) row.dataset.sub = '1';

  const cell = el('div', 'cell left');
  const cb = el('input');
  cb.type = 'checkbox';
  cb.checked = !!checked;
  cb.disabled = !!disabled;
  if (opt.mode) cb.dataset.mode = opt.mode;
  if (opt.onChange) cb.onchange = () => opt.onChange(gid, cb.checked, cb);
  cell.appendChild(cb);

  const sw = el('span', 'sw');
  sw.style.background = groupColorHex(gid);
  cell.appendChild(sw);
  cell.appendChild(el('span', 'gno', 'G' + gid));
  cell.appendChild(el('span', 'nm', groupName(gid, opt.part)));
  cell.appendChild(el('span', 'v', maskHex(bitOf(gid)).replace(/^0x0+/, '0x')));
  row.appendChild(cell);
  paintRow(row, gid, alpha);

  if (opt.onHover) {
    row.onmouseenter = () => opt.onHover(gid, true);
    row.onmouseleave = () => opt.onHover(gid, false);
  }
  // 整行可点：点名称/色块/位值都能切换勾选（复选框自己会触发 change）
  if (opt.onChange && !disabled) {
    row.classList.add('clk');
    row.onclick = e => {
      if (e.target === cb || e.target.closest('input')) return;
      opt.onChange(gid, !cb.checked, cb);
      cb.checked = !cb.checked;
    };
  }
  return row;
}

/* ---------- 一整列 ---------- */
export function groupList(host, gids, opt = {}) {
  for (const gid of gids) {
    host.appendChild(groupRow({
      gid,
      checked: opt.checked ? opt.checked(gid) : false,
      disabled: opt.disabled,
      sub: opt.sub,
      alpha: opt.alpha,
      part: opt.part,
      mode: opt.mode,
      onChange: opt.onToggle
        ? (g, on, cb) => opt.onToggle(g, on, cb)
        : null,
      onHover: opt.onHover,
    }));
  }
}

/* ---------- 行高亮：编辑器 / 批量 / 其他列表都用这一个入口 ---------- */
export function setRowHighlight(gid, on, scope = document) {
  const rows = scope.querySelectorAll(`.gitem[data-gid="${gid}"], .grow[data-gid="${gid}"]`);
  for (const row of rows) {
    row.classList.toggle('hl', on);
    if (on) row.scrollIntoView({ block: 'nearest' });
  }
}
