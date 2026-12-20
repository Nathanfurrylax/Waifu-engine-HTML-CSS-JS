import { el, icon } from './dom.js';

export function showToast(message, type = 'info', duration = 3200) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const toast = el('div', {
    className: `toast toast--${type}`,
    role: type === 'error' ? 'alert' : 'status',
  },
    el('span', {}, message),
    el('button', {
      type: 'button',
      className: 'btn-ghost btn-sm',
      'aria-label': 'Fermer la notification',
      onClick: () => toast.remove(),
    }, icon('close', 14)),
  );

  root.appendChild(toast);
  window.setTimeout(() => {
    if (toast.parentNode) toast.remove();
  }, duration);
}
