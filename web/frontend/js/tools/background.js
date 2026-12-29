import { api } from '../api.js';
import { civitaiModelFields } from './model-fields.js';
import { applyStyle, styleField } from './style-presets.js';

const ASPECTS = [
  { value: '256x256', label: '256 × 256 - square' },
  { value: '512x288', label: '512 × 288 - 16:9 wide' },
  { value: '384x256', label: '384 × 256 - 3:2' },
  { value: '320x176', label: '320 × 176 - 16:9 small' },
  { value: '192x192', label: '192 × 192 - square small' },
  { value: '128x128', label: '128 × 128 - square tiny' },
];

export const backgroundTool = {
  id: 'background',
  label: 'Background',
  glyph: '▤',
  title: 'Create a game background',
  blurb: 'Generate full-frame pixel-art environments and scenery. Character cutout and transparency are disabled for backgrounds.',
  actionLabel: 'Generate background',
  successMessage: 'Background generated.',
  fields: [
    {
      name: 'prompt',
      type: 'textarea',
      label: 'Background prompt',
      rows: 4,
      placeholder: 'e.g. a misty forest clearing with a stone path, dusk light, pixel art game background',
      suggestions: [
        { label: 'Forest path', prompt: 'a misty forest clearing with a stone path, dusk light' },
        { label: 'Dungeon wall', prompt: 'an ancient dungeon stone wall with torches and moss' },
        { label: 'Night mountains', prompt: 'night sky over snowy mountains with a big moon and stars' },
        { label: 'Grassland', prompt: 'rolling green grassland with distant hills and clouds at noon' },
        { label: 'Tavern', prompt: 'cozy medieval tavern interior with wooden tables and a fireplace' },
      ],
    },
    { name: 'provider', type: 'provider', label: 'Provider', half: true },
    {
      name: 'aspect',
      type: 'select',
      label: 'Canvas size',
      half: true,
      value: '256x256',
      options: ASPECTS,
    },
    styleField(),
    ...civitaiModelFields,
    { name: 'palette', type: 'palette', label: 'Palette', half: true },
    { name: 'seed', type: 'number', label: 'Seed', half: true, placeholder: 'random' },
    {
      name: 'count',
      type: 'select',
      label: 'Variations',
      half: true,
      value: '1',
      options: [
        { value: '1', label: '1' },
        { value: '2', label: '2' },
        { value: '4', label: '4' },
      ],
    },
    { name: 'steps', type: 'number', label: 'Steps', half: true, min: 1, max: 60, value: 20, hint: '20–25 steps for crisp pixel art.' },
    { name: 'guidance', type: 'number', label: 'Guidance', half: true, min: 1, max: 20, step: 0.1, value: 6.5 },
    {
      name: 'quality',
      type: 'select',
      label: 'PixelLab mode',
      half: true,
      options: [
        { value: 'fast', label: 'Standard (Pixen)' },
        { value: 'pro', label: 'Pro (PixelLab Pro)' },
      ],
    },
    { name: 'negativePrompt', type: 'text', label: 'Negative prompt', placeholder: 'characters, text, UI, blurry' },
    { name: 'dither', type: 'checkbox', label: 'Dither palette edges' },
  ],
  run(values) {
    const [width, height] = String(values.aspect || '256x256').split('x').map(Number);
    const styled = applyStyle(values);
    return api.generate({
      kind: 'background',
      provider: values.provider,
      prompt: styled.prompt,
      width,
      height,
      size: Math.max(width, height),
      palette: styled.palette,
      dither: values.dither,
      seed: values.seed,
      steps: values.steps,
      guidance: values.guidance,
      count: Number(values.count),
      quality: values.quality,
      negativePrompt: values.negativePrompt,
      checkpointId: values.checkpointId || undefined,
      civitaiLoraId: values.civitaiLoraId || undefined,
      civitaiLoraScale: Number(values.civitaiLoraScale),
      styleScale: Number(values.styleScale),
      applyTriggers: values.applyTriggers,
    });
  },
};
