import { pixellabProvider } from './pixellab.js';
import { localProvider } from './local.js';

const registry = new Map([
  [pixellabProvider.id, pixellabProvider],
  [localProvider.id, localProvider],
]);

export function getProvider(id) {
  return registry.get(id) || localProvider;
}

export function providerIds() {
  return [...registry.keys()];
}

export async function getProviderStatuses() {
  return Promise.all([...registry.values()].map((provider) => provider.getStatus()));
}
