export function getParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

export function setParam(name, value, fallback = null) {
  const params = new URLSearchParams(window.location.search);
  const isDefault = value === null || value === undefined || value === '' || value === fallback;
  if (isDefault) params.delete(name);
  else params.set(name, String(value));
  const query = params.toString();
  const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', next);
}
