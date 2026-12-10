// Times that tick (docs/state.md): <Ago at=…/> ("3 minutes ago", every 30 s) and <Since at=… until=…/> ("2m 14s",
// every second while running). They're the only parts that redraw with the clock, so nothing else has to.

(() => {
  const { html, signal } = WB.ui;
  const seconds = signal(Date.now());
  const halfMinutes = signal(Date.now());
  setInterval(() => {
    if (document.hidden) return;
    seconds.value = Date.now();
    if (seconds.value - halfMinutes.value >= 30000) halfMinutes.value = seconds.value;
  }, 1000);

  const stamp = (value) => new Date(value).toLocaleString();

  // How long from `at` to `until` (or now): 45s, 2m 14s, 1h 3m.
  WB.duration = (milliseconds) => {
    const total = Math.max(0, Math.round(milliseconds / 1000));
    const [hours, minutes, secs] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
    if (hours) return `${hours}h ${minutes}m`;
    return minutes ? `${minutes}m ${secs}s` : `${secs}s`;
  };

  function Ago({ at }) {
    halfMinutes.value;
    if (!at) return null;
    return html`<time datetime=${new Date(at).toISOString()} title=${stamp(at)}>${WB.timeAgo(at)}</time>`;
  }

  function Since({ at, until }) {
    const now = until ? new Date(until).getTime() : seconds.value;
    if (!at) return null;
    return html`<time title=${`Since ${stamp(at)}`}>${WB.duration(now - new Date(at).getTime())}</time>`;
  }

  Object.assign(WB.ui, { Ago, Since, now: seconds });
})();
