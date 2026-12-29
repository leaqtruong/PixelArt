import { api } from '../api.js';

export const convertTool = {
  id: 'convert',
  label: 'Convert',
  glyph: '⇄',
  title: 'Convert an image to pixel art',
  blurb: 'Turn a photo or illustration into pixel art. PixelLab uses its trained converter; Fast mode does a deterministic pixelation.',
  actionLabel: 'Convert to pixel art',
  successMessage: 'Image converted.',
  fields: [
    {
      name: 'image',
      type: 'image',
      label: 'Source image',
      useSelected: true,
      hint: 'PNG, JPEG or WebP up to 25 MB.',
    },
    {
      name: 'provider',
      type: 'provider',
      label: 'Converter',
      half: true,
      only: ['pixellab', 'local'],
      value: 'local',
    },
    {
      name: 'outputSize',
      type: 'select',
      label: 'Max size',
      half: true,
      value: '128',
      options: [
        { value: '64', label: '64 px' },
        { value: '128', label: '128 px' },
        { value: '256', label: '256 px' },
        { value: '512', label: '512 px' },
      ],
    },
    { name: 'palette', type: 'palette', label: 'Palette' },
    {
      name: 'strength',
      type: 'number',
      label: 'Faithfulness (PixelLab)',
      half: true,
      min: 0,
      max: 999,
      value: 200,
      hint: '100–300 keeps the source; higher barely transforms it.',
    },
    { name: 'seed', type: 'number', label: 'Seed', half: true, placeholder: 'random' },
    { name: 'dither', type: 'checkbox', label: 'Dither palette edges', value: true },
    { name: 'fixer', type: 'checkbox', label: 'Fixer mode (stay close to source)' },
  ],
  run(values) {
    if (!values.image) throw new Error('Add a source image first.');
    return api.convert({
      provider: values.provider,
      image: values.image,
      outputSize: Number(values.outputSize),
      palette: values.palette,
      dither: values.dither,
      fixer: values.fixer,
      strength: Number(values.strength),
      seed: values.seed,
    });
  },
};
