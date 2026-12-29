import { api } from '../api.js';

export const utilityTool = {
  id: 'utility',
  label: 'Utility',
  glyph: '◐',
  title: 'Palette & cleanup utilities',
  blurb: 'Reduce colors onto a fixed palette, or remove a background with PixelLab. Useful for making assets game-ready.',
  actionLabel: 'Run utility',
  successMessage: 'Utility finished.',
  fields: [
    {
      name: 'operation',
      type: 'select',
      label: 'Operation',
      options: [
        { value: 'reduce-colors', label: 'Reduce colors' },
        { value: 'remove-background', label: 'Remove background' },
      ],
    },
    {
      name: 'image',
      type: 'image',
      label: 'Image',
      useSelected: true,
    },
    {
      name: 'provider',
      type: 'provider',
      label: 'Provider',
      half: true,
      only: ['local', 'pixellab'],
      value: 'local',
      hint: 'Remove background always uses PixelLab.',
    },
    { name: 'palette', type: 'palette', label: 'Palette (overrides color count)', half: true },
    { name: 'numColors', type: 'number', label: 'Colors', half: true, min: 2, max: 256, value: 16 },
    {
      name: 'dithering',
      type: 'select',
      label: 'Dithering',
      half: true,
      options: [
        { value: 'none', label: 'None' },
        { value: '2x2', label: '2×2' },
        { value: '4x4', label: '4×4' },
        { value: '8x8', label: '8×8' },
      ],
    },
    {
      name: 'backgroundRemovalTask',
      type: 'select',
      label: 'Background removal',
      half: true,
      options: [
        { value: 'remove_simple_background', label: 'Simple background' },
        { value: 'remove_complex_background', label: 'Complex edges' },
      ],
    },
    { name: 'text', type: 'text', label: 'Foreground hint (optional)', placeholder: 'e.g. red robot' },
  ],
  run(values) {
    if (!values.image) throw new Error('Add an image first.');
    return api.tools.utility({
      operation: values.operation,
      image: values.image,
      provider: values.provider,
      palette: values.palette,
      numColors: Number(values.numColors),
      dithering: values.dithering,
      backgroundRemovalTask: values.backgroundRemovalTask,
      text: values.text,
    });
  },
};
