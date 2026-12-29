import { initGallery } from '../gallery.js';
import { initPreview } from '../preview.js';
import { initSite } from '../site.js';
import { selectImage } from '../state.js';
import { toast } from '../toast.js';

async function boot() {
  initPreview();
  initGallery();

  const site = await initSite({ withPalettes: true, withGallery: true });
  if (site.gallery.length) selectImage(site.gallery[0]);
}

boot().catch((error) => {
  toast(`Could not load the Studio: ${error.message}`, 'error', 8000);
});
