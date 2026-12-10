// Escape closes one thing at a time, the nearest first. Whatever can be closed says how near it is:
//   WB.onEscape(rank, close) → stop        useEscape(rank, close) in a component (a rank of null: not now)
// `close` answers false when it has nothing to close, and the next one is asked. Ranks: WB.ESCAPE. Dialogs, menus and
// dropdowns hear Escape before all of these.

(() => {
  const { useEffect, useRef } = WB.ui;
  const OWN_ESCAPE = '.backdrop, .menu, .dd-panel, .viewer';
  const closers = [];

  WB.ESCAPE = { list: 10, sidePanel: 20, typing: 30, screen: 40, centre: 50, cameFrom: 60 };

  WB.onEscape = (rank, close) => {
    const closer = { rank, close };
    closers.unshift(closer);
    closers.sort((a, b) => a.rank - b.rank);
    return () => closers.splice(closers.indexOf(closer), 1);
  };

  WB.ui.useEscape = (rank, close) => {
    const latest = useRef(close);
    latest.current = close;
    useEffect(() => (rank == null ? undefined : WB.onEscape(rank, () => latest.current())), [rank]);
  };

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || document.querySelector(OWN_ESCAPE)) return;
    if ([...closers].some(({ close }) => close() !== false)) event.preventDefault();
  });
})();
