import { state } from './state.js';
import { toast } from './toast.js';

export function buildToolForm(tool, onSubmit) {
  const form = document.createElement('form');
  form.className = 'tool-form';
  form.noValidate = true;

  if (tool.requires === 'pixellab') {
    const pixellab = state.providers.find((provider) => provider.id === 'pixellab');
    if (!pixellab?.available) {
      const notice = document.createElement('div');
      notice.className = 'notice warn';
      notice.textContent = 'PixelLab Cloud needs a token. Add PIXELLAB_TOKEN to the API environment to use this tool.';
      form.appendChild(notice);
    }
  }

  let grid = null;
  let checks = null;

  for (const field of tool.fields) {
    if (field.type === 'section') {
      const section = document.createElement('div');
      section.className = 'form-section';
      section.textContent = field.label;
      form.appendChild(section);
      grid = null;
      checks = null;
      continue;
    }

    if (field.type === 'checkbox') {
      if (!checks) {
        checks = document.createElement('div');
        checks.className = 'check-row';
        form.appendChild(checks);
      }
      checks.appendChild(renderCheckbox(field));
      grid = null;
      continue;
    }

    checks = null;
    const node = renderField(field);

    if (field.half) {
      if (!grid) {
        grid = document.createElement('div');
        grid.className = 'grid-2';
        form.appendChild(grid);
      }
      grid.appendChild(node);
    } else {
      grid = null;
      form.appendChild(node);
    }
  }

  const button = document.createElement('button');
  button.type = 'submit';
  button.className = 'btn primary run-btn';
  button.textContent = tool.actionLabel || 'Generate';
  form.appendChild(button);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit(collectValues(tool, form), button);
  });

  return form;
}

function renderField(field) {
  const wrap = document.createElement('div');
  wrap.className = 'field';

  const label = document.createElement('span');
  label.textContent = field.label;
  wrap.appendChild(label);

  if (field.type === 'image') {
    wrap.appendChild(buildImagePicker(field));
  } else if (field.type === 'textarea') {
    const input = document.createElement('textarea');
    input.name = field.name;
    input.setAttribute('aria-label', field.label);
    input.rows = field.rows || 3;
    input.maxLength = field.maxLength || 2000;
    input.placeholder = field.placeholder || '';
    input.value = field.value || '';
    wrap.appendChild(input);
    if (field.suggestions?.length) wrap.appendChild(buildSuggestions(field, input));
  } else if (field.type === 'select') {
    const select = document.createElement('select');
    select.name = field.name;
    select.setAttribute('aria-label', field.label);
    for (const option of field.options || []) {
      const node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      select.appendChild(node);
    }
    select.value = String(field.value ?? select.options[0]?.value ?? '');
    wrap.appendChild(select);
  } else if (field.type === 'checkbox') {
    wrap.appendChild(renderCheckbox(field));
  } else if (field.type === 'provider') {
    wrap.appendChild(buildProviderSelect(field));
  } else if (field.type === 'palette') {
    wrap.appendChild(buildPaletteSelect(field));
  } else if (field.type === 'civitai-model') {
    wrap.appendChild(buildCivitaiModelSelect(field));
  } else {
    const input = document.createElement('input');
    input.type = field.type === 'number' ? 'number' : 'text';
    input.name = field.name;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', field.label);
    if (field.type === 'number') {
      if (field.min !== undefined) input.min = field.min;
      if (field.max !== undefined) input.max = field.max;
      input.step = field.step ?? 1;
      input.inputMode = field.step && !Number.isInteger(field.step) ? 'decimal' : 'numeric';
    }
    input.placeholder = field.placeholder || '';
    input.value = field.value ?? '';
    wrap.appendChild(input);
  }

  if (field.hint) {
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = field.hint;
    wrap.appendChild(hint);
  }

  return wrap;
}

function renderCheckbox(field) {
  const label = document.createElement('label');
  label.className = 'check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.name = field.name;
  input.checked = Boolean(field.value);
  const text = document.createElement('span');
  text.textContent = field.label;
  label.append(input, text);
  return label;
}

function buildProviderSelect(field) {
  const select = document.createElement('select');
  select.name = field.name;
  select.setAttribute('aria-label', field.label);
  const allowed = field.only || ['pixellab', 'local'];
  const providers = state.providers.filter((provider) => allowed.includes(provider.id));
  const list = providers.length ? providers : [{ id: 'local', name: 'PixelForge Engine', available: true }];

  for (const provider of list) {
    const option = document.createElement('option');
    option.value = provider.id;
    option.textContent = provider.id === 'pixellab' && !provider.available
      ? 'PixelLab Cloud (token required)'
      : provider.name;
    select.appendChild(option);
  }

  const preferred = list.find((provider) => provider.id === state.provider && provider.available)
    || list.find((provider) => provider.available)
    || list.find((provider) => provider.id === 'local')
    || list[0];
  select.value = field.value || preferred.id;
  return select;
}

function buildPaletteSelect(field) {
  const select = document.createElement('select');
  select.name = field.name;
  select.setAttribute('aria-label', field.label);
  if (!state.palettes.length) {
    const fallback = document.createElement('option');
    fallback.value = 'none';
    fallback.textContent = 'Auto (no palette lock)';
    select.appendChild(fallback);
  }
  for (const palette of state.palettes) {
    const option = document.createElement('option');
    option.value = palette.id;
    option.textContent = palette.name;
    select.appendChild(option);
  }
  select.value = field.value || 'none';
  return select;
}

function buildCivitaiModelSelect(field) {
  const select = document.createElement('select');
  select.name = field.name;
  select.setAttribute('aria-label', field.label);

  const modelType = field.modelType || 'lora';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = modelType === 'checkpoint' ? 'Default SDXL base' : 'None';
  select.appendChild(none);

  const models = (state.civitaiModels || []).filter((model) => model.type === modelType);
  for (const model of models) {
    const option = document.createElement('option');
    option.value = model.id;
    const version = model.versionName ? ` ${model.versionName}` : '';
    const words = model.trainedWords?.length ? ` · ${model.trainedWords.slice(0, 2).join(', ')}` : '';
    option.textContent = `${model.name}${version}${words}`.slice(0, 110);
    select.appendChild(option);
  }
  select.value = field.value || '';
  return select;
}

function buildSuggestions(field, input) {
  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const suggestion of field.suggestions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = suggestion.label;
    button.addEventListener('click', () => {
      input.value = suggestion.prompt;
      input.focus();
    });
    chips.appendChild(button);
  }
  return chips;
}

function buildImagePicker(field) {
  const wrapper = document.createElement('div');
  wrapper.className = 'image-picker';
  wrapper.dataset.field = field.name;
  wrapper.dataset.value = '';

  const drop = document.createElement('div');
  drop.className = 'image-drop';
  drop.tabIndex = 0;
  drop.setAttribute('role', 'button');
  drop.setAttribute('aria-label', field.label);

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp';
  input.hidden = true;

  const preview = document.createElement('img');
  preview.className = 'hidden';
  preview.alt = 'Selected source';

  const empty = document.createElement('div');
  empty.className = 'image-drop-empty';
  const strong = document.createElement('strong');
  strong.textContent = 'Drop an image';
  const small = document.createElement('span');
  small.textContent = 'or click to browse PNG / JPEG / WebP';
  empty.append(strong, small);

  drop.append(input, preview, empty);

  const setValue = (dataUrl) => {
    wrapper.dataset.value = dataUrl;
    preview.src = dataUrl;
    preview.classList.remove('hidden');
    empty.classList.add('hidden');
  };

  const loadFile = (file) => {
    if (!file?.type.startsWith('image/')) {
      toast('Choose a PNG, JPEG or WebP image.', 'warn');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast('Image is too large (max 25 MB).', 'warn');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setValue(reader.result);
    reader.onerror = () => toast('Could not read that image.', 'error');
    reader.readAsDataURL(file);
  };

  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      input.click();
    }
  });
  input.addEventListener('change', () => {
    if (input.files?.[0]) loadFile(input.files[0]);
  });

  for (const type of ['dragenter', 'dragover']) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add('dragover');
    });
  }
  for (const type of ['dragleave', 'drop']) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.remove('dragover');
    });
  }
  drop.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) loadFile(file);
  });

  wrapper.appendChild(drop);

  if (field.useSelected) {
    const actions = document.createElement('div');
    actions.className = 'picker-actions';
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'mini-btn';
    use.textContent = 'Use selected asset';
    use.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!state.selected) {
        toast('Select an asset in the gallery first.', 'warn');
        return;
      }
      try {
        const response = await fetch(state.selected.url);
        const blob = await response.blob();
        const reader = new FileReader();
        reader.onload = () => setValue(reader.result);
        reader.readAsDataURL(blob);
      } catch {
        toast('Could not load the selected asset.', 'error');
      }
    });
    actions.appendChild(use);
    wrapper.appendChild(actions);
  }

  return wrapper;
}

function collectValues(tool, form) {
  const values = {};
  for (const field of tool.fields) {
    if (field.type === 'section') continue;
    if (field.type === 'image') {
      const picker = form.querySelector(`[data-field="${field.name}"]`);
      values[field.name] = picker?.dataset.value || null;
      continue;
    }
    const element = form.querySelector(`[name="${field.name}"]`);
    if (!element) continue;
    if (field.type === 'checkbox') values[field.name] = element.checked;
    else if (field.type === 'number') values[field.name] = element.value === '' ? null : Number(element.value);
    else values[field.name] = element.value;
  }
  return values;
}
