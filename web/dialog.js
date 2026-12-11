// Toasts and dialogs.
//   WB.toast(html, kind, { undo }): a note at the top for 4 s (9 s for 'error'); with `undo`, an Undo button, for 7 s.
//   WB.dialog({ title, body, actions, wide, closeLabel, bare }) → handle: a modal dialog. `body` is HTML; `actions` are
//   { label, primary, danger, public (purple: others on GitLab see it), busyLabel, run(handle) }, and run returning false keeps it open. `bare` leaves out the
//   row of buttons. It closes with its ✕, Esc or a click outside, except while busy (an action running, or
//   handle.busy(true) from the body's own work). The handle: element, close(), showError(error), busy(on), buttons,
//   onClose(fn).

(() => {
  const { html, h, render, signal, Html, Icon } = WB.ui;

  const TOAST_MS = { error: 9000, undo: 7000, info: 4000 };
  WB.toast = (message, kind = 'info', { undo } = {}) => {
    const toast = document.createElement('div');
    toast.className = `toast ${kind}`;
    const gone = () => {
      render(null, toast);
      toast.remove();
    };
    const takeBack = () => {
      gone();
      undo();
    };
    render([h(Html, { html: message, tag: 'span' }), undo ? h('button', { type: 'button', class: 'toast-undo', onClick: takeBack }, 'Undo') : null], toast);
    WB.$('toasts').append(toast);
    setTimeout(gone, TOAST_MS[undo ? 'undo' : kind] || TOAST_MS.info);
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

  function ErrorBox({ error }) {
    if (!error) return html`<div class="dialog-error" hidden></div>`;
    return html`<div class="dialog-error">${error.message || String(error)}${error.details?.length
      ? html`<ul>${error.details.map((detail) => html`<li><code>${detail}</code></li>`)}</ul>` : null}</div>`;
  }

  function Dialog({ title, body, wide, bare, buttons, state, dismiss, press }) {
    const busy = state.busy.value > 0;
    const running = state.running.value;
    return html`<div class=${`dialog${wide ? ' wide' : ''}${bare ? ' bare' : ''}`} role="dialog" aria-modal="true">
      <div class="dialog-title"><h3>${title}</h3>
        <button class="icon-button" data-dialog-close title="Close (Esc)" disabled=${busy} onClick=${dismiss}><${Icon} name="x" /></button></div>
      <${Html} class="dialog-body" html=${body} />
      <${ErrorBox} error=${state.error.value} />
      ${bare ? null : html`<div class="dialog-actions">${buttons.map((action, index) => html`<button key=${index}
          class=${`button${action.primary ? ' primary' : ''}${action.danger ? ' danger' : ''}${action.public ? ' public' : ''}`} disabled=${busy}
          aria-busy=${running === index ? 'true' : null} onClick=${() => press(action, index)}>
          ${running === index && action.busyLabel ? action.busyLabel : action.label}</button>`)}</div>`}
    </div>`;
  }

  WB.dialog = ({ title, body, actions = [], wide, closeLabel, bare }) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    const state = { busy: signal(0), error: signal(null), running: signal(null) };
    const closing = [];
    const buttons = bare ? [] : [{ label: closeLabel || (actions.length ? 'Cancel' : 'Close'), run: () => true }, ...actions];

    const close = () => {
      if (!backdrop.isConnected) return;
      closing.splice(0).forEach((listener) => listener());
      render(null, backdrop);
      backdrop.remove();
    };
    const dismiss = () => { if (!state.busy.peek()) close(); };
    const handle = {
      close,
      showError: (error) => { state.error.value = error || null; },
      busy: (on) => { state.busy.value = Math.max(0, state.busy.peek() + (on ? 1 : -1)); },
      onClose: (listener) => closing.push(listener),
      get buttons() { return [...backdrop.querySelectorAll('.dialog-actions > button')]; },
    };

    async function press(action, index) {
      if (state.busy.peek()) return;
      handle.showError(null);
      handle.busy(true);
      state.running.value = index;
      let done = false;
      try {
        done = (await action.run(handle)) !== false;
      } catch (error) {
        handle.showError(error);
      }
      state.running.value = null;
      handle.busy(false);
      if (done) close();
    }

    let pressedOutside = false;
    backdrop.addEventListener('mousedown', (event) => { pressedOutside = event.target === backdrop; });
    backdrop.addEventListener('click', (event) => {
      if (pressedOutside && event.target === backdrop) dismiss();
    });
    backdrop.closeDialog = dismiss;
    render(h(Dialog, { title, body, wide, bare, buttons, state, dismiss, press }), backdrop);
    handle.element = backdrop.firstElementChild;
    document.body.append(backdrop);
    handle.element.querySelector('input, textarea, select, button.primary')?.focus();
    return handle;
  };
})();
