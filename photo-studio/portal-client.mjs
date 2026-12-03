export const categories = Object.freeze({
  manicure: 'Manicure', pedicure: 'Pedicure', 'builder-gel': 'Builder gel',
  dip: 'Dip powder', acrylic: 'Acrylic', 'nail-art': 'Nail art', other: 'Other / not sure',
});
const MAX_ORIGINAL = 35 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;
const ENDPOINT = '/photo-studio/api/photos';
const SESSION_MSG = 'Your sign-in may have expired. Reload this page, sign in, and try again.';
const ALLOWED_PREVIEWS = /^image\/(avif|jpeg|png|webp|gif|heic|heif)$/i;

export function scaledDimensions(width, height, bound) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_PIXELS) {
    throw new Error('This photo is too large or unreadable. Try a smaller copy or screenshot.');
  }
  const scale = Math.min(1, bound / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

async function nativeImage(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch { /* Safari may decode a format only through the image element. */ }
  }
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = src;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(src) };
  } catch (error) {
    URL.revokeObjectURL(src);
    throw error;
  }
}

async function mightBeHeic(file) {
  if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return true;
  const prefix = new TextDecoder().decode(await file.slice(0, 40).arrayBuffer());
  return prefix.slice(4, 8) === 'ftyp' && /heic|heix|hevc|hevx|mif1|msf1/.test(prefix.slice(8));
}

async function decode(file) {
  try {
    return await nativeImage(file);
  } catch {
    if (await mightBeHeic(file)) {
      try {
        const { heicTo } = await import('./heic.js');
        const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
        return await nativeImage(jpeg);
      } catch { /* Useful recovery if fallback or file decoding fails. */ }
    }
    throw new Error('Couldn’t read this photo. Try selecting it again or upload a JPEG or screenshot.');
  }
}

async function encode(image, bound, quality, maxBytes) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = scaledDimensions(image.width, image.height, bound);
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Couldn’t resize this photo. Try opening Photo Studio in Safari.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    for (let q = quality; q >= 0.53; q -= 0.10) {
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', q));
      if (jpeg?.type === 'image/jpeg' && jpeg.size <= maxBytes) return jpeg;
    }
    throw new Error('This photo is still too large. Try a smaller copy or screenshot.');
  } finally {
    canvas.width = canvas.height = 1;
  }
}

async function prepare(file) {
  if (!file.size || file.size > MAX_ORIGINAL) throw new Error('Choose a photo under 35 MB.');
  const image = await decode(file);
  let small, large;
  try {
    small = await encode(image, 480, 0.83, 180 * 1024);
    large = await encode(image, 1440, 0.88, 700 * 1024);
  } finally {
    image.release();
  }
  const sourceHash = globalThis.crypto?.subtle ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), byte => byte.toString(16).padStart(2, '0')).join('') : '';
  return { small, large, sourceHash };
}

function create(tag, attrs = {}, label = '') {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  if (label) element.textContent = label;
  return element;
}

function labeled(label, field) {
  const wrapper = create('label', { class: 'field' }, label);
  wrapper.append(field);
  return wrapper;
}

function photoFields(item, context) {
  const category = create('select', { 'aria-label': 'Service for ' + context });
  for (const [value, label] of Object.entries(categories)) category.append(create('option', { value }, label));
  category.value = Object.hasOwn(categories, item.category) ? item.category : 'other';
  const alt = create('input', {
    type: 'text', maxlength: '120', placeholder: 'Example: Pink French tips with floral art',
    'aria-label': 'Description for ' + context,
  });
  alt.value = item.alt || '';
  const fields = create('div', { class: 'photo-fields' });
  fields.append(labeled('Service', category), labeled('Description (optional)', alt));
  return { fields, category, alt };
}

async function request(url, options) {
  let response;
  try { response = await fetch(url, { ...options, credentials: 'same-origin', headers: { Accept: 'application/json', ...options?.headers } }); }
  catch { throw new Error('Couldn’t connect. Check your connection or reload to sign in again.'); }
  if (response.status === 401 || response.status === 403 || response.redirected) throw new Error(SESSION_MSG);
  const isJSON = (response.headers.get('content-type') || '').includes('application/json');
  if (!isJSON && !response.ok) throw new Error('Photo Studio is temporarily unavailable. Try again shortly.');
  if (!isJSON && response.status !== 204) throw new Error(SESSION_MSG);
  const data = isJSON ? await response.json() : {};
  if (!response.ok) {
    const error = new Error(typeof data.error === 'string' ? data.error : 'Something went wrong. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

if (typeof document !== 'undefined') {
  const get = id => document.getElementById(id);
  const form = get('upload');
  const input = get('photos');
  const queue = get('queue');
  const controls = get('publish-controls');
  const consent = get('consent');
  const publish = get('publish');
  const uploadStatus = get('upload-status');
  const library = get('library-list');
  const libraryStatus = get('library-status');
  const refresh = get('refresh');
  const more = get('more');
  let libraryItems = [];
  let nextOffset = null;
  let staged = [];
  let publishing = false;
  let libraryGeneration = 0;
  const report = (element, message, error = false) => {
    element.textContent = message;
    element.dataset.kind = error ? 'error' : 'status';
  };

  function updateControls() {
    controls.hidden = staged.length === 0;
    queue.hidden = !staged.length;
    publish.disabled = publishing || !consent.checked || !staged.length;
    input.disabled = publishing;
    consent.disabled = publishing;
    form.setAttribute('aria-busy', String(publishing));
    queue.querySelectorAll('button, input, select').forEach(element => { element.disabled = publishing; });
  }

  function printable(file) { return (file.name || 'Selected photo').slice(0, 80); }

  function crop(src, alt, loading) {
    const img = create('img', { class: 'thumb', src, alt, width: '69', height: '69', loading, decoding: 'async' });
    img.addEventListener('error', () => img.replaceWith(create('span', { class: 'thumb placeholder' }, 'Photo')));
    return img;
  }

  function release(item) { if (item.url) URL.revokeObjectURL(item.url); }

  function drawQueue() {
    queue.replaceChildren();
    for (const item of staged) {
      const name = printable(item.file);
      const row = create('li');
      const card = create('div', { class: 'card' });
      const detail = create('div', { class: 'detail' });
      const preview = item.url ? crop(item.url, '', 'lazy') : create('span', { class: 'thumb placeholder', 'aria-hidden': 'true' }, 'Photo');
      const title = create('p', {}, name);
      const options = create('details');
      options.append(create('summary', {}, 'Add service or description'));
      const { fields, category, alt } = photoFields(item, name);
      category.addEventListener('change', () => { item.category = category.value; });
      alt.addEventListener('input', () => { item.alt = alt.value; });
      options.append(fields);
      const remove = create('button', { class: 'outline', type: 'button', 'aria-label': 'Remove ' + name + ' from selection' }, 'Remove');
      remove.addEventListener('click', () => {
        const index = staged.indexOf(item);
        staged.splice(index, 1);
        release(item);
        drawQueue();
        (queue.querySelectorAll('button')[Math.min(index, staged.length - 1)] || input).focus();
      });
      detail.append(title, options, remove);
      if (item.error) detail.append(create('p', { class: 'notice', 'data-kind': 'error' }, item.error));
      card.append(preview, detail);
      row.append(card);
      queue.append(row);
    }
    updateControls();
  }

  input.addEventListener('change', () => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    staged.forEach(release);
    staged = files.slice(0, 10).map(file => ({
      file, category: 'other', alt: '',
      url: (ALLOWED_PREVIEWS.test(file.type) || /\.hei[cf]$/i.test(file.name)) && file.size <= MAX_ORIGINAL ? URL.createObjectURL(file) : null,
    }));
    consent.checked = false;
    drawQueue();
    report(uploadStatus, files.length > 10 ? 'Only the first 10 photos were selected. Add the rest in a second batch.' : staged.length + (staged.length === 1 ? ' photo selected.' : ' photos selected.'));
  });
  consent.addEventListener('change', updateControls);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (publishing || !consent.checked || !staged.length) return;
    publishing = true;
    updateControls();
    let posted = 0, duplicates = 0;
    const failed = [];
    try {
      for (const [index, item] of staged.entries()) {
        report(uploadStatus, 'Preparing photo ' + (index + 1) + ' of ' + staged.length + '…');
        try {
          const { small, large, sourceHash } = await prepare(item.file);
          const body = new FormData();
          body.set('small', small, 'preview.jpg');
          body.set('large', large, 'photo.jpg');
          if (sourceHash) body.set('sourceHash', sourceHash);
          body.set('category', item.category);
          if (item.alt.trim()) body.set('alt', item.alt.trim());
          body.set('consent', 'yes');
          report(uploadStatus, 'Publishing photo ' + (index + 1) + ' of ' + staged.length + '…');
          await request(ENDPOINT, { method: 'POST', body });
          posted++;
          release(item);
        } catch (error) {
          if (error.status === 409) {
            duplicates++;
            release(item);
          } else {
            item.error = error.message;
            failed.push(item);
          }
        }
      }
    } finally {
      staged = failed;
      publishing = false;
      if (!failed.length) consent.checked = false;
      drawQueue();
      const summary = [posted ? posted + (posted === 1 ? ' photo published.' : ' photos published.') : '',
        duplicates ? duplicates + (duplicates === 1 ? ' duplicate skipped.' : ' duplicates skipped.') : '',
        failed.length ? 'Couldn’t publish ' + failed.length + (failed.length === 1 ? ' photo.' : ' photos.') + ' See the details next to each photo.' : ''].filter(Boolean).join(' ');
      report(uploadStatus, summary, !!failed.length);
      if (posted || duplicates) void loadLibrary();
    }
  });

  function localThumbnail(input) {
    if (typeof input !== 'string') return null;
    try {
      const url = new URL(input, location.origin);
      return url.origin === location.origin && url.protocol === location.protocol ? url.href : null;
    } catch { return null; }
  }

  async function changePhoto(photo, method, body, container, action) {
    const buttons = [...container.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    try {
      const result = await request(ENDPOINT + '/' + encodeURIComponent(photo.id), {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      if (method === 'DELETE') {
        const index = libraryItems.findIndex(row => row.id === photo.id);
        if (index !== -1) {
          libraryItems.splice(index, 1);
          if (nextOffset !== null) nextOffset = Math.max(0, nextOffset - 1);
        }
        drawLibrary(libraryItems);
        (library.children[Math.min(index, libraryItems.length - 1)]?.querySelector('[data-action="visibility"]') || refresh).focus();
      } else if (result.photo?.id === photo.id) {
        libraryItems = libraryItems.map(row => row.id === photo.id ? result.photo : row);
        drawLibrary(libraryItems);
        focusPhoto(photo.id, action);
      } else {
        await loadLibrary({ photoId: photo.id, action });
      }
      report(libraryStatus, method === 'DELETE' ? 'Photo deleted.' : body.status === 'hidden' ? 'Photo hidden from the website.' :
        body.status === 'published' ? 'Photo published.' : 'Photo updated.');
    } catch (error) {
      report(libraryStatus, error.message, true);
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  function drawLibrary(photos) {
    library.replaceChildren();
    for (const photo of photos) {
      if (!photo || typeof photo.id !== 'string') continue;
      const hidden = photo.status === 'hidden';
      const deleting = photo.status === 'deleting';
      const li = create('li');
      li.dataset.id = photo.id;
      const card = create('div', { class: 'card' });
      const detail = create('div', { class: 'detail' });
      const thumb = localThumbnail(photo.thumbnail);
      card.append(thumb ? crop(thumb, photo.alt || 'Studio nail work', 'lazy') : create('span', { class: 'thumb placeholder' }, 'Photo'));
      const title = photo.alt || categories[photo.category] || 'Studio nail work';
      detail.append(create('p', {}, title));
      const date = new Date(photo.createdAt);
      detail.append(create('p', { class: 'meta' }, [deleting ? 'Off website · deletion incomplete' : hidden ? 'Hidden' : 'Published',
        photo.featured ? 'Featured' : '', Number.isFinite(date.valueOf()) ? date.toLocaleDateString() : ''].filter(Boolean).join(' · ')));

      const edit = create('details');
      edit.append(create('summary', {}, 'Edit details'));
      const { fields, category, alt } = photoFields(photo, title);
      const feature = create('input', { type: 'checkbox' });
      feature.checked = Boolean(photo.featured);
      const featureLabel = create('label', { class: 'check' });
      featureLabel.append(feature, create('span', {}, 'Feature this photo'));
      const save = create('button', { type: 'button', class: 'outline', 'data-action': 'save' }, 'Save details');
      save.addEventListener('click', () => void changePhoto(photo, 'PATCH', {
        category: category.value, alt: alt.value.trim(), featured: feature.checked,
      }, li, 'save'));
      edit.append(fields, featureLabel, save);
      const tools = create('div', { class: 'tools' });
      const visibility = create('button', { type: 'button', class: 'quiet', 'data-action': 'visibility', 'aria-label': (hidden ? 'Publish ' : 'Hide ') + title }, hidden ? 'Publish' : 'Hide');
      visibility.addEventListener('click', () => void changePhoto(photo, 'PATCH', { status: hidden ? 'published' : 'hidden' }, li, 'visibility'));
      const remove = create('button', { type: 'button', class: 'outline danger', 'data-action': 'delete', 'aria-label': 'Delete ' + title }, 'Delete');
      remove.addEventListener('click', () => {
        if (window.confirm('Permanently delete this photo? To take it off the website but keep a copy, choose Hide instead.')) {
          void changePhoto(photo, 'DELETE', null, li, 'delete');
        }
      });
      if (deleting) {
        remove.textContent = 'Retry deletion';
        remove.setAttribute('aria-label', 'Retry deletion of ' + title);
      } else {
        tools.append(visibility);
        detail.append(edit);
      }
      tools.append(remove);
      detail.append(tools);
      card.append(detail);
      li.append(card);
      library.append(li);
    }
  }

  function focusPhoto(photoId, action) {
    const matched = [...library.children].find(row => row.dataset.id === photoId);
    if (action === 'save' && matched) matched.querySelector('summary')?.focus();
    else (matched?.querySelector('[data-action="' + action + '"]') || refresh).focus();
  }

  async function loadLibrary(focus, older = false) {
    if (older && nextOffset === null) return;
    const generation = ++libraryGeneration;
    refresh.disabled = more.disabled = true;
    report(libraryStatus, 'Loading photos…');
    try {
      const data = await request(ENDPOINT + (older ? '?offset=' + nextOffset : ''), { cache: 'no-store' });
      if (generation !== libraryGeneration) return;
      if (!Array.isArray(data.photos)) throw new Error('Couldn’t read the library. Try refreshing.');
      const previousLength = older ? libraryItems.length : 0;
      libraryItems = [...new Map([...(older ? libraryItems : []), ...data.photos].filter(photo => typeof photo?.id === 'string').map(photo => [photo.id, photo])).values()];
      nextOffset = Number.isInteger(data.nextOffset) && data.nextOffset >= 0 ? data.nextOffset : null;
      more.hidden = nextOffset === null;
      drawLibrary(libraryItems);
      report(libraryStatus, !libraryItems.length ? 'No studio photos yet.' : older ? data.photos.length + ' older photos loaded.' : '');
      if (focus) focusPhoto(focus.photoId, focus.action);
      if (older) (library.children[previousLength]?.querySelector('summary') || refresh).focus();
    } catch (error) {
      if (generation !== libraryGeneration) return;
      report(libraryStatus, error.message, true);
    } finally {
      if (generation === libraryGeneration) refresh.disabled = more.disabled = false;
    }
  }

  more.addEventListener('click', () => void loadLibrary(null, true));
  refresh.addEventListener('click', () => void loadLibrary());
  updateControls();
  void loadLibrary();
}
