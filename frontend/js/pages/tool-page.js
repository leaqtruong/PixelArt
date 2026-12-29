import { $, clear } from '../dom.js';
import { providerAvailable, selectImage } from '../state.js';
import { getTool } from '../tools/registry.js';
import { buildToolForm } from '../form.js';
import { runTool } from '../runner.js';
import { initGallery } from '../gallery.js';
import { initPreview } from '../preview.js';
import { initSite } from '../site.js';
import { getParam } from '../url-state.js';
import { toast } from '../toast.js';

async function boot() {
  initPreview();
  initGallery();

  const toolId = document.body.dataset.tool || 'create';
  const tool = getTool(toolId);
  const site = await initSite({ withPalettes: true, withGallery: true, withCivitai: true });

  const title = $('#tool-title');
  const blurb = $('#tool-blurb');
  if (title) title.textContent = tool.title;
  if (blurb) blurb.textContent = tool.blurb;

  const body = $('#tool-body');
  clear(body);
  if (tool.custom && typeof tool.mount === 'function') {
    tool.mount(body);
  } else {
    body.appendChild(buildToolForm(tool, (values, button) => runTool(tool, values, button)));
  }

  const requestedStyle = getParam('style');
  if (requestedStyle) {
    const styleSelect = body.querySelector('select[name="style"]');
    if (styleSelect && [...styleSelect.options].some((option) => option.value === requestedStyle)) {
      styleSelect.value = requestedStyle;
    }
  }

  markLockedTools();
  if (site.gallery.length) selectImage(site.gallery[0]);
}

function markLockedTools() {
  const pixellabReady = providerAvailable('pixellab');
  for (const link of document.querySelectorAll('.tool-rail [data-requires="pixellab"]')) {
    link.classList.toggle('locked', !pixellabReady);
    if (!pixellabReady) {
      link.title = `${link.textContent.trim()} needs a PixelLab token`;
    }
  }
}

boot().catch((error) => {
  toast(`Could not start the studio: ${error.message}`, 'error', 8000);
});
