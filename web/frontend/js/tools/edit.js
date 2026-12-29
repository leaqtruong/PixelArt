import { api } from '../api.js';

export const editTool = {
  id: 'edit',
  label: 'Edit',
  glyph: '✎',
  title: 'Edit a sprite with text',
  blurb: 'Describe a change - “give him a red cape” - and PixelLab redraws the sprite while keeping its style and pixel grid.',
  actionLabel: 'Apply edit',
  successMessage: 'Sprite edited.',
  requires: 'pixellab',
  fields: [
    {
      name: 'image',
      type: 'image',
      label: 'Sprite to edit',
      useSelected: true,
      hint: 'Max 256×256, sides a multiple of 4. Use a gallery asset or upload one.',
    },
    {
      name: 'description',
      type: 'textarea',
      label: 'What to change',
      rows: 3,
      maxLength: 500,
      placeholder: 'e.g. give him a red cape, make the armor gold',
    },
    { name: 'width', type: 'number', label: 'Width (optional)', half: true, min: 16, max: 256, value: 64 },
    { name: 'height', type: 'number', label: 'Height (optional)', half: true, min: 16, max: 256, value: 64 },
    { name: 'noBackground', type: 'checkbox', label: 'Transparent background', value: true },
    { name: 'seed', type: 'number', label: 'Seed', placeholder: 'random' },
  ],
  run(values) {
    if (!values.image) throw new Error('Add a sprite to edit first.');
    return api.tools.edit({
      image: values.image,
      description: values.description,
      width: values.width,
      height: values.height,
      noBackground: values.noBackground,
      seed: values.seed,
    });
  },
};
