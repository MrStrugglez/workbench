// The Agents view's toolbar: Map | Trace | Office, the filters (search, repo, live only; remembered), and how many
// agents there are, with the chats you hid to show again.

(() => {
  const { html, useResource, ActButton } = WB.ui;
  const A = WB.agents;

  const MODES = [
    { id: 'map', label: 'Map' },
    { id: 'trace', label: 'Trace' },
    { id: 'office', label: 'Office', title: "Your agents walking between the office's rooms as they work" },
  ];

  function choose(id, mode) {
    if (id === 'map') location.hash = '#agents';
    else if (id === 'office') location.hash = '#agents/office';
    else if (mode !== 'trace') A.pick(A.lastPick?.id, A.lastPick?.sub);
  }

  function Count({ data }) {
    if (!data) return null;
    const live = data.agents.filter(A.isLive).length;
    return html`<span class="muted small ag-count">
      ${data.agents.length ? `${live} working · ${data.agents.length} in the last day` : ''}
      ${data.hidden.length ? html`${data.agents.length ? ' · ' : ''}<${ActButton} class="link-button" title="Show the chats you hid again"
          task=${() => WB.api('/api/config', { hiddenAgents: [] })} then=${[A.list]}>Show ${data.hidden.length} hidden<//>` : null}
    </span>`;
  }

  A.Toolbar = function Toolbar({ mode }) {
    const { data } = useResource(A.list);
    const filters = A.filters.value;
    const repos = [...new Set((data?.agents || []).map(A.repoOf))].sort();
    if (filters.repo && !repos.includes(filters.repo)) repos.unshift(filters.repo);
    return html`<div class="ag-toolbar">
      <div class="seg">${MODES.map((m) => html`<button key=${m.id} type="button" class=${mode === m.id ? 'on' : ''} title=${m.title}
        onClick=${() => choose(m.id, mode)}>${m.label}</button>`)}</div>
      <input id="ag-search" class="ag-filter" type="search" placeholder="Search agents" autocomplete="off" value=${filters.search}
        onInput=${(event) => A.setFilter('search', event.target.value)} />
      <select id="ag-repo" class="ag-filter" title="Repo" value=${filters.repo} onChange=${(event) => A.setFilter('repo', event.target.value)}>
        <option value="">All repos</option>
        ${repos.map((repo) => html`<option key=${repo} value=${repo}>${repo}</option>`)}
      </select>
      <label class="ag-live ag-filter"><input id="ag-live" type="checkbox" checked=${filters.live}
        onChange=${(event) => A.setFilter('live', event.target.checked)} /> Live only</label>
      <div class="spacer"></div>
      <${Count} data=${data} />
    </div>`;
  };
})();
