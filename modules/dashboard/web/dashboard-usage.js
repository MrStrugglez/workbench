// The Dashboard's Usage card: what Claude cost at API prices over the last five hours, today or the last seven days
// (the choice remembered), as columns over time, tokens, and breakdowns by model, app and ticket or project.

(() => {
  const { html, useState, Loaded } = WB.ui;
  const RANGE_KEY = 'workbench.dash.usage';
  const USAGE_RANGES = [['fiveHours', '5 hours'], ['today', 'Today'], ['week', '7 days']];

  const lastHours = (hours, count) => {
    const now = new Date().getHours();
    return hours.slice(Math.max(0, now - count + 1), now + 1);
  };

  function Columns({ series }) {
    const { money } = WB.dashboard;
    const most = Math.max(...series, 0.01);
    return html`<div class="usage-columns" aria-hidden="true">${series.map((value) =>
      html`<i style=${`height:${Math.max(value > 0 ? 8 : 3, (value / most) * 100)}%`} title=${money(value)}></i>`)}</div>`;
  }

  function Breakdown({ title, rows, total }) {
    const { money } = WB.dashboard;
    if (!rows.length) return null;
    return html`<div class="usage-group"><div class="usage-group-title">${title}</div>${rows.map(([name, cost]) => {
      const share = total ? (cost / total) * 100 : 0;
      return html`<div class="usage-row" key=${name} title=${`${name}: ${money(cost)}`}>
        <span class="usage-name">${name}</span>
        <span class="usage-bar"><i style=${`width:${Math.max(2, share)}%`}></i></span>
        <span class="usage-share">${share < 1 ? '<1' : Math.round(share)}%</span><span class="usage-cost">${money(cost)}</span></div>`;
    })}</div>`;
  }

  function Usage({ usage, range: rangeKey }) {
    const { money, tokens } = WB.dashboard;
    const range = usage[rangeKey];
    const series = rangeKey === 'week' ? usage.days : rangeKey === 'today' ? usage.hours : lastHours(usage.hours, 5);
    return html`
      <div class="usage-head">
        <div><div class="usage-total">${money(range.cost)}</div><div class="usage-note">at API prices · ${range.replies} replies</div></div>
        <${Columns} series=${series} />
      </div>
      <div class="usage-tokens">
        <span><strong>${tokens(range.output)}</strong> written</span>
        <span><strong>${tokens(range.input)}</strong> read new</span>
        <span><strong>${tokens(range.cacheRead)}</strong> from cache</span>
      </div>
      <${Breakdown} title="By model" rows=${range.byModel} total=${range.cost} />
      <${Breakdown} title="By app" rows=${range.bySource} total=${range.cost} />
      <${Breakdown} title="By ticket or project" rows=${range.byWork.slice(0, 6)} total=${range.cost} />`;
  }

  function UsageCard() {
    const [range, setRange] = useState(() => localStorage.getItem(RANGE_KEY) || 'today');
    const pick = (key) => {
      setRange(key);
      localStorage.setItem(RANGE_KEY, key);
    };
    return html`<section class="card">
      <div class="card-head"><h2>Usage</h2>
        <div class="seg">${USAGE_RANGES.map(([key, label]) => html`<button type="button" key=${key} data-usage=${key}
          class=${range === key ? 'on' : ''} onClick=${() => pick(key)}>${label}</button>`)}</div></div>
      <${Loaded} resource=${WB.dashboard.data()} skeleton="text" failed="Couldn't count tokens">
        ${(data) => html`<${Usage} usage=${data.usage} range=${range} />`}
      <//>
    </section>`;
  }

  WB.dashboard.UsageCard = UsageCard;
})();
