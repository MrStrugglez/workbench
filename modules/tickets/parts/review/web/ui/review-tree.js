// Beside the diff: the tree, with every file of the branch whatever the level (the ones left to review are bright), and the map,
// with a block for each file the level shows. Pressing a file in either goes to it.

(() => {
  const { html, useRef, useEffect, useComputed, useMemo, Fragment, Icon } = WB.ui;
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const A = R.acts;
  const ROOM_PX = 40;
  const TREE = 'review-tree';
  WB.resizable(TREE, { min: 160, get max() { return 420 / window.innerWidth; }, measureFrom: 'left', element: () => document.querySelector('.cr-tree') });

  const Wrapping = ({ text }) => R.tree.pieces(text).map((piece, index) => html`<${Fragment} key=${index}>${piece}<wbr /><//>`);

  function Box({ state, label, press }) {
    return html`<button type="button" class=${`cr-box cr-box-${state}`} role="checkbox" aria-checked=${state} aria-label=${label} data-line=${label} onClick=${press}>
      ${state === 'true' ? html`<${Icon} name="check" />` : state === 'mixed' ? html`<i></i>` : null}</button>`;
  }

  function FolderRow({ desk, row }) {
    const done = row.files.filter(desk.isReviewed).length;
    const all = done === row.files.length;
    return html`<div class="cr-row cr-folder" style=${{ '--depth': row.depth }}>
      <button type="button" class="cr-go" aria-expanded=${row.closed ? 'false' : 'true'} title=${row.folder} onClick=${() => desk.folders.set(row.folder, !row.closed)}>
        <${Icon} name="chevron" /><span class="cr-label"><${Wrapping} text=${row.label} /></span></button>
      ${desk.merged.value ? null : html`<${Box} state=${all ? 'true' : done ? 'mixed' : 'false'} press=${() => A.markFolder(desk, row.folder, row.files)}
        label=${all ? `All of ${row.label} is reviewed. Take the marks off` : `Mark all ${row.files.length} in ${row.label} reviewed${done ? ` (${done} are)` : ''}`} />`}
    </div>`;
  }

  function FileRow({ desk, row: { file, name, depth } }) {
    const here = useComputed(() => desk.current.value === file.path).value;
    const reviewed = useComputed(() => desk.isReviewed(file)).value;
    const shown = useComputed(() => Boolean(desk.inLevel(file.path))).value;
    const dot = name.lastIndexOf('.');
    const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    return html`<div class=${`cr-row${shown && !reviewed && !desk.merged.value ? ' cr-left' : ''}${here ? ' cr-here' : ''}`} data-file=${file.path} style=${{ '--depth': depth }}>
      <button type="button" class="cr-go" aria-current=${here ? 'location' : null} title=${`${file.path}${shown ? '' : "\nNot at this level: opens All changes"}`} onClick=${() => A.goTo(desk, file.path)}>
        <span class="cr-label"><${Wrapping} text=${stem} /><em>${ending}</em></span><${R.comments.Dots} desk=${desk} file=${file} /></button>
      ${desk.merged.value ? null : html`<${Box} state=${reviewed ? 'true' : 'false'} label=${reviewed ? `${name} is reviewed. Take the mark off` : `Mark ${name} reviewed`}
        press=${() => A.toggle(desk, file, { go: false })} />`}
    </div>`;
  }

  // Keeps the file you're on in sight, without moving anything else.
  function useInSight(tree, desk) {
    const path = desk.current.value;
    useEffect(() => {
      const row = tree.current?.querySelector('.cr-here');
      if (!row) return;
      const { offsetTop: top } = row;
      const { scrollTop, clientHeight } = tree.current;
      if (top < scrollTop + ROOM_PX || top > scrollTop + clientHeight - ROOM_PX) tree.current.scrollTop = top - clientHeight / 3;
    }, [path]);
  }

  function Tree({ desk }) {
    const tree = useRef(null);
    const { all, reviewed } = desk.counts.value;
    const level = desk.shown.value.level;
    const files = useMemo(() => desk.files.value.filter((file) => !file.undone || level === 'since'), [desk.files.value, level]);
    const closed = desk.folders.list.value;
    const rows = useMemo(() => R.tree.rows(files, closed), [files, closed]);
    useInSight(tree, desk);
    return html`<nav class="cr-tree" ref=${tree} aria-label="Files">
        ${desk.merged.value ? null : html`<div class="cr-progress"><span class="cr-bar"><i style=${{ width: `${all ? (100 * reviewed) / all : 0}%` }}></i></span>${reviewed} of ${all} reviewed</div>`}
        ${rows.map((row) => (row.file ? html`<${FileRow} key=${row.file.path} desk=${desk} row=${row} />` : html`<${FolderRow} key=${`${row.folder}/`} desk=${desk} row=${row} />`))}
      </nav><div class="splitter cr-grip" data-resize=${TREE} title="Drag to resize, double-click to reset"></div>`;
  }

  // As high as the square root of its changed lines; a reviewed one is smaller and quiet.
  function MapBlock({ desk, file }) {
    const here = useComputed(() => desk.current.value === file.path).value;
    const reviewed = useComputed(() => desk.isReviewed(file)).value;
    const { additions, deletions } = desk.diffOf(file);
    const share = Math.sqrt(Math.max(1, additions + deletions)) * (reviewed ? 0.6 : 2);
    return html`<button type="button" tabindex="-1" class=${`cr-spot${reviewed || desk.merged.value ? ' cr-quiet' : ''}${here ? ' cr-here' : ''}`} style=${{ flexGrow: share }}
      aria-label=${file.path} data-line=${A.nameOf(file.path)} onClick=${() => A.goTo(desk, file.path)}><${R.comments.Dots} desk=${desk} file=${file} /></button>`;
  }

  const FileMap = ({ desk }) => html`<div class="cr-map">${desk.shown.value.files.map((file) => html`<${MapBlock} key=${file.path} desk=${desk} file=${file} />`)}</div>`;

  Object.assign(R, { Tree, FileMap });
})();
