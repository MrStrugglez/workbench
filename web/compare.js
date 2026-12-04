// The Compare control on the Changes tab: which part of the branch's history the diff shows. Everything is the
// default (where the branch started → what's on disk, each line marked by where it is: on GitLab, committed but not
// pushed, or not committed); the others narrow it down, and Custom compares any two points. WB.compare.query() is the
// pick for the server; picking another emits 'compare-changed'.

(() => {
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

  const state = { key: null, view: 'all', from: 'target', to: 'now' };

  function forTicket(key) {
    if (state.key === key) return;
    Object.assign(state, { key, view: 'all', from: 'target', to: 'now' });
  }

  const query = () => `view=${state.view}${state.view === 'custom' ? `&from=${encodeURIComponent(state.from)}&to=${encodeURIComponent(state.to)}` : ''}`;

  // `quiet` changes the pick without telling anyone, for a caller that loads the diff itself.
  function set(view, from, to, quiet) {
    const next = { view, from: from || state.from, to: to || state.to };
    if (next.view === state.view && next.from === state.from && next.to === state.to) return;
    Object.assign(state, next);
    if (!quiet) WB.emit('compare-changed', state);
  }

  const viewLabel = (view, data) => (view.id === 'since' && data?.rounds ? `Since review ${data.rounds}` : view.label);

  // The control: the view, the range it covers, and for Custom the two points.
  function html(data) {
    const views = VIEWS.filter((v) => v.id !== 'since' || data.rounds || state.view === 'since');
    const current = VIEWS.find((v) => v.id === state.view) || VIEWS[0];
    const range = data.baseLabel ? `${data.baseLabel} → ${data.endLabel}` : '';
    return `<div class="compare" title="${WB.esc(current.about)}">
        <label class="compare-label" for="compare-view">Compare</label>
        <select id="compare-view" data-compare="view" title="${WB.esc(current.about)}">
          ${views.map((v) => `<option value="${v.id}"${v.id === state.view ? ' selected' : ''}>${WB.esc(viewLabel(v, data))}</option>`).join('')}
        </select>
        ${state.view === 'custom' ? customHtml(data) : ''}
        ${range && state.view !== 'custom' ? `<span class="compare-range" title="From ${WB.esc(data.baseLabel)} to ${WB.esc(data.endLabel)}">${WB.esc(range)}</span>` : ''}
      </div>`;
  }

  function customHtml(data) {
    const commits = (data.commits || []).map((c) => [`commit:${c.hash}`, `${c.hash} ${c.subject}`]);
    const rounds = Array.from({ length: data.rounds || 0 }, (_, i) => [`round:${i + 1}`, `Review round ${i + 1}`]);
    const from = [['target', 'Where the branch started'], ...(data.pushed || state.from === 'pushed' ? [['pushed', 'On GitLab']] : []),
      ...(data.checkedOut ? [['head', 'The last commit']] : []), ...rounds, ...commits];
    const to = [['now', data.checkedOut ? 'Now, on disk' : 'Now'], ...(data.pushed || state.to === 'pushed' ? [['pushed', 'On GitLab']] : []),
      ...(data.checkedOut ? [['head', 'The last commit']] : []), ...commits];
    const select = (name, options, picked) => `<select data-compare="${name}" title="${name === 'from' ? 'Starting from' : 'Up to'}">
        ${options.map(([value, label]) => `<option value="${WB.esc(value)}"${value === picked ? ' selected' : ''}>${WB.esc(label)}</option>`).join('')}</select>`;
    return `<span class="compare-custom">${select('from', from, state.from)}<span class="muted">→</span>${select('to', to, state.to)}</span>`;
  }

  // A change in the control: a view, or one end of a custom range.
  function onChange(select) {
    const part = select.dataset.compare;
    if (part === 'view') set(select.value);
    else if (part === 'from') set('custom', select.value, state.to);
    else if (part === 'to') set('custom', state.from, select.value);
  }

  // Which layer a new-side line is in, for the stripe beside it: null when the view has no layers.
  function layerOf(file, number) {
    if (!file.layers || number == null) return null;
    if (!file.layerSets) file.layerSets = { unc: new Set(file.layers.uncommitted), local: new Set(file.layers.local) };
    if (file.layerSets.unc.has(number)) return 'unc';
    if (file.layerSets.local.has(number)) return 'local';
    return 'pushed';
  }

  // How many added lines are in each layer, for the legend: shown whenever some aren't on GitLab yet.
  function legend(files) {
    const counts = { pushed: 0, local: 0, unc: 0 };
    for (const file of files) {
      if (!file.layers) return '';
      const unc = file.layers.uncommitted.length;
      const local = file.layers.local.length;
      counts.unc += unc;
      counts.local += local;
      counts.pushed += Math.max(0, file.additions - unc - local);
    }
    if (!counts.local && !counts.unc) return '';
    return `<div class="legend" title="The stripe beside each added line says where it is">${LAYERS.filter((l) => counts[l.id]).map((l) => `
        <span class="legend-item ly-${l.id}"><span class="swatch"></span>${l.label} <span class="muted">${counts[l.id]}</span></span>`).join('')}</div>`;
  }

  WB.compare = { state, forTicket, query, set, html, onChange, layerOf, legend };
})();
