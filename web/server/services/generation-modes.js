const MODES = {
  character: {
    id: 'character',
    promptSuffix: 'pixel art character sprite, single character, full body, centered, clean silhouette, 16-bit SNES style, crisp pixels, detailed shading, crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing, game asset',
    negativeSuffix: 'multiple characters, group, crowded scene, landscape background, scenery, blurry, soft edges, anti-alias, mixed pixels, 3d render, photo, text, watermark, UI, frame',
  },
  background: {
    id: 'background',
    promptSuffix: 'pixel art game background, environment scenery, wide view, 16-bit SNES style, crisp pixels, detailed pixel-art landscape, crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing, no characters, no text, no UI',
    negativeSuffix: 'character, person, creature, sprite sheet, blurry, soft edges, anti-alias, mixed pixels, 3d render, photo, text, watermark, logo, UI, frame, border',
  },
  item: {
    id: 'item',
    promptSuffix: 'pixel art game item icon, single object only, centered, bold silhouette, clean thick outline, 16-bit SNES style, rich shading, crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing, inventory icon',
    negativeSuffix: 'character, person, creature, humanoid, multiple objects, scene, landscape, background, blurry, soft edges, anti-alias, mixed pixels, 3d render, photo, text, watermark, UI, frame',
  },
  icon: {
    id: 'icon',
    promptSuffix: 'pixel art icon, single simple object only, centered, bold readable silhouette, flat clear shape, 16-bit SNES style, rich shading, crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing, game interface icon',
    negativeSuffix: 'character, person, creature, humanoid, multiple objects, complex scene, landscape, background, blurry, soft edges, anti-alias, mixed pixels, 3d render, photo, text, watermark, UI, frame',
  },
};

export function getGenerationMode(kind) {
  return MODES[kind] || MODES.character;
}

export function applyGenerationMode(request) {
  const mode = getGenerationMode(request.kind);
  const triggers = request.applyTriggers !== false && Array.isArray(request.civitaiTriggers)
    ? request.civitaiTriggers
      .filter((word) => typeof word === 'string' && word.trim())
      .map((word) => word.trim().slice(0, 120))
      .slice(0, 4)
      .join(', ')
    : '';

  const prompt = [triggers, request.prompt, mode.promptSuffix].filter(Boolean).join(', ');
  const negativePrompt = [request.negativePrompt, mode.negativeSuffix].filter(Boolean).join(', ');

  return {
    ...request,
    prompt,
    negativePrompt,
    transparent: mode.id === 'background' ? false : Boolean(request.transparent),
  };
}
