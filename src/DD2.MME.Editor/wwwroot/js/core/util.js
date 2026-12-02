/* 基础 DOM 与文案工具。所有模块都可以 import，本文件不依赖任何其它模块。 */

export const $ = (s, r) => (r || document).querySelector(s);
export const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

export const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};

/* 文案：I18N 是 i18n.js 提供的全局对象 */
export const T = (k, v) => I18N.t(k, v);

/* 空贴图路径判断（NullWhite / NullBlack / NullNormal），纯字符串逻辑，与渲染层无关 */
export const isNullTexPath = p => !p || /NullWhite|NullBlack|NullNormal/i.test(p);
