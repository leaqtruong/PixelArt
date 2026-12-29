export const state = {
  provider: 'local',
  busy: false,
  providers: [],
  palettes: [],
  civitaiModels: [],
  gallery: [],
  galleryFilter: 'all',
  selected: null,
};

const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setState(patch) {
  Object.assign(state, patch);
  for (const listener of listeners) listener(state);
}

export function selectImage(item) {
  setState({ selected: item || null });
}

export function getProviderInfo(id = state.provider) {
  return state.providers.find((provider) => provider.id === id) || null;
}

export function providerAvailable(id) {
  return Boolean(state.providers.find((provider) => provider.id === id)?.available);
}
