// Which part of the ticket's work the diff shows, as three levels: All changes (where the branch left its base → your files
// now), Since I reviewed (the same, without the files you've reviewed as they are, and only what changed in the ones you
// had) and Uncommitted (the last commit → now). The pick is a signal (WB.compare.level); the first two are one answer from
// the server (WB.compare.query()). A merged ticket has no levels: it shows what its merge request changed.

(() => {
  const { html, signal } = WB.ui;
  const LEVELS = [
    { id: 'all', label: 'All changes', about: 'Everything the branch changes, up to your files now' },
    { id: 'since', label: 'Since I reviewed', about: 'Files you haven\'t reviewed, and only what changed in the ones you had' },
    { id: 'uncommitted', label: 'Uncommitted', about: 'What isn\'t committed yet' },
  ];
  // Where each layer is, as the stripe beside each line shows it.
  const LAYERS = [
    { id: 'pushed', label: 'On GitLab' },
    { id: 'local', label: 'Committed, not pushed' },
    { id: 'unc', label: 'Uncommitted' },
  ];

  const level = signal('all');
  let ticket = null;

  function forTicket(key) {
    if (ticket !== key) level.value = 'all';
    ticket = key;
  }
  const query = (name = level.value) => `level=${name === 'uncommitted' ? 'uncommitted' : 'all'}`;

  function set(name) {
    if (name === level.value || !LEVELS.some((l) => l.id === name)) return;
    level.value = name;
    WB.emit('compare-changed', name);
  }

  // What's compared, in words.
  function Range({ data }) {
    const now = data.checkedOut ? 'your files now' : 'its last commit';
    if (level.value === 'uncommitted') return html`<span class="compare-range">the last commit → ${now}</span>`;
    const base = html`<strong>${data.target}</strong>${data.targetFrom === 'default' ? ', the project\'s default,' : ''}`;
    return html`<span class="compare-range">${level.value === 'since' ? 'what you reviewed, else where it left ' : 'where it left '}${base} → ${now}</span>`;
  }

  function Compare({ data }) {
    const counts = WB.changes.counts();
    return html`<div class="compare">
      <div class="seg small-seg" role="group" aria-label="What the diff shows">
        ${LEVELS.map(({ id, label, about }) => html`<button type="button" key=${id} data-level=${id} title=${about} class=${id === level.value ? 'on' : ''}
          aria-pressed=${id === level.value ? 'true' : 'false'} onClick=${() => WB.diffView.showLevel(id)}>${label}${counts ? html` <span class="seg-count">${counts[id]}</span>` : null}</button>`)}
      </div>
      ${data.note || !data.target ? null : html`<${Range} data=${data} />`}
    </div>`;
  }

  // In place of the levels once it's merged: the merge request, and what never made it in.
  function Merged({ data, mr }) {
    const left = data.left || [];
    return html`<div class="compare">
      <span>Merged in <a href=${mr.webUrl} target="_blank" rel="noopener">!${mr.iid}</a></span>
      ${left.length ? html`<span class="warn-text small" data-never-merged title=${left.join('\n')}>${left.length === 1 ? '1 file was' : `${left.length} files were`} never merged</span>` : null}
    </div>`;
  }

  // Which layer a new-side line is in, for the stripe beside it: null when the file has no layers.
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
    for (const file of files.filter((f) => f.layers)) {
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

  WB.compare = { level, forTicket, query, set, layerOf, Compare, Merged, Legend };
})();
