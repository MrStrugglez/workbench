// Shared by every part of the page: the WB namespace, talking to the server, small helpers, panels, resizing and
// notifications. Each other script owns one panel and talks to the rest through WB.on/emit.

(() => {
  const WB = window.WB = {
    // Shared by modules: the chats (chats.js), your tickets and the open ticket's workspace (null without them), and
    // your review's state per ticket ({} without it).
    state: {
      tickets: null,
      chats: [],
      workspace: null,
      reviewStates: {},
    },
    listeners: {},
    on(name, listener) {
      (this.listeners[name] = this.listeners[name] || []).push(listener);
    },
    off(name, listener) {
      this.listeners[name] = (this.listeners[name] || []).filter((each) => each !== listener);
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

  WB.esc = (text) => String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

  // Server

  // Every failure is an Error with a readable message and a `kind` the page can act on (docs/state.md): offline,
  // timeout, aborted, login, network, glab (not installed), refused, notfound or broken.
  const GITLAB_KINDS = { login: 'login', network: 'network', missing: 'glab' };
  const STATUS_KINDS = { 404: 'notfound', 409: 'refused' };

  function failure(kind, message, data = {}) {
    const error = new Error(message);
    Object.assign(error, { kind, details: data.details, command: data.command });
    return error;
  }

  // Asking times out after a minute; writes (which may run Claude, tests or a build) wait as long as they take.
  WB.api = async (path, body, { signal, timeout = body === undefined ? 60000 : 0 } = {}) => {
    const init = body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workbench': '1' }, body: JSON.stringify(body) };
    const controller = new AbortController();
    let timedOut = false;
    const timer = timeout ? setTimeout(() => { timedOut = true; controller.abort(); }, timeout) : null;
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    let response;
    let text;
    try {
      response = await fetch(path, { ...init, signal: controller.signal });
      text = await response.text();
    } catch (error) {
      if (timedOut) throw failure('timeout', 'Workbench took too long to answer.');
      if (signal?.aborted) throw failure('aborted', 'Stopped.');
      throw failure('offline', "Workbench's server isn't answering.");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      if (response.ok) throw failure('broken', "Workbench's answer couldn't be read.");
    }
    if (!response.ok) {
      const kind = response.status === 503 ? GITLAB_KINDS[data.kind] || 'refused' : STATUS_KINDS[response.status] || 'broken';
      throw failure(kind, data.error || `Workbench answered ${response.status} ${response.statusText}`.trim(), data);
    }
    return data;
  };

  // A failure that doesn't matter to anyone looking (an optional extra), kept where it can be found.
  WB.quiet = (error, what) => console.warn(`Workbench: ${what} failed`, error);

  WB.ticketKey = (ticket) => `${ticket.projectId}-${ticket.iid}`;
  WB.ticketQuery = (ticket) => `projectId=${ticket.projectId}&iid=${ticket.iid}`;
  WB.ticketBody = (ticket, extra) => ({ projectId: ticket.projectId, iid: ticket.iid, ...extra });

  // A GitLab label, in its own colours.
  const HEX_COLOUR = /^#[0-9a-fA-F]{3,8}$/;
  WB.labelChip = (label) => {
    const background = HEX_COLOUR.test(label.color || '') ? label.color : '#888888';
    const text = HEX_COLOUR.test(label.textColor || '') ? label.textColor : '#ffffff';
    return `<span class="label" style="background:${background};color:${text}">${WB.esc(label.name)}</span>`;
  };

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

  WB.icon = (name) =>`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

  // WB.markdown is in markdown.js; WB.toast and WB.dialog in dialog.js.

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

  // Panels (the chat, a view's own) can be hidden to give the rest room: the body gets hide-<name>, remembered.

  for (const key of Object.keys(localStorage)) {
    const panel = /^workbench\.hide\.(.+)$/.exec(key)?.[1];
    if (panel && localStorage.getItem(key) === '1') document.body.classList.add(`hide-${panel}`);
  }
  WB.togglePanel = (panel, hidden) => {
    const isHidden = hidden ?? !document.body.classList.contains(`hide-${panel}`);
    document.body.classList.toggle(`hide-${panel}`, isHidden);
    localStorage.setItem(`workbench.hide.${panel}`, isHidden ? '1' : '0');
  };

  // Resizing: drag the line between panels (a .splitter with data-resize="<name>"); double-click resets it, or hides
  // a panel that `hides`. Widths are CSS variables (--<name>-width), remembered between visits. Views add their own
  // with WB.resizable(name, { min, max (a share of the window), measureFrom: 'left' | 'right', element(), hides }).
  const SIZES = {};
  const setWidth = (name, width) => document.documentElement.style.setProperty(`--${name}-width`, `${width}px`);
  WB.resizable = (name, size) => {
    SIZES[name] = size;
    const saved = Number(localStorage.getItem(`workbench.width.${name}`));
    if (saved) setWidth(name, saved);
  };
  WB.resizable('chat', { min: 300, max: 0.6, measureFrom: 'right', element: () => WB.$('chat'), hides: true });

  document.addEventListener('pointerdown', (event) => {
    const splitter = event.target.closest('.splitter');
    if (!splitter) return;
    const name = splitter.dataset.resize;
    const size = SIZES[name];
    const element = size?.element();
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
  // Double-clicking the edge of a panel that hides (the chat, the ticket list) hides it; elsewhere it resets the width.
  document.addEventListener('dblclick', (event) => {
    const splitter = event.target.closest('.splitter');
    if (!splitter) return;
    const name = splitter.dataset.resize;
    if (SIZES[name]?.hides) return WB.togglePanel(name, true);
    document.documentElement.style.removeProperty(`--${name}-width`);
    localStorage.removeItem(`workbench.width.${name}`);
  });

  window.addEventListener('storage', (event) => WB.emit('stored-elsewhere', event)); // another window wrote to localStorage
  window.addEventListener('DOMContentLoaded', () => WB.emit('ready'));
})();
