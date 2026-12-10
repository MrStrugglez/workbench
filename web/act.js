// Doing things when asked (docs/state.md): busy at once, never twice, the error shown beside it, and what it changed
// asked again before it's done.
//   useAction(task, { then: [resource], done: 'toast text', optimistic: (...args) => undo, key }) → { run(...args), busy,
//   error, clear }
//   <ActButton task then done busy="Label…" icon class title error="toast" | "below" disabled>Label<//>
//   WB.act(button, task, { then, done, errorIn }) for code not yet made of components: the same on a DOM button.
// `key` keeps an action busy across a redraw that makes a new button (the same key, the same action).

(() => {
  const { html, signal, useState, useRef, useEffect, Icon } = WB.ui;
  const busyKeys = signal({});

  const setKey = (key, on) => {
    const next = { ...busyKeys.value };
    if (on) next[key] = true;
    else delete next[key];
    busyKeys.value = next;
  };

  // After a write: what it changed, asked again. A failure there is that resource's stale note, not the write's error.
  const refresh = (then = []) => Promise.all(then.filter(Boolean).map((resource) => resource.reload().catch(() => undefined)));

  async function perform(task, args, { then, done, optimistic }) {
    const undo = optimistic?.(...args);
    try {
      const result = await task(...args);
      await refresh(then);
      if (done) WB.toast(WB.esc(done));
      return result;
    } catch (error) {
      undo?.();
      throw error;
    }
  }

  function useAction(task, options = {}) {
    const [ownBusy, setOwnBusy] = useState(false);
    const [error, setError] = useState(null);
    const running = useRef(false);
    const latest = useRef({ task, options });
    latest.current = { task, options };
    const { key } = options;
    const busy = key ? Boolean(busyKeys.value[key]) : ownBusy;

    const run = async (...args) => {
      if (running.current || (key && busyKeys.value[key])) return undefined;
      running.current = true;
      if (key) setKey(key, true);
      setOwnBusy(true);
      setError(null);
      try {
        return await perform(latest.current.task, args, latest.current.options);
      } catch (error) {
        setError(error);
        return undefined;
      } finally {
        running.current = false;
        if (key) setKey(key, false);
        setOwnBusy(false);
      }
    };
    return { run, busy, error, clear: () => setError(null) };
  }

  // Anything else given (data-*, aria-label…) goes on the button.
  function ActButton({ task, then, done, optimistic, act, busy: busyLabel, icon, class: className = 'button', title,
    error: errorAt = 'toast', disabled, children, ...rest }) {
    const action = useAction(task, { then, done, optimistic, key: act });
    useEffect(() => {
      if (errorAt === 'toast' && action.error) WB.toast(WB.esc(action.error.message), 'error');
    }, [action.error]);
    const label = action.busy && busyLabel ? busyLabel : children;
    return html`<button type="button" ...${rest} class=${className} title=${title} aria-busy=${action.busy ? 'true' : null}
        disabled=${disabled || action.busy} onClick=${() => action.run()}>
        ${action.busy ? html`<span class="spinner"></span>` : icon && html`<${Icon} name=${icon} />`}${label}</button>
      ${errorAt === 'below' && action.error ? html`<div class="act-error error-text small">${action.error.message}</div>` : null}`;
  }

  WB.act = async (button, task, { then, done, errorIn } = {}) => {
    if (button?.getAttribute('aria-busy') === 'true') return undefined;
    const icon = button?.querySelector('.icon');
    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    if (button) {
      button.setAttribute('aria-busy', 'true');
      button.disabled = true;
      if (icon) icon.replaceWith(spinner);
      else button.prepend(spinner);
    }
    try {
      return await perform(task, [], { then, done });
    } catch (error) {
      if (errorIn?.showError) errorIn.showError(error);
      else if (errorIn) errorIn.textContent = error.message;
      else WB.toast(WB.esc(error.message), 'error');
      return undefined;
    } finally {
      if (button) {
        button.removeAttribute('aria-busy');
        button.disabled = false;
        if (icon) spinner.replaceWith(icon);
        else spinner.remove();
      }
    }
  };

  Object.assign(WB.ui, { useAction, ActButton });
})();
