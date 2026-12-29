export const STYLE_PRESETS = [
  {
    id: 'rpg',
    label: '16-bit RPG',
    prompt: '16-bit SNES pixel art, rich shading, crisp pixels',
    palette: null,
  },
  {
    id: 'gameboy',
    label: 'Game Boy',
    prompt: 'Game Boy handheld pixel art, 4-color green palette, chunky pixels',
    palette: 'gameboy',
  },
  {
    id: 'pico8',
    label: 'PICO-8',
    prompt: 'PICO-8 fantasy console pixel art, limited palette, chunky pixels',
    palette: 'pico8',
  },
  {
    id: 'nes',
    label: 'NES',
    prompt: 'NES 8-bit pixel art, limited palette, crisp blocky pixels',
    palette: 'nes',
  },
  {
    id: 'dark',
    label: 'Dark fantasy',
    prompt: 'dark fantasy pixel art, moody lighting, rich shadows, detailed shading',
    palette: null,
  },
];

export function styleField() {
  return {
    name: 'style',
    type: 'select',
    label: 'Style preset',
    value: 'rpg',
    options: STYLE_PRESETS.map((preset) => ({ value: preset.id, label: preset.label })),
    hint: 'Adds style keywords and applies a matching palette when Palette is on Auto.',
  };
}

export function applyStyle(values) {
  const preset = STYLE_PRESETS.find((item) => item.id === values.style) || STYLE_PRESETS[0];
  const palette = values.palette && values.palette !== 'none'
    ? values.palette
    : (preset.palette || 'none');
  const basePrompt = String(values.prompt || '').trim();
  return {
    prompt: `${basePrompt}${basePrompt ? ', ' : ''}${preset.prompt}`,
    palette,
  };
}
