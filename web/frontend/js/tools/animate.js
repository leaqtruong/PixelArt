import { api } from '../api.js';

export const animateTool = {
  id: 'animate',
  label: 'Animate',
  glyph: '▶',
  title: 'Animate a sprite',
  blurb: 'Give PixelLab one frame and describe the motion. It returns a short frame sequence you can preview and export.',
  actionLabel: 'Animate sprite',
  successMessage: 'Animation frames created.',
  requires: 'pixellab',
  fields: [
    {
      name: 'image',
      type: 'image',
      label: 'First frame',
      useSelected: true,
      hint: 'Pick a sprite from the gallery with “Use selected asset”, or upload one (max 256×256).',
    },
    {
      name: 'action',
      type: 'textarea',
      label: 'Action',
      rows: 3,
      placeholder: 'e.g. walking forward, casting a fire spell, idle breathing',
    },
    {
      name: 'frameCount',
      type: 'select',
      label: 'Frame count',
      half: true,
      value: '8',
      options: [4, 6, 8, 10, 12, 14, 16].map((count) => ({ value: String(count), label: `${count} frames` })),
    },
    { name: 'seed', type: 'number', label: 'Seed', half: true, placeholder: 'random' },
    { name: 'noBackground', type: 'checkbox', label: 'Transparent background', value: true },
  ],
  run(values) {
    if (!values.image) throw new Error('Add a first-frame image first.');
    if (!values.action?.trim()) throw new Error('Describe the action first.');
    return api.tools.animate({
      image: values.image,
      action: values.action,
      frameCount: Number(values.frameCount),
      noBackground: values.noBackground,
      seed: values.seed,
    });
  },
};
