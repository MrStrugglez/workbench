// The Compare control on the Changes tab: which part of the branch's history the diff shows. Everything is the
// default (where the branch started → what's on disk, each line marked by where it is: on GitLab, committed but not
// pushed, or not committed); the others narrow it down, and Custom compares any two points. The pick is a signal
// (WB.compare.pick), WB.compare.query() is it for the server, and picking another also emits 'compare-changed'.

(() => {
  const { html, signal } = WB.ui;
  const VIEWS = [
    { id: 'all', label: 'Everything', about: 'The whole branch, up to what\'s on disk now' },
    { id: 'gitlab', label: 'On GitLab', about: 'The branch as it is on GitLab: what your colleagues see and comment on' },
    { id: 'unpushed', label: 'Not pushed yet', about: 'What only this Mac has: commits not pushed and work not committed' },
    { id: 'uncommitted', label: 'Uncommitted', about: 'What isn\'t committed yet' },
    { id: 'todo', label: 'Still to review', about: 'Files you haven\'t reviewed yet, and only what changed in the ones you have' },
    { id: 'since', label: 'Since my last review', about: 'What changed since you last sent a review to Claude' },
    { id: 'custom', label: 'Custom range…', about: 'Any two points: where the branch started, a commit, a review round, GitLab or now' },
  ];
  // Where each layer is, as the stripe beside each line shows it.
  const LAYERS = [
    { id: 'pushed', label: 'On GitLab' },
    { id: 'local', label: 'Committed, not pushed' },
    { id: 'unc', label: 'Uncommitted' },
  ];

  const pick = signal({ key: null, view: 'all', from: 'target', to: 'now' });

  function forTicket(key) {
    if (pick.value.key !== key) pick.value = { key, view: 'all', from: 'target', to: 'now' };
  }

  const query = ({ view, from, to } = pick.value) => `view=${view}${view === 'custom' ? `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : ''}`;

  // `quiet` changes the pick without the event (everything that draws follows the signal either way).
  function set(view, from, to, quiet) {
    const now = pick.value;
    const next = { ...now, view, from: from || now.from, to: to || now.to };
    if (next.view === now.view && next.from === now.from && next.to === now.to) return;
    pick.value = next;
    if (!quiet) WB.emit('compare-changed', next);
  }

  const viewLabel = (view, data) => (view.id === 'since' && data?.rounds ? `Since review ${data.rounds}` : view.label);

  // A <select> in its own span: the dropdown (dropdown.js) puts its button right after it, so it goes with it.
  function Choice({ name, id, title, options, value }) {
    return html`<span class="compare-choice"><select id=${id} data-compare=${name} title=${title} value=${value}
        onChange=${(event) => onChange(name, event.currentTarget.value)}>
      ${options.map(([option, label]) => html`<option key=${option} value=${option}>${label}</option>`)}</select></span>`;
  }

  // The control: the view, the range it covers, and for Custom the two points.
  function Compare({ data }) {
    const { view } = pick.value;
    const views = VIEWS.filter((v) => v.id !== 'since' || data.rounds || view === 'since');
    const current = VIEWS.find((v) => v.id === view) || VIEWS[0];
    const range = data.baseLabel ? `${data.baseLabel} → ${data.endLabel}` : '';
    return html`<div class="compare" title=${current.about}>
      <label class="compare-label" for="compare-view">Compare</label>
      <${Choice} name="view" id="compare-view" title=${current.about} value=${view} options=${views.map((v) => [v.id, viewLabel(v, data)])} />
      ${view === 'custom' ? html`<${Custom} data=${data} />` : null}
      ${range && view !== 'custom' ? html`<span class="compare-range" title=${`From ${data.baseLabel} to ${data.endLabel}`}>${range}</span>` : null}
    </div>`;
  }

  function Custom({ data }) {
    const { from: picked, to: until } = pick.value;
    const commits = (data.commits || []).map((c) => [`commit:${c.hash}`, `${c.hash} ${c.subject}`]);
    const rounds = Array.from({ length: data.rounds || 0 }, (_, i) => [`round:${i + 1}`, `Review round ${i + 1}`]);
    const from = [['target', 'Where the branch started'], ...(data.pushed || picked === 'pushed' ? [['pushed', 'On GitLab']] : []),
      ...(data.checkedOut ? [['head', 'The last commit']] : []), ...rounds, ...commits];
    const to = [['now', data.checkedOut ? 'Now, on disk' : 'Now'], ...(data.pushed || until === 'pushed' ? [['pushed', 'On GitLab']] : []),
      ...(data.checkedOut ? [['head', 'The last commit']] : []), ...commits];
    return html`<span class="compare-custom">
      <${Choice} name="from" title="Starting from" options=${from} value=${picked} />
      <span class="muted">→</span>
      <${Choice} name="to" title="Up to" options=${to} value=${until} />
    </span>`;
  }

  // A change in the control: a view, or one end of a custom range.
  function onChange(part, value) {
    const { from, to } = pick.value;
    if (part === 'view') set(value);
    else if (part === 'from') set('custom', value, to);
    else if (part === 'to') set('custom', from, value);
  }

  // Which layer a new-side line is in, for the stripe beside it: null when the view has no layers.
  const layerSets = new WeakMap();
  function layerOf(file, number) {
    if (!file.layers || number == null) return null;
    if (!layerSets.has(file)) layerSets.set(file, { unc: new Set(file.layers.uncommitted), local: new Set(file.layers.local) });
    const sets = layerSets.get(file);
    if (sets.unc.has(number)) return 'unc';
    if (sets.local.has(number)) return 'local';
    return 'pushed';
  }

  // How many added lines are in each layer, for the legend: shown whenever some aren't on GitLab yet.
  function Legend({ files }) {
    const counts = { pushed: 0, local: 0, unc: 0 };
    for (const file of files) {
      if (!file.layers) return null;
      const unc = file.layers.uncommitted.length;
      const local = file.layers.local.length;
      counts.unc += unc;
      counts.local += local;
      counts.pushed += Math.max(0, file.additions - unc - local);
    }
    if (!counts.local && !counts.unc) return null;
    return html`<div class="legend" title="The stripe beside each added line says where it is">${LAYERS.filter((l) => counts[l.id]).map((l) => html`
      <span class="legend-item ly-${l.id}" key=${l.id}><span class="swatch"></span>${l.label} <span class="muted">${counts[l.id]}</span></span>`)}</div>`;
  }

  WB.compare = {
    pick, forTicket, query, set, layerOf, Compare, Legend,
    get state() { return pick.value; },
  };
})();
