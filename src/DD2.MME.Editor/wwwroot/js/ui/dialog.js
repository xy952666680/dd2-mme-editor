/* 应用内确认框 / 提示框。
   不用浏览器原生的 alert/confirm（会出现 "127.0.0.1:53598 显示" 那种难看框），
   改成和首次启动引导同一个样式：遮罩锁住界面，居中面板 + 确定/取消。
       const ok = await dialogConfirm('清除 X 的全部改动？');
       await dialogAlert('已生成：…'); */

import { el, T } from '../core/util.js';

function host() {
  let h = document.getElementById('dialogHost');
  if (!h) {
    h = el('div', 'gate dialog');
    h.id = 'dialogHost';
    document.body.appendChild(h);
  }
  return h;
}

function open({ title, message, okText, cancelText, danger }) {
  const h = host();
  h.innerHTML = '';
  const box = el('div', 'gatebox dlgbox');
  if (title) box.appendChild(el('h2', null, title));
  const p = el('p', 'dlgmsg');
  p.textContent = message || '';
  box.appendChild(p);

  const row = el('div', 'gaterow');
  let done;
  const promise = new Promise(r => { done = r; });

  // 顺序按 Windows 习惯：确定在左、取消在右
  const ok = el('button', danger ? 'danger' : 'primary', okText || T('common.ok'));
  ok.onclick = () => { close(); done(true); };
  row.appendChild(ok);
  if (cancelText !== null) {
    const cancel = el('button', null, cancelText || T('common.cancel'));
    cancel.onclick = () => { close(); done(false); };
    row.appendChild(cancel);
  }
  box.appendChild(row);
  h.appendChild(box);

  function onKey(e) {
    if (e.key === 'Escape') { close(); done(false); }
    else if (e.key === 'Enter') { close(); done(true); }
  }
  function close() {
    h.classList.remove('show');
    document.removeEventListener('keydown', onKey, true);
  }
  document.addEventListener('keydown', onKey, true);
  h.classList.add('show');
  setTimeout(() => ok.focus(), 0);
  return promise;
}

export function dialogConfirm(message, opt = {}) {
  return open({ title: opt.title || T('common.confirmTitle'), message, okText: opt.okText, cancelText: opt.cancelText === undefined ? '' : opt.cancelText, danger: opt.danger });
}

export function dialogAlert(message, opt = {}) {
  return open({ title: opt.title || T('common.noticeTitle'), message, okText: opt.okText || T('common.ok'), cancelText: null });
}

export function dialogPrompt(message, defaultValue = '', opt = {}) {
  // 只在没有原生对话框的场合用（浏览器调试）；正常走 C# 的原生对话框
  return dialogConfirm(message, { ...opt, cancelText: '' }).then(ok => ok ? (defaultValue || '') : null);
}

/* 多按钮对话框：buttons = [{ label, value, primary?, danger? }]，返回被点按钮的 value（Esc = null）
      const act = await dialogChoice('…', { buttons: [
        { label: '打开目录', value: 'open' },
        { label: '重试', value: 'retry', primary: true },
        { label: '取消', value: 'cancel' } ] }); */
export function dialogChoice(message, opt = {}) {
  const h = host();
  h.innerHTML = '';
  const box = el('div', 'gatebox dlgbox');
  if (opt.title || T('common.confirmTitle')) box.appendChild(el('h2', null, opt.title || T('common.confirmTitle')));
  const p = el('p', 'dlgmsg');
  p.textContent = message || '';
  box.appendChild(p);

  const row = el('div', 'gaterow');
  let done;
  const promise = new Promise(r => { done = r; });
  let first = null;

  for (const b of (opt.buttons || [])) {
    const btn = el('button', b.danger ? 'danger' : (b.primary ? 'primary' : null), b.label);
    btn.onclick = () => { close(); done(b.value); };
    row.appendChild(btn);
    if (!first) first = btn;
  }
  box.appendChild(row);
  h.appendChild(box);

  function onKey(e) {
    if (e.key === 'Escape') { close(); done(null); }
    else if (e.key === 'Enter' && opt.enterValue !== undefined) { close(); done(opt.enterValue); }
  }
  function close() {
    h.classList.remove('show');
    document.removeEventListener('keydown', onKey, true);
  }
  document.addEventListener('keydown', onKey, true);
  h.classList.add('show');
  setTimeout(() => (row.querySelector('.primary') || first)?.focus(), 0);
  return promise;
}
