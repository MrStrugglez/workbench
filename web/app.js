// Shared by every part of the page: the WB namespace, talking to the server, small helpers, routing, panels,
// dialogs, toasts and notifications. Each other script owns one panel and talks to the rest through WB.on/emit.

(() => {
  const WB = window.WB = {
    state: {
      tickets: null,
      chats: [],
      selectedKey: null,
      workspace: null,
      reviewStates: {},
    },
    listeners: {},
    on(name, listener) {
      (this.listeners[name] = this.listeners[name] || []).push(listener);
    },
    // Each listener runs on its own, so one that throws can't stop the ones after it.
    emit(name, value) {
      for (const listener of this.listeners[name] || []) {
        try {
          listener(value);
        } catch (error) {
          WB.listenerFailed(name, error);
        }
      }
    },
  };

  const failedListeners = new Set();
  WB.listenerFailed = (name, error) => {
    const script = String(error?.stack || '').match(/[\w.-]+\.js(?=:\d)/)?.[0] || 'a script';
    console.error(`Workbench: ${script} failed on "${name}"`, error);
    const key = `${script} ${name}`;
    if (failedListeners.has(key) || !WB.toast) return;
    failedListeners.add(key);
    WB.toast(`Part of the page (${WB.esc(script)}) failed on "${WB.esc(name)}": ${WB.esc(error?.message || error)}`,
             'error');
  };

  WB.$ = (id) => document.getElementById(id);

  // Chats that don't belong to a ticket, by their scope: the view they open in and how they're named. Each view
  // keeps its chats in WB.state[scope] ({ root, chats }).
  WB.CHAT_PLACES = {
    workbench: { view: 'workbench', label: 'Workbench', about: 'Workbench itself', icon: 'workbench',
                 placeholder: 'Ask Claude to change Workbench' },
    general: { view: 'chat', label: 'Chat', about: 'Everyday chats, about any repo or none', icon: 'chat',
               placeholder: 'Ask Claude anything, about any of your repos or not' },
  };

  WB.esc = (text) => String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

  // Server

  WB.api = async (path, body) => {
    const init = body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workbench': '1' }, body: JSON.stringify(body) };
    const response = await fetch(path, init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || response.statusText);
      error.details = data.details;
      error.kind = data.kind;
      error.command = data.command;
      throw error;
    }
    return data;
  };

  WB.selectedTicket = () => WB.state.tickets?.find((t) => WB.ticketKey(t) === WB.state.selectedKey) || null;
  WB.ticketKey = (ticket) => `${ticket.projectId}-${ticket.iid}`;
  WB.ticketQuery = (ticket) => `projectId=${ticket.projectId}&iid=${ticket.iid}`;
  WB.ticketBody = (ticket, extra) => ({ projectId: ticket.projectId, iid: ticket.iid, ...extra });

  // Text

  WB.timeAgo = (value) => {
    let amount = (Date.now() - new Date(value).getTime()) / 1000;
    const steps = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month'], [Infinity, 'year']];
    for (const [size, unit] of steps) {
      if (amount < size) {
        const whole = Math.max(1, Math.floor(amount));
        return `${whole} ${unit}${whole === 1 ? '' : 's'} ago`;
      }
      amount /= size;
    }
    return '';
  };

  // A small Markdown renderer for Claude's replies and review comments: code fences (with a Copy button; ```suggestion
  // shows as a suggested change), headings, lists, tables, paragraphs, inline code, bold and links. Everything is escaped first.
  WB.markdown = (text) => String(text ?? '')
    .split(/(```[^\n]*\n[\s\S]*?(?:\n```|$))/g)
    .map((part) => {
      const fence = /^```([^\n]*)\n([\s\S]*?)(?:\n```)?$/.exec(part);
      if (!fence) return blocks(part);
      if (fence[1].trim() === 'suggestion') {
        return `<div class="suggestion"><div class="suggestion-head">Suggested change</div><pre>${WB.esc(fence[2])}</pre></div>`;
      }
      return `<div class="code-block"><pre class="code"><code>${WB.esc(fence[2])}</code></pre>`
        + `<button type="button" class="icon-button code-copy" data-copy-code title="Copy">${WB.icon('copy')}</button></div>`;
    })
    .join('');

  // A code block's Copy button copies the block as written, and shows a tick for a moment.
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-code]');
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.parentElement.querySelector('code').textContent);
      button.innerHTML = WB.icon('check');
      button.classList.add('copied');
      setTimeout(() => { button.innerHTML = WB.icon('copy'); button.classList.remove('copied'); }, 1500);
    } catch {
      WB.toast("Couldn't copy to the clipboard.", 'error');
    }
  });

  function blocks(text) {
    const html = [];
    let list = null;
    let paragraph = [];
    const flushParagraph = () => {
      if (paragraph.length) html.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (list) html.push(`<${list.tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${list.tag}>`);
      list = null;
    };

    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (isTableRow(line) && isTableDivider(lines[index + 1])) {
        flushParagraph();
        flushList();
        const aligns = tableAligns(lines[index + 1]);
        const rows = [line];
        for (index += 2; index < lines.length && isTableRow(lines[index]); index += 1) rows.push(lines[index]);
        index -= 1;
        html.push(table(rows, aligns));
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (heading) {
        flushParagraph();
        flushList();
        html.push(`<h4>${inline(heading[2])}</h4>`);
      } else if (bullet || numbered) {
        flushParagraph();
        const tag = bullet ? 'ul' : 'ol';
        if (list && list.tag !== tag) flushList();
        list = list || { tag, items: [] };
        list.items.push((bullet || numbered)[1]);
      } else if (!line.trim()) {
        flushParagraph();
        flushList();
      } else {
        flushList();
        paragraph.push(line);
      }
    }
    flushParagraph();
    flushList();
    return html.join('');
  }

  // Tables: a header row, a |---|:--:| divider, then rows. Cells keep their inline formatting.
  const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line || '');
  const isTableDivider = (line) => /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(line || '');
  const cells = (row) => row.trim().slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));

  function tableAligns(divider) {
    return cells(divider).map((cell) => {
      if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
      return cell.endsWith(':') ? 'right' : '';
    });
  }

  function table([head, ...body], aligns) {
    const cell = (tag, text, column) => `<${tag}${aligns[column] ? ` style="text-align:${aligns[column]}"` : ''}>${inline(text)}</${tag}>`;
    const row = (line, tag) => `<tr>${cells(line).map((text, column) => cell(tag, text, column)).join('')}</tr>`;
    return `<div class="table-wrap"><table><thead>${row(head, 'th')}</thead><tbody>${body.map((line) => row(line, 'td')).join('')}</tbody></table></div>`;
  }

  // Links and images are set aside first, so a code span in a link's text isn't made a second link inside it.
  function inline(text) {
    const kept = [];
    const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
    const html = WB.esc(text)
      .replace(/!\[([^\]]*)\]\(((?:\/api\/upload\?|https?:\/\/)[^)\s]+)\)/g, (match, alt, src) => keep(`<img src="${src}" alt="${alt}">`))
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        (match, label, href) => keep(`<a href="${href}" target="_blank" rel="noopener">${spans(label, false)}</a>`))
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, target) => {
        const link = fileLink(target, spans(label, false));
        return link ? keep(link) : match;
      });
    return spans(html, true).replace(/\u0000(\d+)\u0000/g, (match, index) => kept[index]);
  }

  function spans(html, linkPaths) {
    return html
      .replace(/`([^`]+)`/g, (match, code) => (linkPaths && FILE_REF.test(code) && fileLink(code, `<code>${code}</code>`)) || `<code>${code}</code>`)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  // A link to a file in the repo ("src/app.ts", "src/app.ts:42", "src/app.ts#L42-L50", "/abs/path.md"), which
  // file-links.js opens: images and Markdown in a preview, anything else in VS Code at that line.
  const FILE_TARGET = /^(?:file:\/\/)?([^#:?]*[./][^#:?]*?)(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::(\d+))?(?:-\d+)?)?$/;
  const FILE_REF = /^[\w.~@/-]*\/[\w.@-]+\.[A-Za-z]\w{0,7}(?::\d+(?::\d+)?(?:-\d+)?|#L\d+(?:-L?\d+)?)?$|^[\w.@-]+\.[A-Za-z]\w{0,7}(?::\d+|#L\d+)/;

  function fileLink(target, label) {
    const found = FILE_TARGET.exec(target);
    if (!found || /^[a-z][\w+.-]*:/i.test(target.replace(/^file:\/\//, '')) || /^(\.|\.\.)$/.test(found[1])) return null;
    const line = found[2] || found[3] || '';
    const title = `${found[1]}${line ? `:${line}` : ''}`;
    return `<a class="file-link" href="#" data-file="${found[1]}" data-line="${line}" data-column="${found[4] || ''}" title="${title}">${label}</a>`;
  }

  // Toasts, dialogs and notifications

  WB.toast = (message, kind = 'info') => {
    const toast = document.createElement('div');
    toast.className = `toast ${kind}`;
    toast.innerHTML = message;
    WB.$('toasts').append(toast);
    setTimeout(() => toast.remove(), kind === 'error' ? 9000 : 5000);
  };

  // Esc closes the dialog on top, wherever the focus is (a dropdown or the image viewer handles its own Esc first).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const dialogs = document.querySelectorAll('.backdrop');
    const top = dialogs[dialogs.length - 1];
    if (top?.closeDialog) {
      event.preventDefault();
      top.closeDialog();
    }
  });

  WB.icon = (name) =>`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

  // Opens a modal dialog. `actions` are { label, primary, run(dialog) }; run returning false keeps it open.
  // `bare` leaves out the row of buttons (the body brings its own). Every dialog closes with its ✕, Esc, or a
  // click outside it, except while it's busy: an action running, or `handle.busy(true)` from the body's own work.
  WB.dialog = ({ title, body, actions = [], wide, closeLabel, bare }) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    backdrop.innerHTML = `<div class="dialog${wide ? ' wide' : ''}${bare ? ' bare' : ''}" role="dialog" aria-modal="true">
      <div class="dialog-title"><h3>${WB.esc(title)}</h3><button class="icon-button" data-dialog-close title="Close (Esc)">${WB.icon('x')}</button></div>
      <div class="dialog-body">${body}</div>
      <div class="dialog-error" hidden></div>
      ${bare ? '' : '<div class="dialog-actions"></div>'}
    </div>`;
    const dialog = backdrop.firstElementChild;
    const close = () => backdrop.remove();
    let busyCount = 0;
    const dismiss = () => { if (!busyCount) close(); };
    let pressedOutside = false;
    backdrop.addEventListener('mousedown', (event) => { pressedOutside = event.target === backdrop; });
    backdrop.addEventListener('click', (event) => {
      if (pressedOutside && event.target === backdrop) dismiss();
    });
    backdrop.closeDialog = dismiss;
    const showError = (error) => {
      const box = dialog.querySelector('.dialog-error');
      box.hidden = !error;
      box.innerHTML = error
        ? `${WB.esc(error.message || error)}${error.details?.length ? `<ul>${error.details.map((d) => `<li><code>${WB.esc(d)}</code></li>`).join('')}</ul>` : ''}`
        : '';
    };
    const handle = { element: dialog, close, showError, buttons: [] };
    handle.busy = (on) => {
      busyCount = Math.max(0, busyCount + (on ? 1 : -1));
      handle.buttons.forEach((b) => { b.disabled = busyCount > 0; });
      dialog.querySelector('[data-dialog-close]')?.toggleAttribute('disabled', busyCount > 0);
    };

    dialog.querySelector('[data-dialog-close]')?.addEventListener('click', dismiss);
    for (const action of bare ? [] : [{ label: closeLabel || (actions.length ? 'Cancel' : 'Close'), run: () => true }, ...actions]) {
      const button = document.createElement('button');
      button.className = `button${action.primary ? ' primary' : ''}${action.danger ? ' danger' : ''}`;
      button.textContent = action.label;
      button.addEventListener('click', async () => {
        showError(null);
        handle.busy(true);
        const label = button.textContent;
        if (action.busyLabel) button.textContent = action.busyLabel;
        let closing = false;
        try {
          closing = (await action.run(handle)) !== false;
        } catch (error) {
          showError(error);
        }
        button.textContent = label;
        handle.busy(false);
        if (closing) close();
      });
      handle.buttons.push(button);
      dialog.querySelector('.dialog-actions').append(button);
    }
    document.body.append(backdrop);
    dialog.querySelector('input, textarea, select, button.primary')?.focus();
    return handle;
  };

  // Message boxes (class "grow") start one line high and grow with what's typed, like a chat app's.
  WB.fitHeight = (textarea) => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`;
  };
  document.addEventListener('input', (event) => {
    if (event.target.matches?.('textarea.grow')) WB.fitHeight(event.target);
  });

  WB.notify = (title, body) => {
    if (localStorage.getItem('workbench.notify') === 'off') return;
    if (window.workbenchApp) {
      new Notification(title, { body });
      return;
    }
    if (!document.hidden) return;
    if (window.Notification?.permission === 'granted') {
      new Notification(title, { body, tag: 'workbench' });
    }
  };

  // How many prompts and questions are waiting on you: the Dock badge in the app, the tab's title in a browser.
  WB.setBadge = (count) => {
    if (window.workbenchApp) window.webkit?.messageHandlers?.badge?.postMessage(count);
    else document.title = count ? `(${count}) Workbench` : 'Workbench';
  };
  document.addEventListener('click', () => {
    if (window.Notification?.permission === 'default') window.Notification.requestPermission();
  }, { once: true });

  // Panels: the ticket list and the chat can be hidden to give the diff room.

  const PANELS = ['list', 'chat'];
  for (const panel of PANELS) {
    if (localStorage.getItem(`workbench.hide.${panel}`) === '1') document.body.classList.add(`hide-${panel}`);
  }
  WB.togglePanel = (panel, hidden) => {
    const isHidden = hidden ?? !document.body.classList.contains(`hide-${panel}`);
    document.body.classList.toggle(`hide-${panel}`, isHidden);
    localStorage.setItem(`workbench.hide.${panel}`, isHidden ? '1' : '0');
  };

  // Resizing: drag the line between panels (ticket list, chat, the diff's file list); double-click resets it.
  // Widths are CSS variables, remembered between visits.
  const SIZES = {
    list: { initial: 300, min: 200, max: 0.4, measureFrom: 'left', element: () => WB.$('ticket-list') },
    chat: { initial: 440, min: 300, max: 0.6, measureFrom: 'right', element: () => WB.$('chat') },
    tree: { initial: 230, min: 140, max: 0.35, measureFrom: 'left', element: () => WB.$('changes-tree') },
  };
  const setWidth = (name, width) => document.documentElement.style.setProperty(`--${name}-width`, `${width}px`);
  for (const name of Object.keys(SIZES)) {
    const saved = Number(localStorage.getItem(`workbench.width.${name}`));
    if (saved) setWidth(name, saved);
  }

  document.addEventListener('pointerdown', (event) => {
    const splitter = event.target.closest('.splitter');
    if (!splitter) return;
    const name = splitter.dataset.resize;
    const size = SIZES[name];
    const element = size.element();
    if (!element) return;
    event.preventDefault();
    splitter.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing');
    const box = element.getBoundingClientRect();
    let width = box.width;

    const move = (moveEvent) => {
      const raw = size.measureFrom === 'left' ? moveEvent.clientX - box.left : box.right - moveEvent.clientX;
      width = Math.round(Math.min(Math.max(raw, size.min), window.innerWidth * size.max));
      setWidth(name, width);
    };
    const end = () => {
      splitter.removeEventListener('pointermove', move);
      splitter.removeEventListener('pointerup', end);
      splitter.removeEventListener('pointercancel', end);
      document.body.classList.remove('resizing');
      localStorage.setItem(`workbench.width.${name}`, String(width));
    };
    splitter.addEventListener('pointermove', move);
    splitter.addEventListener('pointerup', end);
    splitter.addEventListener('pointercancel', end);
  });
  // Double-clicking the edge of the ticket list or the chat hides that panel (☰ and 💬 bring it back); on the
  // diff's file list it resets the width.
  document.addEventListener('dblclick', (event) => {
    const splitter = event.target.closest('.splitter');
    if (!splitter) return;
    const name = splitter.dataset.resize;
    if (name === 'list' || name === 'chat') return WB.togglePanel(name, true);
    document.documentElement.style.removeProperty(`--${name}-width`);
    localStorage.removeItem(`workbench.width.${name}`);
  });

  // Routing: #t/<project id>/<iid> selects a ticket.

  WB.route = () => {
    const match = /^#t\/(\d+)\/(\d+)$/.exec(location.hash);
    const key = match ? `${match[1]}-${match[2]}` : null;
    if (key && key !== WB.state.selectedKey) {
      WB.state.selectedKey = key;
      WB.emit('ticket-selected', key);
    }
  };
  // Selecting a ticket changes the address only while Tickets is the view on screen; from another view it only
  // becomes the ticket Tickets opens on.
  WB.select = (ticket) => {
    const hash = `#t/${ticket.projectId}/${ticket.iid}`;
    WB.state.lastTicketHash = hash;
    if (!WB.state.view || WB.state.view === 'tickets') {
      location.hash = hash;
      return;
    }
    WB.state.selectedKey = WB.ticketKey(ticket);
    WB.emit('ticket-selected', WB.state.selectedKey);
  };
  window.addEventListener('hashchange', WB.route);

  window.addEventListener('DOMContentLoaded', () => {
    WB.$('toggle-list').addEventListener('click', () => WB.togglePanel('list'));
    WB.$('toggle-chat').addEventListener('click', () => WB.togglePanel('chat'));
    WB.emit('ready');
  });
})();
