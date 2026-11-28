// 轻提示：底部居中，几秒后消失；可带一个“撤销”动作。
const DURATION = 6000;
let host = null;

export function initToasts() {
  host = document.getElementById('toasts');
}

export function toast(message, action = null) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="toast-msg"></span>${action ? '<button class="btn ghost undo" type="button">撤销</button>' : ''}`;
  el.querySelector('.toast-msg').textContent = message;
  host.append(el);

  const dismiss = () => { clearTimeout(timer); el.remove(); };
  const timer = setTimeout(dismiss, action ? DURATION : 3000);
  if (action) {
    el.addEventListener('pointerenter', () => clearTimeout(timer));
    el.querySelector('.undo').addEventListener('click', () => { action(); dismiss(); });
  }
}
