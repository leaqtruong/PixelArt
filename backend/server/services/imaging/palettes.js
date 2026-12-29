export const PALETTES = {
  none: { id: 'none', name: 'Auto (no palette lock)', colors: [] },
  gameboy: {
    id: 'gameboy',
    name: 'Game Boy',
    colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  },
  pico8: {
    id: 'pico8',
    name: 'PICO-8',
    colors: [
      '#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
      '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa',
    ],
  },
  nes: {
    id: 'nes',
    name: 'NES',
    colors: [
      '#000000', '#fcfcfc', '#bcbcbc', '#7c7c7c', '#a4e4fc', '#3cbcfc', '#0078f8', '#0000fc',
      '#b8b8f8', '#6888fc', '#0058f8', '#f8b8f8', '#f878f8', '#e40058', '#f83800', '#fca044',
      '#f8b800', '#fce0a8', '#b8f818', '#58d854', '#00b800', '#00a800', '#006800', '#005800',
    ],
  },
  cga: {
    id: 'cga',
    name: 'CGA',
    colors: ['#000000', '#55ffff', '#ff55ff', '#ffffff'],
  },
  sweetie16: {
    id: 'sweetie16',
    name: 'Sweetie 16',
    colors: [
      '#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179',
      '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57',
    ],
  },
  endesga32: {
    id: 'endesga32',
    name: 'Endesga 32',
    colors: [
      '#be4a2f', '#d77643', '#ead4aa', '#e4a672', '#b86f50', '#733e39', '#3e2731', '#a22633',
      '#e43b44', '#f77622', '#feae34', '#fee761', '#63c74d', '#3e8948', '#265c42', '#193c3e',
      '#124e89', '#0099db', '#2ce8f5', '#ffffff', '#c0cbdc', '#8b9bb4', '#5a6988', '#3a4466',
      '#262b44', '#181425', '#ff0044', '#68386c', '#b55088', '#f6757a', '#e8b796', '#c28569',
    ],
  },
};

export function getPalette(id) {
  return PALETTES[id] || PALETTES.none;
}

export function listPalettes() {
  return Object.values(PALETTES).map(({ id, name, colors }) => ({ id, name, colors }));
}
