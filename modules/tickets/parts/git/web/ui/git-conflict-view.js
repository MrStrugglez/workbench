// One conflicted file on the right: its text with each conflict's two sides, Use one version and Resolve in VS Code; once resolved, what it now
// holds against this branch's version, with Undo. A file git can't put markers in (deleted on one side, binary) needs a version chosen.

(() => {
  const { html, useMemo, useState, Html, Icon, Loaded } = WB.ui;
  const G = WB.tickets.git;
  if (!G) return;
  const { nameOf, folderOf } = G;
  const PIECE_LINES = 4000;
  const AROUND = 3;

  // Each line coloured as code, each side going on from the lines before the conflict.
  function coloured(regions, path) {
    const colour = WB.highlighter(path);
    return regions.map((piece) => (piece.lines ? { lines: piece.lines.map((line) => colour.line(line)) }
      : { ours: piece.ours.map((line) => colour.line(line)), base: piece.base?.map((line) => colour.line(line)), theirs: piece.theirs.map((line) => colour.line(line)) }));
  }

  const numbered = (lines, at, tone) => lines.map((line, index) => html`<div key=${at + index} class=${`tg-line tg-cline ${tone || ''}`}><i>${at + index}</i><${Html} tag="span" html=${line} /></div>`);

  function Side({ name, lines, at, tone }) {
    return html`<div class=${`tg-side ${tone}`}><div class="tg-side-name">${name}</div>${numbered(lines, at, tone)}</div>`;
  }

  // Line numbers are the file's own, as VS Code shows them, markers counted. What lies between conflicts is folded but for three lines
  // at each side; its bar opens it. Every conflict is drawn; past PIECE_LINES drawn lines, unchanged ones are folded whole.
  function Pieces({ regions, target, path }) {
    const code = useMemo(() => coloured(regions, path), [regions, path]);
    const [opened, setOpened] = useState(() => new Set());
    let shown = 0;
    const plain = (piece, lines, index) => {
      const full = shown > PIECE_LINES;
      const head = index > 0 && !full ? AROUND : 0;
      const tail = index < regions.length - 1 && !full ? AROUND : 0;
      if (opened.has(index) || lines.length <= head + tail + 1) {
        shown += lines.length;
        return numbered(lines, piece.at);
      }
      const hidden = lines.length - head - tail;
      shown += head + tail;
      return html`${numbered(lines.slice(0, head), piece.at)}
        <button key=${`bar ${index}`} type="button" class="tg-bar-line tg-cbar" title=${`Show ${G.plural(hidden, 'unchanged line')}`} onClick=${() => setOpened(new Set([...opened, index]))}>
          ${index < regions.length - 1 ? `Line ${piece.at + head + hidden}` : G.plural(hidden, 'more line')}</button>
        ${numbered(lines.slice(lines.length - tail), piece.at + lines.length - tail)}`;
    };
    return html`<div class="tg-code">${regions.map((piece, index) => {
      const lines = code[index];
      if (piece.lines) return plain(piece, lines.lines, index);
      shown += piece.ours.length + piece.theirs.length;
      return html`<div class="tg-conflict-block" key=${`c${piece.at}`}><${Side} name="This branch" lines=${lines.ours} at=${piece.at + 1} tone="is-ours" />
        ${piece.base ? html`<${Side} name="Before both" lines=${lines.base} at=${piece.at + 2 + piece.ours.length} tone="is-base" />` : null}
        <${Side} name=${target} lines=${lines.theirs} at=${piece.at + 2 + piece.ours.length + (piece.base ? piece.base.length + 1 : 0)} tone="is-theirs" /></div>`;
    })}</div>`;
  }

  const Note = ({ children }) => html`<p class="tg-note tg-note-line">${children}</p>`;

  function withoutMarkers(file, target) {
    if (file.kind === 'deleted') return file.ours ? `This branch changed it; ${target} deleted it.` : `${target} changed it; this branch deleted it.`;
    if (file.kind === 'binary') return `Not a text file, so git can't show both sides in it. Choose a version.`;
    return 'Git can only take one side of this. Choose a version.';
  }

  function Body({ ticket, facts, file }) {
    const target = facts.target;
    const disk = facts.files.find((each) => each.path === file.path);
    if (file.resolved) {
      return html`${disk ? html`<${G.Change} key=${`${disk.oldBlob} ${disk.blob}`} ticket=${ticket} file=${disk} />` : html`<${Note}>The same as this branch's file, without ${target}'s changes.<//>`}`;
    }
    if (file.kind !== 'text' || !disk || disk.status === 'D') return html`<${Note}>${withoutMarkers(file, target)}<//>`;
    return html`<${Loaded} resource=${G.conflict(ticket, disk.blob)} skeleton="text" failed="Couldn't read this file">
      ${(found) => (found.regions ? html`<${Pieces} regions=${found.regions} target=${target} path=${file.path} />` : html`<${Note}>${found.binary ? 'Not a text file.' : 'Too big to show here. Open it in VS Code.'}<//>`)}<//>`;
  }

  function Choose({ ticket, facts, file, busy }) {
    const [menuAt, setMenuAt] = useState(null);
    const off = busy ? 'One moment' : facts.off.useVersion;
    const pick = (side) => () => { setMenuAt(null); G.useVersion(ticket, file.path, side); };
    const line = (has, whose) => (has ? `${whose} file as it is` : `${whose} side deleted it, so the file goes`);
    return html`<button type="button" class=${`button${menuAt ? ' on' : ''}`} disabled=${Boolean(off)} title=${off} aria-haspopup="dialog" aria-expanded=${String(Boolean(menuAt))}
        onClick=${(event) => setMenuAt(menuAt ? null : event.currentTarget)}>Use one version <${Icon} name="chevron" /></button>
      ${menuAt ? html`<${G.Menu} at=${menuAt} label="Use one version" width=${300} close=${() => setMenuAt(null)}><div class="tg-items">
        <${G.Item} label="This branch's" line=${line(file.ours, "This branch's")} press=${pick('ours')} />
        <${G.Item} label=${`${facts.target}'s`} line=${line(file.theirs, `${facts.target}'s`)} press=${pick('theirs')} /></div>
        <p class="tg-small tg-menu-foot">What you changed in it by hand is kept in a copy.</p><//>` : null}`;
  }

  function ConflictView({ ticket, facts, file, busy }) {
    const off = busy ? 'One moment' : facts.off.useVersion;
    // Undo comes where Resolve in VS Code was: a press meant for that, just as the file turned resolved, does nothing.
    const settled = G.useSettled(`${file.path} ${file.resolved}`);
    const open = () => G.openIn(ticket, 'vscode', file.path);
    const acts = file.resolved
      ? html`<span class="tg-ok tg-row tg-resolved"><${Icon} name="check" /> Resolved</span><button type="button" class="button" onClick=${open}>Open in VS Code</button>
        ${file.undo ? html`<button type="button" class="button" disabled=${Boolean(off)} title=${off || 'Puts the conflict back. A copy of the file as it is now is kept.'}
          onClick=${settled(() => G.unresolve(ticket, file.path))}>Undo</button>` : null}`
      : html`<${Choose} ticket=${ticket} facts=${facts} file=${file} busy=${busy} />
        ${file.kind === 'text' ? html`<button type="button" class="button primary" onClick=${open} title="Saved without conflict markers, it shows as resolved here">Resolve in VS Code</button>` : null}`;
    return html`<header class="tg-file-head"><div class="tg-grow"><b title=${file.path}>${nameOf(file.path)}</b><small title=${file.path}><bdi>${folderOf(file.path)}</bdi></small></div>${acts}</header>
      <div class="tg-scroll" tabindex="-1"><${Body} key=${file.path} ticket=${ticket} facts=${facts} file=${file} /></div>`;
  }

  Object.assign(G, { ConflictView });
})();
