// The five states of anything loaded (docs/state.md), drawn by <Loaded resource=…>: waiting (a skeleton, after 150 ms),
// the result, refreshing (a thin line, only when asked), empty (a sentence), failed (the error panel) and stale (the
// data kept, with "Couldn't refresh · when · Retry").
//   <Loaded resource=${r} skeleton="rows" | "cards" | "text" | "line" | ${vnode} empty=${(data) => text | false}
//     failed="Couldn't load the pipeline" class="…">${(data) => …}<//>
// Also on WB.ui: ErrorPanel, Empty, Skeleton, StaleNote.

(() => {
  const { html, useState, useEffect, toChildArray, Icon, useResource, ActButton, Ago } = WB.ui;
  const WAIT_MS = 150;

  const SKELETONS = {
    rows: () => html`${[0, 1, 2, 3, 4].map((n) => html`<div class="skeleton skeleton-row" key=${n}></div>`)}`,
    cards: () => html`${[0, 1, 2].map((n) => html`<div class="skeleton skeleton-card" key=${n}></div>`)}`,
    text: () => html`${[0, 1, 2].map((n) => html`<div class="skeleton skeleton-text" key=${n}></div>`)}`,
    line: () => html`<span class="skeleton skeleton-line"></span>`,
  };

  function Skeleton({ kind = 'rows' }) {
    const [late, setLate] = useState(false);
    useEffect(() => {
      const timer = setTimeout(() => setLate(true), WAIT_MS);
      return () => clearTimeout(timer);
    }, []);
    if (!late) return null;
    return html`<div class="skeletons" aria-busy="true" aria-label="Loading">${typeof kind === 'string' ? (SKELETONS[kind] || SKELETONS.rows)() : kind}</div>`;
  }

  const TITLES = {
    offline: "Workbench's server isn't answering",
    timeout: 'That took too long',
    network: "Can't reach GitLab",
    login: 'Log in to GitLab',
    glab: 'Install glab',
  };
  // Trouble the connection banner already explains: the panel says only this much.
  const WAITING = { offline: "Waiting for Workbench's server…", network: 'Waiting for GitLab…', login: 'Waiting for you to log in to GitLab…' };

  function copy(text) {
    navigator.clipboard.writeText(text).then(() => WB.toast('Copied.'), () => WB.toast("Couldn't copy to the clipboard.", 'error'));
  }

  function ErrorPanel({ error, title, retry }) {
    const again = retry && html`<${ActButton} task=${retry} class="button small">Try again<//>`;
    if (WAITING[error?.kind] && WB.connection?.explains(error.kind)) {
      return html`<div class="error-panel quiet"><span class="muted">${WAITING[error.kind]}</span>${again}</div>`;
    }
    return html`<div class="error-panel" role="alert">
      <strong>${TITLES[error?.kind] || title || "Couldn't load this"}</strong>
      <p>${error?.message || String(error)}</p>
      ${error?.details?.length ? html`<ul>${error.details.map((detail) => html`<li><code>${detail}</code></li>`)}</ul>` : null}
      ${error?.command ? html`<div class="error-command"><code>${error.command}</code>
        <button type="button" class="icon-button" title="Copy" onClick=${() => copy(error.command)}><${Icon} name="copy" /></button></div>` : null}
      ${again}
    </div>`;
  }

  const Empty = ({ text, children }) => html`<div class="empty">${text}${children ? html`<div class="empty-action">${children}</div>` : null}</div>`;

  function StaleNote({ at, error, retry }) {
    return html`<div class="stale-note" title=${error?.message}>
      Couldn't refresh${at ? html` · <${Ago} at=${at} />` : null}
      <${ActButton} task=${retry} class="link-button small">Retry<//>
    </div>`;
  }

  function drawer(children) {
    const found = toChildArray(children).find((child) => typeof child === 'function');
    return found || (typeof children === 'function' ? children : () => children);
  }

  function Loaded({ resource, skeleton = 'rows', empty, failed, class: className = '', children }) {
    const state = useResource(resource);
    const retry = () => resource.reload({ show: true });
    let body;
    if (state.data === undefined) {
      body = state.status === 'failed'
        ? html`<${ErrorPanel} error=${state.error} title=${failed} retry=${retry} />`
        : html`<${Skeleton} kind=${skeleton} />`;
    } else {
      const emptyText = empty?.(state.data);
      body = emptyText ? html`<${Empty} text=${emptyText} />` : drawer(children)(state.data);
    }
    return html`<div class=${`loaded ${className}${state.refreshing ? ' is-refreshing' : ''}`}>
      ${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${retry} />` : null}${body}</div>`;
  }

  Object.assign(WB.ui, { Loaded, ErrorPanel, Empty, Skeleton, StaleNote });
})();
