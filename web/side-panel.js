// The side panel: one at a time, from the right over the page and the chat (a job's log, the app's log). It closes with
// Escape, a press beside it, or close(), and the focus goes back to where it was.
//   WB.sidePanel.open({ label, component, props, class, closed })     `component` draws what's in it; it gets the props
//   WB.sidePanel.close()     WB.sidePanel.shown: a signal, the options it was opened with, or null

(() => {
  const { html, signal, useEffect, useRef, useEscape, mount } = WB.ui;
  const shown = signal(null);

  function open(options) {
    if (shown.peek()) close();
    shown.value = { ...options, focusBack: document.activeElement };
  }

  function close() {
    const was = shown.peek();
    if (!was) return false;
    shown.value = null;
    was.closed?.();
    if (was.focusBack?.isConnected && was.focusBack !== document.body) was.focusBack.focus({ preventScroll: true });
    return true;
  }

  function SidePanel() {
    const now = shown.value;
    return now ? html`<${Panel} key=${now.label} now=${now} />` : null;
  }

  function Panel({ now }) {
    const panel = useRef(null);
    useEscape(WB.ESCAPE.sidePanel, close);
    useEffect(() => { panel.current.focus({ preventScroll: true }); }, []);
    return html`<div class="side-scrim" onClick=${close}></div>
      <aside class=${`side-panel ${now.class || ''}`} role="dialog" aria-label=${now.label} tabindex="-1" ref=${panel}>
        <${now.component} ...${now.props || {}} /></aside>`;
  }

  WB.sidePanel = { open, close, shown };
  WB.on('ready', () => {
    const host = document.createElement('div');
    document.body.append(host);
    mount(host, SidePanel, {}, 'the side panel');
  });
})();
