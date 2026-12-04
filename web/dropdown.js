// Dropdowns: every <select> on the page shows as the same compact dropdown. It opens right under (or above) the
// field, exactly as wide as it, with a search box and a list that scrolls inside a fixed height; arrow keys, Enter,
// Esc and typing all work. The <select> stays in the page, hidden, so code keeps reading and setting it (value,
// options, disabled) as before and still gets its change events.

(() => {
  const valueProperty = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  let open = null;

  function enhance(select) {
    if (select.dataset.dropdown || select.multiple) return;
    select.dataset.dropdown = '1';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dd-button';
    button.innerHTML = '<span class="dd-label"></span>';
    if (select.id) button.dataset.for = select.id;
    if (select.title) button.title = select.title;
    select.after(button);
    select.classList.add('dd-native');

    const sync = () => {
      const option = select.options[select.selectedIndex];
      button.querySelector('.dd-label').textContent = option ? option.textContent.trim() : '';
      button.disabled = select.disabled;
    };
    select.ddSync = sync;
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() { return valueProperty.get.call(this); },
      set(value) {
        valueProperty.set.call(this, value);
        sync();
      },
    });
    new MutationObserver(() => {
      sync();
      if (open?.select === select) renderList();
    }).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    select.addEventListener('change', sync);

    button.addEventListener('click', () => (open?.select === select ? close() : show(select, button)));
    button.addEventListener('keydown', (event) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        show(select, button);
      }
    });
    sync();
  }

  // The list

  function entries(select) {
    const items = [];
    for (const child of select.children) {
      if (child.tagName === 'OPTGROUP') {
        items.push({ header: child.label });
        for (const option of child.children) items.push({ option });
      } else if (child.tagName === 'OPTION') {
        items.push({ option: child });
      }
    }
    return items;
  }

  function show(select, button) {
    close();
    const panel = document.createElement('div');
    panel.className = 'dd-panel';
    panel.innerHTML = '<input class="dd-search" placeholder="Search…" autocomplete="off" spellcheck="false"><div class="dd-list" role="listbox"></div>';
    document.body.append(panel);
    open = { select, button, panel, filter: '', active: -1 };
    button.classList.add('open');
    renderList(true);
    place();

    const search = panel.querySelector('.dd-search');
    if (search) {
      search.focus();
      search.addEventListener('input', () => {
        open.filter = search.value.trim().toLowerCase();
        open.active = 0;
        renderList();
      });
    } else {
      panel.tabIndex = -1;
      panel.focus();
    }
    panel.addEventListener('keydown', onKey);
    panel.addEventListener('mousedown', (event) => {
      if (event.target !== search) event.preventDefault();
    });
    panel.addEventListener('click', (event) => {
      const item = event.target.closest('[data-index]');
      if (item) choose(Number(item.dataset.index));
    });
  }

  function renderList(first) {
    const { select, panel } = open;
    const filter = open.filter;
    const visible = [];
    let html = '';
    let pendingHeader = null;
    entries(select).forEach((entry) => {
      if (entry.header) {
        pendingHeader = entry.header;
        return;
      }
      const text = entry.option.textContent.trim();
      if (filter && !text.toLowerCase().includes(filter)) return;
      if (pendingHeader) {
        html += `<div class="dd-header">${WB.esc(pendingHeader)}</div>`;
        pendingHeader = null;
      }
      const index = visible.length;
      visible.push(entry.option);
      const label = filter ? highlight(text, filter) : WB.esc(text);
      html += `<div class="dd-item${entry.option.selected ? ' selected' : ''}${entry.option.disabled ? ' disabled' : ''}" data-index="${index}" role="option" title="${WB.esc(text)}">
        <span class="dd-check">${entry.option.selected ? '✓' : ''}</span><span class="dd-text">${label}</span></div>`;
    });
    open.visible = visible;
    if (first) open.active = Math.max(0, visible.findIndex((o) => o.selected));
    open.active = Math.min(open.active, visible.length - 1);
    panel.querySelector('.dd-list').innerHTML = html || '<div class="dd-empty">No matches</div>';
    markActive(first);
  }

  function highlight(text, filter) {
    const at = text.toLowerCase().indexOf(filter);
    return `${WB.esc(text.slice(0, at))}<mark>${WB.esc(text.slice(at, at + filter.length))}</mark>${WB.esc(text.slice(at + filter.length))}`;
  }

  function markActive(center) {
    const items = open.panel.querySelectorAll('.dd-item');
    items.forEach((item, i) => item.classList.toggle('active', i === open.active));
    items[open.active]?.scrollIntoView({ block: center ? 'center' : 'nearest' });
  }

  // Under the field when there's room, above it otherwise; never taller than the space it has.
  function place() {
    const { button, panel } = open;
    const box = button.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 8;
    const above = box.top - 8;
    const upward = below < 220 && above > below;
    const room = Math.min(360, upward ? above : below);
    panel.style.width = `${box.width}px`;
    panel.style.left = `${box.left}px`;
    panel.style.maxHeight = `${room}px`;
    panel.style.top = upward ? '' : `${box.bottom + 4}px`;
    panel.style.bottom = upward ? `${window.innerHeight - box.top + 4}px` : '';
  }

  function choose(index) {
    const option = open.visible[index];
    if (!option || option.disabled) return;
    const { select, button } = open;
    close();
    button.focus();
    if (option.selected) return;
    valueProperty.set.call(select, option.value);
    select.ddSync();
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function onKey(event) {
    const count = open.visible.length;
    if (event.key === 'ArrowDown') open.active = Math.min(count - 1, open.active + 1);
    else if (event.key === 'ArrowUp') open.active = Math.max(0, open.active - 1);
    else if (event.key === 'Enter') return event.preventDefault(), choose(open.active);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const { button } = open;
      close();
      return button.focus();
    } else if (event.key === 'Tab') return close();
    else return;
    event.preventDefault();
    markActive();
  }

  function close() {
    if (!open) return;
    open.panel.remove();
    open.button.classList.remove('open');
    open = null;
  }

  // Close when clicking elsewhere, scrolling the page or resizing; enhance every select, now and when added.
  document.addEventListener('mousedown', (event) => {
    if (open && !open.panel.contains(event.target) && !open.button.contains(event.target)) close();
  });
  window.addEventListener('resize', close);
  document.addEventListener('scroll', (event) => {
    if (open && !open.panel.contains(event.target)) close();
  }, true);
  document.addEventListener('click', (event) => {
    const label = event.target.closest('label[for]');
    const button = label && document.querySelector(`.dd-button[data-for="${CSS.escape(label.htmlFor)}"]`);
    if (button) {
      event.preventDefault();
      button.click();
    }
  });

  const enhanceWithin = (root) => {
    if (root.tagName === 'SELECT') enhance(root);
    root.querySelectorAll?.('select').forEach(enhance);
  };
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => node.nodeType === 1 && enhanceWithin(node));
      if (open && !document.body.contains(open.select)) close();
    }
  }).observe(document.body, { childList: true, subtree: true });
  enhanceWithin(document.body);
})();
