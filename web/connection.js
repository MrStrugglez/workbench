// The connection banner (docs/state.md): one strip under the bar for trouble that isn't one panel's. Workbench's server
// not answering (two failures in a row; it then checks every 2 s and, once back, has every watched resource ask
// again), GitLab out of reach (the VPN), or glab needing a login. Resources report each answer with
// WB.connection.heard(key, error or null); a GitLab problem lasts while any resource is still failing with it.

(() => {
  const { html, signal, mount, Icon, ActButton } = WB.ui;
  const PING_MS = 2000;
  const failing = signal(new Map()); // resource key → its error, for GitLab trouble
  const server = signal({ down: false, misses: 0, since: 0 });
  let pinging = null;

  function heard(key, error) {
    if (error?.kind === 'offline') return missed();
    if (server.value.misses) answered();
    const next = new Map(failing.value);
    if (error && (error.kind === 'network' || error.kind === 'login' || error.kind === 'glab')) next.set(key, error);
    else if (!next.delete(key)) return;
    failing.value = next;
  }

  function missed() {
    const { misses, since } = server.value;
    server.value = { down: misses + 1 >= 2, misses: misses + 1, since: since || Date.now() };
    if (server.value.down && !pinging) pinging = setInterval(ping, PING_MS);
  }

  function answered() {
    const wasDown = server.value.down;
    server.value = { down: false, misses: 0, since: 0 };
    clearInterval(pinging);
    pinging = null;
    if (wasDown) WB.resource.wake();
  }

  function ping() {
    WB.api('/api/version', undefined, { timeout: PING_MS }).then(answered, () => undefined);
  }

  const gitlabTrouble = () => [...failing.value.values()][0] || null;

  // Whether the banner already says what's wrong, so a panel can say less.
  const explains = (kind) => (kind === 'offline' ? server.value.down : (gitlabTrouble()?.kind === kind));

  const tryAgain = () => Promise.all([...failing.value.keys()].map((key) => WB.resource(key).reload())).catch(() => undefined);

  function Banner() {
    if (server.value.down) {
      return html`<div class="connection-banner bad" role="status"><span class="spinner"></span>
        Workbench's server isn't answering. Reconnecting…</div>`;
    }
    const trouble = gitlabTrouble();
    if (!trouble) return null;
    return html`<div class="connection-banner warn" role="status"><${Icon} name="globe" />
      <span>${trouble.message}</span>
      ${trouble.command ? html`<code>${trouble.command}</code>` : null}
      <${ActButton} task=${tryAgain} class="button small">Try again<//></div>`;
  }

  WB.connection = { heard, explains };
  WB.on('ready', () => {
    const element = document.createElement('div');
    element.id = 'connection';
    document.querySelector('.bar')?.after(element);
    mount(element, Banner, {}, 'the connection banner');
  });
})();
