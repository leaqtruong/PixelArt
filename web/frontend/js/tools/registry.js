import { createTool } from './create.js';
import { backgroundTool } from './background.js';
import { characterTool } from './character.js';
import { civitaiTool } from './civitai.js';
import { animateTool } from './animate.js';
import { tilesetTool } from './tileset.js';
import { editTool } from './edit.js';
import { convertTool } from './convert.js';
import { utilityTool } from './utilities.js';

export const tools = [
  createTool,
  backgroundTool,
  characterTool,
  civitaiTool,
  animateTool,
  tilesetTool,
  editTool,
  convertTool,
  utilityTool,
];

export function getTool(id) {
  return tools.find((tool) => tool.id === id) || tools[0];
}
