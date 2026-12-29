import { api } from '../api.js';

export const tilesetTool = {
  id: 'tileset',
  label: 'Tileset',
  glyph: '▦',
  title: 'Build a connected tileset',
  blurb: 'Describe two terrains and PixelLab generates a Wang tileset whose edges line up - ready for top-down maps.',
  actionLabel: 'Generate tileset',
  successMessage: 'Tileset generated.',
  requires: 'pixellab',
  fields: [
    {
      name: 'lowerDescription',
      type: 'text',
      label: 'Lower terrain',
      placeholder: 'deep blue ocean water with gentle waves',
    },
    {
      name: 'upperDescription',
      type: 'text',
      label: 'Upper terrain',
      placeholder: 'golden sandy beach',
    },
    {
      name: 'transitionDescription',
      type: 'text',
      label: 'Transition (optional)',
      placeholder: 'wet sand with foam',
    },
    {
      name: 'tileSize',
      type: 'select',
      label: 'Tile size',
      half: true,
      value: '16',
      options: [
        { value: '16', label: '16 px' },
        { value: '24', label: '24 px (standard)' },
        { value: '32', label: '32 px' },
        { value: '64', label: '64 px (pro)' },
      ],
    },
    {
      name: 'mode',
      type: 'select',
      label: 'Quality',
      half: true,
      options: [
        { value: 'standard', label: 'Standard' },
        { value: 'pro', label: 'Pro (richer, needs plan)' },
      ],
    },
    {
      name: 'transitionSize',
      type: 'select',
      label: 'Transition size',
      half: true,
      value: '0',
      options: [
        { value: '0', label: '0 - flat' },
        { value: '0.25', label: '0.25 - low bank' },
        { value: '0.5', label: '0.5 - low wall' },
        { value: '1', label: '1.0 - full wall' },
      ],
    },
    {
      name: 'shapeStyle',
      type: 'select',
      label: 'Boundary style',
      half: true,
      options: [
        { value: 'round', label: 'Round' },
        { value: 'square', label: 'Square' },
      ],
    },
    {
      name: 'view',
      type: 'select',
      label: 'Camera view',
      half: true,
      options: [
        { value: 'high top-down', label: 'High top-down' },
        { value: 'low top-down', label: 'Low top-down' },
        { value: 'side', label: 'Side' },
      ],
    },
    { name: 'seed', type: 'number', label: 'Seed', half: true, placeholder: 'random' },
  ],
  run(values) {
    return api.tools.tileset({
      lowerDescription: values.lowerDescription,
      upperDescription: values.upperDescription,
      transitionDescription: values.transitionDescription,
      tileSize: Number(values.tileSize),
      mode: values.mode,
      transitionSize: Number(values.transitionSize),
      shapeStyle: values.shapeStyle,
      view: values.view,
      seed: values.seed,
    });
  },
};
