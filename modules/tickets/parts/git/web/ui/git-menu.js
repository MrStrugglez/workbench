// A menu of the Git screen, under the button that opened it: <Menu at label width close>. It closes with Escape, a press beside it, and the
// focus goes back to its button, however it closes (or to the screen, while its button is off). <Copy text what /> copies something.
// useSettled(print) keeps a press from doing what it didn't aim at.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useEscape, Icon } = WB.ui;
  const G = WB.tickets.git;
  if (!G) return;
  const BEFORE_TYPING = WB.ESCAPE.typing - 1;
  const EDGE = 8;

  function Menu({ at, label, width, close, children }) {
    const box = useRef(null);
    const latest = useRef(close);
    latest.current = close;
    const leave = () => {
      latest.current();
      if (at.isConnected) at.focus({ preventScroll: true });
    };
    useEscape(BEFORE_TYPING, () => { leave(); return true; });
    // An item that closes it, or a press beside it: the keys go on reaching the screen.
    useLayoutEffect(() => {
      const own = box.current;
      return () => {
        const lost = !document.activeElement || document.activeElement === document.body || own.contains(document.activeElement);
        if (lost) G.refocus(at);
      };
    }, [at]);
    useLayoutEffect(() => {
      const place = () => {
        const [button, host] = [at.getBoundingClientRect(), box.current.offsetParent.getBoundingClientRect()];
        box.current.style.left = `${Math.max(EDGE, Math.min(button.left - host.left + 4, host.width - box.current.offsetWidth - EDGE))}px`;
        box.current.style.top = `${button.bottom - host.top + 4}px`;
        box.current.style.maxHeight = `${host.bottom - button.bottom - 2 * EDGE}px`;
      };
      place();
      box.current.focus({ preventScroll: true });
      const size = new ResizeObserver(place);
      size.observe(box.current.offsetParent);
      return () => size.disconnect();
    }, [at]);
    useEffect(() => {
      const beside = (event) => { if (!box.current?.contains(event.target) && !at.contains(event.target) && !event.target.closest('.backdrop, .toast')) latest.current(); };
      document.addEventListener('pointerdown', beside, true);
      return () => document.removeEventListener('pointerdown', beside, true);
    }, [at]);
    return html`<div class="tg-menu" role="dialog" aria-label=${label} tabindex="-1" ref=${box} style=${{ width: `${width}px` }}>${children}</div>`;
  }

  // A frame later: what the menu's item did may have turned its button off by then.
  G.refocus = (at) => requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (at?.isConnected && !at.disabled) at.focus({ preventScroll: true });
    else document.querySelector('.tf-screen')?.focus({ preventScroll: true });
  });

  // A press that came just after what was under the pointer changed was meant for what was there before: a button that turns public (or
  // slides into another's place) under the pointer does nothing for a moment. `print`: all that moves or changes the button.
  const SETTLE_MS = 700;
  function useSettled(print) {
    const since = useRef({ print, at: 0 });
    if (since.current.print !== print) since.current = { print, at: Date.now() };
    return (press) => (...args) => (Date.now() - since.current.at > SETTLE_MS ? press(...args) : undefined);
  }

  const copy = (text, what) => navigator.clipboard.writeText(text).then(() => WB.toast(WB.esc(`${what} copied`)), () => WB.toast("Couldn't copy to the clipboard.", 'error'));
  const Copy = ({ text, what }) => html`<button type="button" class="icon-button tg-copy" title=${`Copy ${what.toLowerCase()}`} aria-label=${`Copy ${what.toLowerCase()}`}
    onClick=${() => copy(text, what)}><${Icon} name="copy" /></button>`;

  // A line of a menu with what it does under it, or why it can't be done now.
  const Item = ({ label, line, off, press }) => html`<button type="button" class="tg-item" disabled=${Boolean(off)} onClick=${press}>${label}<small>${off || line}</small></button>`;

  Object.assign(G, { Menu, Copy, Item, useSettled });
})();
