// Images in what you write: paste a screenshot (⌘V), drop image files, or pick them with an "add image" button, into
// any <textarea data-images>. Each shows as a thumbnail you can remove (✕) or open full size, and is uploaded once
// straight away (POST /api/images), scaled down first to what Claude reads (at most 1568px on the long side, and
// small enough to send). The text box's form sends the ids along: WB.images.ready(textarea) waits for any uploads
// still going and gives the ids; WB.images.clear(textarea) empties it once sent. WB.images.html(ids) shows sent
// images (they open in the image viewer), and <WB.images.Shots ids/> is the same in a component.
// The thumbnails go in the element named by the textarea's data-images-strip (an id), else right after it. Pasting
// works in the text box itself; dropping works anywhere in the form, comment or chat around it.

(() => {
  const { html, Icon } = WB.ui;
  const MAX_EDGE = 1568;
  const MAX_BYTES = 3.5 * 1024 * 1024;
  const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  const attached = new WeakMap();

  const url = (id) => `/api/images/${encodeURIComponent(id)}`;
  const listOf = (textarea) => {
    if (!attached.has(textarea)) attached.set(textarea, []);
    return attached.get(textarea);
  };

  // Reading and shrinking

  const asDataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("That image couldn't be read."));
    reader.readAsDataURL(blob);
  });

  const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

  // As it is when it's already small enough; else drawn smaller, as PNG (sharp text) unless that's still too big.
  async function shrink(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= MAX_BYTES && TYPES.includes(file.type)) return asDataUrl(file);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob = await encode(canvas, 'image/png');
    if (blob.size > MAX_BYTES) blob = await encode(canvas, 'image/jpeg', 0.88);
    return asDataUrl(blob);
  }

  // Attaching

  function add(textarea, files) {
    const images = [...files].filter((file) => file.type.startsWith('image/'));
    for (const file of images) {
      const item = { id: null, preview: URL.createObjectURL(file), name: file.name || 'Screenshot', textarea };
      item.upload = shrink(file)
        .then((dataUrl) => WB.api('/api/images', { dataUrl }))
        .then((saved) => { item.id = saved.id; })
        .catch((error) => {
          remove(item.textarea, item);
          WB.toast(WB.esc(error.message), 'error');
        })
        .finally(() => { if (item.textarea) render(item.textarea); });
      listOf(textarea).push(item);
    }
    render(textarea);
    return images.length;
  }

  function remove(textarea, item) {
    item.failed = true;
    if (!textarea) return;
    const list = listOf(textarea);
    const index = list.indexOf(item);
    if (index >= 0) list.splice(index, 1);
    URL.revokeObjectURL(item.preview);
    render(textarea);
  }

  function strip(textarea) {
    const named = textarea.dataset.imagesStrip && document.getElementById(textarea.dataset.imagesStrip);
    if (named) return named;
    if (!textarea.nextElementSibling?.classList.contains('shot-strip')) {
      const made = document.createElement('div');
      made.className = 'shot-strip';
      made.hidden = true;
      textarea.after(made);
    }
    return textarea.nextElementSibling;
  }

  function Strip({ textarea, list }) {
    return list.map((item) => html`<div class=${`shot${item.id ? '' : ' uploading'}`} title=${item.name} key=${item.preview}>
      <img src=${item.preview} alt="" />
      ${item.id ? null : html`<span class="shot-busy"><span class="spinner"></span></span>`}
      <button type="button" class="shot-remove" title="Remove" onClick=${() => remove(textarea, item)}><${Icon} name="x" /></button>
    </div>`);
  }

  function render(textarea) {
    const host = strip(textarea);
    const list = listOf(textarea);
    host.hidden = !list.length;
    WB.ui.render(html`<${Strip} textarea=${textarea} list=${[...list]} />`, host);
    textarea.dispatchEvent(new CustomEvent('images-changed', { bubbles: true }));
  }

  // The text box an event is about: the one it happened in, else the one in the form, comment or chat around it.
  function target(element) {
    if (element?.matches?.('textarea[data-images]')) return element;
    const area = element?.closest?.('form, .comment-form, .thread, .chat');
    return area?.querySelector('textarea[data-images]:not(:disabled)') || null;
  }

  document.addEventListener('paste', (event) => {
    const textarea = target(event.target);
    const items = [...(event.clipboardData?.items || [])].filter((item) => item.kind === 'file');
    const files = items.length ? items.map((item) => item.getAsFile()).filter(Boolean) : [...(event.clipboardData?.files || [])];
    if (!textarea || !files.length) return;
    if (add(textarea, files)) event.preventDefault();
  });

  document.addEventListener('dragover', (event) => {
    if (![...(event.dataTransfer?.types || [])].includes('Files') || !target(event.target)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    target(event.target).closest('.composer, .comment-form, .thread, .chat-form')?.classList.add('dropping');
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget || !event.currentTarget.contains?.(event.relatedTarget)) {
      document.querySelectorAll('.dropping').forEach((element) => element.classList.remove('dropping'));
    }
  });
  document.addEventListener('drop', (event) => {
    document.querySelectorAll('.dropping').forEach((element) => element.classList.remove('dropping'));
    const textarea = target(event.target);
    if (!textarea || !event.dataTransfer?.files.length) return;
    event.preventDefault();
    add(textarea, event.dataTransfer.files);
    textarea.focus();
  });

  // An "add image" button: <button data-images-pick> next to the text box (or data-images-pick="<textarea id>").
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-images-pick]');
    if (!button) return;
    const textarea = button.dataset.imagesPick ? document.getElementById(button.dataset.imagesPick) : target(button);
    if (!textarea) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = TYPES.join(',');
    input.multiple = true;
    input.onchange = () => {
      add(textarea, input.files);
      textarea.focus();
    };
    input.click();
  });

  WB.images = {
    async ready(textarea) {
      const list = listOf(textarea);
      await Promise.all(list.map((item) => item.upload));
      return list.filter((item) => item.id).map((item) => item.id);
    },
    count: (textarea) => listOf(textarea).length,
    clear(textarea) {
      listOf(textarea).splice(0).forEach((item) => URL.revokeObjectURL(item.preview));
      render(textarea);
    },
    // Takes them out of the box, uploads and all, to send or to keep for later: idsOf(items) waits for the uploads, give puts them (back) in one.
    take(textarea) {
      const items = listOf(textarea).splice(0);
      items.forEach((item) => { item.textarea = null; });
      if (items.length) render(textarea);
      return items;
    },
    give(textarea, items) {
      const left = items.filter((item) => !item.failed);
      left.forEach((item) => { item.textarea = textarea; });
      listOf(textarea).push(...left);
      if (left.length) render(textarea);
    },
    async idsOf(items) {
      await Promise.all(items.map((item) => item.upload));
      return items.filter((item) => item.id).map((item) => item.id);
    },
    // Images uploaded before.
    made: (ids) => ids.map((id) => ({ id, preview: url(id), name: 'Image', upload: Promise.resolve(), textarea: null })),
    html: (ids) => (ids?.length ? `<div class="markdown shots">${ids.map((id) => `<img src="${url(id)}" alt="Image" loading="lazy">`).join('')}</div>` : ''),
    // The same, as a component: <${WB.images.Shots} ids=${ids} />.
    Shots: ({ ids }) => (ids?.length ? html`<div class="markdown shots">${ids.map((id) => html`<img src=${url(id)} alt="Image" loading="lazy" key=${id} />`)}</div>` : null),
  };
})();
