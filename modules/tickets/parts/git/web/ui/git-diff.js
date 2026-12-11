// One file's change on the Git screen: <Change ticket file />. The whole file is there; what didn't change lies behind "Line 41" bars that open.
// A long one is drawn as you scroll.

(() => {
  const { html, useEffect, useMemo, useRef, useState, Html, Icon, Loaded } = WB.ui;
  const G = WB.tickets.git;
  if (!G) return;
  const PIECE = 300;
  const AHEAD = '600px';
  const SIGN = { add: '+', del: '−', context: '' };
  const KINDS = { add: 'is-add', del: 'is-del', context: '' };

  // Old and new lines each keep their own state (an open comment, a string over lines).
  function coloured(hunks, path) {
    const [before, after] = [WB.highlighter(path), WB.highlighter(path)];
    return hunks.flatMap((hunk) => hunk.lines).map((line) => {
      if (line.type === 'del') return before.line(line.text);
      if (line.type === 'context') before.line(line.text);
      return after.line(line.text);
    });
  }

  function Lines({ change, path }) {
    const [opened, setOpened] = useState(() => new Set());
    const [most, setMost] = useState(PIECE);
    const more = useRef(null);
    const code = useMemo(() => coloured(change.hunks, path), [change, path]);
    const rows = useMemo(() => G.folded(change.hunks, opened), [change, opened]);
    useEffect(() => {
      if (!more.current) return undefined;
      const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setMost((now) => now + PIECE); }, { rootMargin: AHEAD });
      seen.observe(more.current);
      return () => seen.disconnect();
    }, [most, rows]);
    return html`<div class="tg-code">${rows.slice(0, most).map((row) => (row.line
      ? html`<div key=${row.at} class=${`tg-line ${KINDS[row.line.type]}`}><i>${row.line.old ?? ''}</i><i>${row.line.new ?? ''}</i><i>${SIGN[row.line.type]}</i>
          <${Html} tag="span" html=${`${code[row.at]}${row.line.noNewline ? ' <span class="tg-eol" title="No newline at the end of the file">⊘</span>' : ''}`} /></div>`
      : html`<button key=${`bar ${row.bar}`} type="button" class="tg-bar-line" title=${`Show ${G.plural(row.hidden, 'unchanged line')}`} onClick=${() => setOpened(new Set([...opened, row.bar]))}>
          ${row.next ? `Line ${row.next}` : G.plural(row.hidden, 'more line')}</button>`))}
      ${rows.length > most ? html`<div ref=${more} class="tg-more"></div>` : null}</div>`;
  }

  const Note = ({ children }) => html`<p class="tg-note">${children}</p>`;
  const commitOf = (id) => (id.replace(/0/g, '') ? id.slice(0, 7) : 'none');

  // What a change is besides its lines.
  function notes(file) {
    return [
      file.old ? `Renamed from ${file.old}` : null,
      file.executable === true ? 'Can be run as a program now' : file.executable === false ? 'Can no longer be run as a program' : null,
      file.kind === 'link' ? 'A link to another file' : null,
    ].filter(Boolean);
  }

  // While a newer version of the file is asked for, the last one stays drawn: the place you scrolled to and the lines you opened stay.
  function Change({ ticket, file }) {
    const resource = file.kind === 'submodule' ? null : G.file(ticket, file);
    const state = WB.ui.useResource(resource);
    const last = useRef(null);
    if (state.data) last.current = state.data;
    if (file.kind === 'submodule') return html`<${Note}>A submodule: from commit ${commitOf(file.oldBlob)} to ${commitOf(file.blob)}.<//>`;
    const change = state.data || (state.status !== 'failed' ? last.current : null);
    const body = () => {
      if (change.binary) return html`<${Note}>Not a text file, so there are no lines to show.<//>`;
      if (change.tooBig) return html`<${Note}>Too big to show here. Open it in VS Code.<//>`;
      if (!change.hunks.length) return notes(file).length ? null : html`<${Note}>${file.status === 'A' ? 'A new file with nothing in it.' : 'No lines changed.'}<//>`;
      return html`<${Lines} change=${change} path=${file.path} />`;
    };
    return html`${notes(file).map((note) => html`<${Note} key=${note}>${note}<//>`)}
      ${change ? body() : html`<${Loaded} resource=${resource} skeleton="text" failed="Couldn't read this file's change">${() => null}<//>`}`;
  }

  function Counts({ ticket, file }) {
    const known = WB.ui.useResource(file.kind === 'submodule' ? null : G.file(ticket, file)).data;
    return known?.hunks ? html`<span class="tg-counts"><b class="tg-ok">+${known.additions}</b> <b class="tg-bad">−${known.deletions}</b></span>` : null;
  }

  function FileView({ ticket, file, facts, busy }) {
    const body = useRef(null);
    useEffect(() => { body.current.scrollTop = 0; }, [file.path]);
    const off = busy ? 'One moment' : facts?.off.discard;
    return html`<header class="tg-file-head"><div class="tg-grow"><b title=${file.path}>${G.nameOf(file.path)}</b><small title=${file.path}><bdi>${G.folderOf(file.path)}</bdi></small></div>
        <${Counts} ticket=${ticket} file=${file} />
        ${file.status === 'D' ? null : html`<button type="button" class="button" onClick=${() => G.openIn(ticket, 'vscode', file.path)}>Open in VS Code</button>`}
        ${facts ? html`<button type="button" class="button" data-act="discard" disabled=${Boolean(off)} title=${off} onClick=${(event) => G.askDiscard(ticket, file, event.currentTarget)}>Discard…</button>` : null}</header>
      <div class="tg-scroll" ref=${body} tabindex="-1"><${Change} key=${file.path} ticket=${ticket} file=${file} /></div>`;
  }

  // In a commit: the files under each other, the first one open.
  function Folding({ ticket, file, first }) {
    const [open, setOpen] = useState(first);
    return html`<button type="button" class="tg-fold" aria-expanded=${String(open)} onClick=${() => setOpen(!open)}><span><${Icon} name="chevron" /></span>
        <span class="tg-grow" title=${file.path}>${G.nameOf(file.path)}</span>${open ? html`<${Counts} ticket=${ticket} file=${file} />` : null}<b class=${`tg-status is-${file.status}`}>${file.status}</b></button>
      ${open ? html`<${Change} ticket=${ticket} file=${file} />` : null}`;
  }

  Object.assign(G, { FileView, Folding, Change });
})();
