// The image viewer: click any image in a ticket or comment to see it full-window. Pinch or Ctrl/Cmd+scroll zooms at
// the pointer, scroll or drag pans, double-click switches between fit and actual size, and the arrow keys step
// through the other images in the same text. From 200% pixels stay sharp, for close inspection.

(() => {
  const MIN_SCALE = 0.05;
  const MAX_SCALE = 32;
  const STEP = 1.25;

  let viewer = null;

  function open(images, index) {
    close();
    const backdrop = document.createElement('div');
    backdrop.className = 'viewer';
    backdrop.innerHTML = `
      <div class="viewer-bar">
        <span class="viewer-name"></span>
        <span class="viewer-count muted"></span>
        <div class="spacer"></div>
        <button data-viewer="out" title="Zoom out (−)">−</button>
        <span class="viewer-zoom"></span>
        <button data-viewer="in" title="Zoom in (+)">+</button>
        <button data-viewer="fit" title="Fit (0)">Fit</button>
        <button data-viewer="actual" title="Actual size (1)">100%</button>
        <a data-viewer-open target="_blank" rel="noopener" title="Open the image on its own">Open ↗</a>
        <button data-viewer="close" title="Close (Esc)">✕</button>
      </div>
      <div class="viewer-stage">
        <div class="viewer-loading"><span class="spinner"></span> Loading from GitLab…</div>
        <img class="viewer-image" alt="" draggable="false">
        <button class="viewer-nav prev" data-viewer="prev" title="Previous (←)">‹</button>
        <button class="viewer-nav next" data-viewer="next" title="Next (→)">›</button>
      </div>`;
    document.body.append(backdrop);
    viewer = { backdrop, images, index, scale: 1, x: 0, y: 0, fitScale: 1 };
    wire(backdrop);
    show(index);
  }

  function close() {
    if (!viewer) return;
    viewer.backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    viewer = null;
  }

  function show(index) {
    viewer.index = (index + viewer.images.length) % viewer.images.length;
    const source = viewer.images[viewer.index];
    const image = viewer.backdrop.querySelector('.viewer-image');
    viewer.backdrop.querySelector('.viewer-name').textContent = source.alt || source.src.split(/[/=]/).pop();
    viewer.backdrop.querySelector('.viewer-count').textContent = viewer.images.length > 1 ? `${viewer.index + 1} / ${viewer.images.length}` : '';
    viewer.backdrop.querySelector('[data-viewer-open]').href = source.src;
    viewer.backdrop.querySelectorAll('.viewer-nav').forEach((b) => { b.hidden = viewer.images.length < 2; });
    const loading = viewer.backdrop.querySelector('.viewer-loading');
    loading.hidden = false;
    image.style.visibility = 'hidden';
    image.onload = () => {
      loading.hidden = true;
      image.style.visibility = '';
      fit();
    };
    image.onerror = () => {
      loading.textContent = "This image couldn't be loaded from GitLab.";
    };
    image.src = source.src;
  }

  function stageBox() {
    return viewer.backdrop.querySelector('.viewer-stage').getBoundingClientRect();
  }

  function fit() {
    const image = viewer.backdrop.querySelector('.viewer-image');
    const box = stageBox();
    const scale = Math.min(1, (box.width - 40) / image.naturalWidth, (box.height - 40) / image.naturalHeight);
    viewer.fitScale = scale;
    setScale(scale, box.width / 2, box.height / 2, true);
  }

  function actual(pointX, pointY) {
    const box = stageBox();
    setScale(1, pointX ?? box.width / 2, pointY ?? box.height / 2);
  }

  // Zooms so the image point under (pointX, pointY) stays put; `center` lays the image out in the middle.
  function setScale(scale, pointX, pointY, center) {
    const image = viewer.backdrop.querySelector('.viewer-image');
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
    if (center) {
      const box = stageBox();
      viewer.x = (box.width - image.naturalWidth * next) / 2;
      viewer.y = (box.height - image.naturalHeight * next) / 2;
    } else {
      viewer.x = pointX - (pointX - viewer.x) * (next / viewer.scale);
      viewer.y = pointY - (pointY - viewer.y) * (next / viewer.scale);
    }
    viewer.scale = next;
    apply();
  }

  function apply() {
    const image = viewer.backdrop.querySelector('.viewer-image');
    // Sized rather than scaled: browsers smooth a scaled image, which blurs the pixels you zoomed in to inspect.
    image.style.width = `${image.naturalWidth * viewer.scale}px`;
    image.style.height = `${image.naturalHeight * viewer.scale}px`;
    image.style.transform = `translate(${viewer.x}px, ${viewer.y}px)`;
    image.classList.toggle('pixelated', viewer.scale >= 2);
    viewer.backdrop.querySelector('.viewer-zoom').textContent = `${Math.round(viewer.scale * 100)}%`;
  }

  function stagePoint(event) {
    const box = stageBox();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  function wire(backdrop) {
    const stage = backdrop.querySelector('.viewer-stage');

    backdrop.addEventListener('click', (event) => {
      if (viewer.dragged) {
        viewer.dragged = false;
        return;
      }
      const action = event.target.closest('[data-viewer]')?.dataset.viewer;
      const box = stageBox();
      if (action === 'close' || event.target === stage) return close();
      if (action === 'in') return setScale(viewer.scale * STEP, box.width / 2, box.height / 2);
      if (action === 'out') return setScale(viewer.scale / STEP, box.width / 2, box.height / 2);
      if (action === 'fit') return fit();
      if (action === 'actual') return actual();
      if (action === 'prev') return show(viewer.index - 1);
      if (action === 'next') return show(viewer.index + 1);
    });

    // A trackpad pinch arrives as a wheel event with ctrlKey; plain scrolling pans.
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      const [x, y] = stagePoint(event);
      if (event.ctrlKey || event.metaKey) {
        setScale(viewer.scale * Math.exp(-event.deltaY * 0.01), x, y);
      } else {
        viewer.x -= event.deltaX;
        viewer.y -= event.deltaY;
        apply();
      }
    }, { passive: false });

    stage.addEventListener('dblclick', (event) => {
      const [x, y] = stagePoint(event);
      if (Math.abs(viewer.scale - viewer.fitScale) < 0.01 && viewer.fitScale < 1) actual(x, y);
      else fit();
    });

    stage.addEventListener('pointerdown', (event) => {
      if (!event.target.classList.contains('viewer-image')) return;
      event.preventDefault();
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('dragging');
      let lastX = event.clientX;
      let lastY = event.clientY;
      const startX = event.clientX;
      const startY = event.clientY;
      viewer.dragged = false;
      const move = (moveEvent) => {
        if (Math.abs(moveEvent.clientX - startX) + Math.abs(moveEvent.clientY - startY) > 3) viewer.dragged = true;
        viewer.x += moveEvent.clientX - lastX;
        viewer.y += moveEvent.clientY - lastY;
        lastX = moveEvent.clientX;
        lastY = moveEvent.clientY;
        apply();
      };
      const end = () => {
        stage.classList.remove('dragging');
        stage.removeEventListener('pointermove', move);
        stage.removeEventListener('pointerup', end);
      };
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', end);
    });

    document.addEventListener('keydown', onKey, true);
  }

  function onKey(event) {
    if (!viewer) return;
    const box = stageBox();
    const keys = {
      Escape: close,
      ArrowLeft: () => show(viewer.index - 1),
      ArrowRight: () => show(viewer.index + 1),
      '+': () => setScale(viewer.scale * STEP, box.width / 2, box.height / 2),
      '=': () => setScale(viewer.scale * STEP, box.width / 2, box.height / 2),
      '-': () => setScale(viewer.scale / STEP, box.width / 2, box.height / 2),
      0: fit,
      1: () => actual(),
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  }

  // Any image in a ticket's description or a comment opens the viewer, with the other images in the same text.
  document.addEventListener('click', (event) => {
    const image = event.target.closest('.markdown img');
    if (!image || event.target.closest('.viewer')) return;
    event.preventDefault();
    const container = image.closest('.markdown');
    const images = [...container.querySelectorAll('img')].filter((i) => i.naturalWidth || i.src);
    open(images, images.indexOf(image));
  });

  // An image GitLab couldn't give us says so, instead of showing a broken icon.
  document.addEventListener('error', (event) => {
    const image = event.target;
    if (image.tagName !== 'IMG' || !image.closest('.markdown') || image.dataset.failed) return;
    image.dataset.failed = '1';
    const note = document.createElement('span');
    note.className = 'image-failed';
    note.textContent = `Image "${image.alt || 'image'}" couldn't be loaded from GitLab.`;
    image.replaceWith(note);
  }, true);
})();
