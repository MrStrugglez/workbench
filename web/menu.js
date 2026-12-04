// Pop-up menus under a button: WB.menu(button, items) shows each item ({ label, hint, icon, danger, run }, or '-' for
// a divider) and runs the one picked. Arrow keys, Enter and Esc work; a click elsewhere closes it.

(() => {
  let open = null;

  function close() {
    if (!open) return;
    open.panel.remove();
    open.button.classList.remove('open');
    open.button.setAttribute('aria-expanded', 'false');
    open = null;
  }

  WB.menu = (button, items) => {
    const wasOpen = open?.button === button;
    close();
    if (wasOpen) return;
    const panel = document.createElement('div');
    panel.className = 'menu';
    panel.setAttribute('role', 'menu');
    panel.innerHTML = items.map((item, index) => (item === '-' ? '<div class="menu-divider"></div>'
      : `<button type="button" role="menuitem" class="menu-item${item.danger ? ' danger' : ''}" data-index="${index}">
          ${item.icon ? WB.icon(item.icon) : '<span class="menu-icon-space"></span>'}
          <span class="menu-text"><span class="menu-label">${WB.esc(item.label)}</span>${item.hint ? `<span class="menu-hint">${WB.esc(item.hint)}</span>` : ''}</span>
        </button>`)).join('');
    document.body.append(panel);
    place(panel, button);
    button.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    open = { panel, button };

    panel.addEventListener('click', (event) => {
      const choice = event.target.closest('[data-index]');
      if (!choice) return;
      close();
      items[Number(choice.dataset.index)].run();
    });
    panel.addEventListener('keydown', (event) => {
      const buttons = [...panel.querySelectorAll('.menu-item')];
      const at = buttons.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') buttons[(at + 1) % buttons.length].focus();
      else if (event.key === 'ArrowUp') buttons[(at - 1 + buttons.length) % buttons.length].focus();
      else if (event.key === 'Escape') {
        close();
        button.focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    });
    panel.querySelector('.menu-item')?.focus({ preventScroll: true });
  };

  // Under the button, its right edges lined up; above it when there's no room below.
  function place(panel, button) {
    const box = button.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const left = Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8));
    const below = box.bottom + 4 + height < window.innerHeight - 8;
    panel.style.left = `${left}px`;
    panel.style.top = `${below ? box.bottom + 4 : Math.max(8, box.top - height - 4)}px`;
  }

  document.addEventListener('mousedown', (event) => {
    if (open && !open.panel.contains(event.target) && !open.button.contains(event.target)) close();
  });
  window.addEventListener('resize', close);
  document.addEventListener('scroll', (event) => {
    if (open && !open.panel.contains(event.target)) close();
  }, true);
})();
