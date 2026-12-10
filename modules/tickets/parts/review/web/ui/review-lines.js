// The lines of one file, in one column or side by side, a block at a time (ui/review-paper.js says which are drawn). Each row
// carries data-key, data-old and data-new; under it come its threads and the comment box (ui/review-comments.js, ui/review-box.js).
// The lines being picked or commented on are lit, the one chosen with the keys is framed.

(() => {
  const { html, Fragment, useMemo, useRef, useLayoutEffect, useSignal, useComputed, Html } = WB.ui;
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const SIGN = { add: '+', del: '−', context: '' };
  const SIDE_PX = 8;
  const SIGN_PX = { one: 16, two: 14 };

  // Each line's code as HTML, coloured the first time one of them is drawn. Both versions are read whole and apart, as the
  // colours carry over lines (comments, strings). Kept as long as the diff is.
  const colours = new WeakMap();
  function coloursOf(path, hunks) {
    if (!colours.has(hunks)) {
      const lines = hunks.flatMap((hunk) => hunk.lines);
      const changed = WB.wordDiff.rangesOf(lines);
      const [before, now] = [WB.highlighter(path), WB.highlighter(path)];
      colours.set(hunks, new Map(lines.map((line) => {
        const old = line.type === 'add' ? null : before.line(line.text);
        const code = line.type === 'del' ? old : now.line(line.text);
        return [line, WB.wordDiff.mark(code, changed.get(line), line.type)];
      })));
    }
    return colours.get(hunks);
  }

  const Code = ({ line, code, kind = '' }) => html`<${Html} tag="span" class=${`cr-c${kind}`} html=${`${code}${line.noNewline ? ' <span class="cr-eol" title="No newline at the end of the file">⊘</span>' : ''}`} />`;

  function One({ row, codes, look }) {
    const { line } = row;
    return html`<div class=${`cr-line cr-${line.type}${look}`} data-key=${row.key} data-old=${line.old} data-new=${line.new}>
      <span class="cr-n">${line.old}</span><span class="cr-n">${line.new}</span><span class="cr-s">${SIGN[line.type]}</span><${Code} line=${line} code=${codes.get(line)} /></div>`;
  }

  function Half({ line, side, codes }) {
    if (!line) return html`<span class="cr-none"></span>`;
    const kind = line.type === 'context' ? '' : ` cr-${line.type}`;
    return html`<span class=${`cr-n${kind}`}>${R.rows.numberOn(line, side)}</span><span class=${`cr-s${kind}`}>${SIGN[line.type]}</span><${Code} line=${line} code=${codes.get(line)} kind=${kind} />`;
  }

  function Two({ row, codes, look }) {
    const [left, right] = row.pair;
    return html`<div class=${`cr-line cr-two${look}`} data-key=${row.key} data-old=${left?.old} data-new=${right?.new}>
      <${Half} line=${left} side="old" codes=${codes} /><${Half} line=${right} side="new" codes=${codes} /></div>`;
  }

  const Gap = ({ row, open }) => html`<button type="button" class="cr-gap" data-key=${row.key} title="Show them" onClick=${() => open(row.gap.id)}>
    ${row.gap.count} unchanged lines</button>`;

  function Under({ desk, row, box }) {
    if (!row.threads && !row.box) return null;
    return html`<div class="cr-under">${row.threads ? html`<${R.comments.LineThreads} desk=${desk} threads=${row.threads} />` : null}
      ${row.box ? html`<${R.LineBox} key="box" desk=${desk} box=${box} />` : null}</div>`;
  }

  const lookOf = (row, { unsaved, lit, chosen }) => [
    unsaved && R.rows.linesIn(row).some((line) => line.type !== 'del' && unsaved.has(line.new)) ? ' cr-unc' : '',
    lit && R.rows.isWithin(row, lit) ? ` cr-lit cr-lit-${lit.side}` : '',
    row.key === chosen ? ' cr-chosen' : '',
  ].join('');

  // Drawn while it's near the screen; else as high as it was, or will be.
  function Block({ desk, file, hunks, block, unsaved, open, box, boxed }) {
    const near = useSignal({ on: false });
    const element = useRef(null);
    const entry = useRef({ near, block }).current;
    entry.block = block;
    const picked = useComputed(() => (desk.picked.value?.path === file.path ? desk.picked.value : null)).value;
    const chosen = useComputed(() => (desk.line.value?.path === file.path ? desk.line.value.key : null)).value;
    useLayoutEffect(() => R.paper.block(element.current, entry), []);
    const now = near.value;
    if (!now.on) return html`<div class="cr-block" ref=${element} style=${{ height: `${now.block === block ? now.height : block.height}px` }}></div>`;
    const codes = coloursOf(file.path, hunks);
    const looks = { unsaved, lit: picked || boxed, chosen };
    return html`<div class="cr-block" ref=${element}>${block.rows.map((row) => html`<${Fragment} key=${row.key}>
      ${row.gap ? html`<${Gap} row=${row} open=${open} />` : html`<${row.pair ? Two : One} row=${row} codes=${codes} look=${lookOf(row, looks)} />`}
      <${Under} desk=${desk} row=${row} box=${box} /><//>`)}</div>`;
  }

  // Room for the longest line number.
  const numberPx = (lines) => Math.max(32, String(lines.reduce((most, line) => Math.max(most, line.old || 0, line.new || 0), 0)).length * 7 + 5);

  function emptyWords(file, part) {
    if (file.binary) return 'A binary file.';
    if (part === 'since') return 'Its text is back as it was when you reviewed it.';
    return file.status === 'R' ? 'Renamed, without other changes.' : 'Only its mode changed, or it is empty.';
  }

  function Lines({ desk, file }) {
    const level = desk.shown.value.level;
    const part = desk.partOf(file);
    const { hunks } = desk.diffOf(file);
    const threads = useComputed(() => desk.comments.on(file)).value;
    const gaps = useComputed(() => desk.gapsOf(file).join(' ')).value;
    const split = R.split.value;
    const width = useComputed(() => R.paper.size.value.width).value;
    const letter = useComputed(() => R.paper.size.value.letter).value;
    const lines = useMemo(() => hunks.flatMap((hunk) => hunk.lines), [hunks]);
    const number = useMemo(() => numberPx(lines), [lines]);
    const columns = Math.max(20, Math.floor((split ? width / 2 - number - SIGN_PX.two - SIDE_PX : width - 2 * number - SIGN_PX.one - SIDE_PX) / letter));
    const unsaved = useMemo(() => (level !== 'uncommitted' && file.layers?.uncommitted.length ? new Set(file.layers.uncommitted) : null), [file, level]);
    const open = useMemo(() => (id) => desk.gaps.set(`${file.path}:${id}`, true), [desk, file.path]);
    const box = useComputed(() => (desk.box.value?.path === file.path ? desk.box.value : null)).value;
    const model = useMemo(() => R.rows.of(lines, { split, columns, threads, level, box, open: gaps.split(' ') }), [lines, split, columns, threads, gaps, level, box]);
    const boxed = useMemo(() => (model.moved === null ? null : { side: box.side, line: box.line + model.moved, endLine: box.endLine + model.moved }), [model, box]);
    const empty = file.binary || !lines.length;
    const isGone = level === 'all' && (model.gone.length || model.boxGone);
    return html`<div class="cr-lines" style=${{ '--cr-number': `${number}px` }}>
      ${isGone ? html`<div class="cr-under cr-gone"><${R.comments.LineThreads} desk=${desk} threads=${model.gone} gone=${true} />
        ${model.boxGone ? html`<${R.LineBox} key="box" desk=${desk} box=${box} gone />` : null}</div>` : null}
      ${empty ? html`<p class="cr-note">${emptyWords(file, part)}</p>` : null}
      ${model.blocks.map((block) => html`<${Block} key=${`${part} ${split} ${block.key}`} desk=${desk} file=${file} hunks=${hunks} block=${block} unsaved=${unsaved} open=${open} box=${box} boxed=${boxed} />`)}</div>`;
  }

  Object.assign(R, { Lines, coloursOf });
})();
