// The new ticket page's keys. A part adds its own with the ticket.keys slot: { id, order, keys: [{ press, label, show?, run() }] },
// press being the key as typed ('j', 'R' with Shift); `show` is how the list writes it, and one without a label isn't listed (its
// partner is: "J K"). Panels give theirs as `press`. Single keys do nothing while typing, with ⌘, ⌃ or ⌥, or under a dialog.
// What lies over the centre (a log at the side, the list of tickets) keeps a part's keys from what's under it, but for a fill's
// `beside: true` ones.
// One with `command: true` is pressed with ⌘ or ⌃, also while typing; run(event) sees for itself where. A focused button never hears
// ⌘↩ on this page, so it can't press one that posts on GitLab.

(() => {
  const { html, mount } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const F = T.frame;
  const TYPING = 'input, textarea, select, [contenteditable], .dd-button';
  const COVERED = '.backdrop, .menu, .dd-panel, .viewer';

  const panelKeys = () => F.panels().filter((panel) => panel.press)
    .map((panel) => ({ press: panel.press, label: panel.label, run: () => T.pressTab(panel) }));
  const all = () => [...WB.slotItems('ticket.keys').flatMap((fill) => fill.keys), ...panelKeys(), ...OWN];

  function toLastTicket() {
    const row = T.drop.previous();
    if (row) T.drop.go(row.key);
    else WB.toast('No other ticket was open yet');
  }

  const OWN = [
    { press: 'b', label: 'Back to the last ticket', run: toLastTicket },
    { press: '/', label: 'Write to Claude', run: () => { WB.togglePanel('chat', false); WB.$('chat-input').focus(); } },
    { press: 'Escape', show: 'Esc', label: 'Back, one thing at a time' },
    { press: '?', label: 'This list', run: () => showKeys() },
  ];

  function KeyList() {
    return html`<div class="tf-keys">${all().filter((key) => key.label).map((key) => html`<div key=${key.label}>
      <span>${(key.show || key.press.toUpperCase()).split(' ').map((one) => html`<kbd key=${one}>${one}</kbd>`)}</span>${key.label}</div>`)}</div>`;
  }

  function showKeys() {
    const dialog = WB.dialog({ title: 'Keys', wide: true, bare: true, body: '<div data-part></div>' });
    dialog.onClose(mount(dialog.element.querySelector('[data-part]'), KeyList, {}, 'the keys'));
  }
  T.showKeys = showKeys;

  const isUnder = (key) => !key.beside && (WB.sidePanel.shown.peek() || (T.drop.open.peek() && WB.slotItems('ticket.keys').some((fill) => fill.keys.includes(key))));

  const isOff = (event) => event.defaultPrevented || event.isComposing || WB.state.view !== 'tickets' || document.querySelector(COVERED);

  document.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || isOff(event)) return;
    const key = all().find((one) => one.command && one.press === event.key);
    if (event.key === 'Enter' && event.target.closest?.('.tf :is(button, a, summary)')) event.preventDefault();
    if (key && !isUnder(key)) key.run(event);
  });

  document.addEventListener('keydown', (event) => {
    if (isOff(event) || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.(TYPING)) return;
    const key = all().find((one) => one.run && !one.command && one.press === event.key);
    if (!key || isUnder(key)) return;
    event.preventDefault();
    key.run(event);
  });

  // Escape while typing leaves the box (its text stays); the work keeps the focus.
  WB.onEscape(WB.ESCAPE.typing, () => {
    const typing = document.activeElement;
    if (WB.state.view !== 'tickets' || !typing?.matches('input, textarea, [contenteditable]')) return false;
    typing.blur();
    (document.querySelector('.tf-screen') || document.querySelector('.tf-centre'))?.focus({ preventScroll: true });
    return true;
  });
})();
