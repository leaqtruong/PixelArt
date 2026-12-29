const host = document.getElementById('toasts');

export function toast(message, type = 'info', duration = 4200) {
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.setAttribute('role', type === 'error' ? 'alert' : 'status');
  node.textContent = message;
  host.appendChild(node);

  window.setTimeout(() => {
    node.classList.add('leaving');
    window.setTimeout(() => node.remove(), 220);
  }, duration);
}
