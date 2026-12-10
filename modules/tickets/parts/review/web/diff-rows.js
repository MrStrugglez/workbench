// Drawing a file's lines on the Changes tab: inline or side by side, folded stretches you can open, the + on each line
// to comment on it (Shift-click another for a range), and under a line its threads and the new-comment form. Each
// added line carries a stripe saying where it is (committed but not pushed, or not committed; none on GitLab). The
// code's HTML is worked out once per file and view (diff-model.js), so redrawing never touches lines that didn't change
// and a selection in them (and diff-matches.js's highlights) stays.

(() => {
  const { html, Fragment, useMemo, Html, Icon } = WB.ui;
  const C = () => WB.changes;
  const D = () => WB.diffView;
  const LAYER_TITLES = { local: 'Committed, not pushed', unc: 'Not committed' };
  const stripeOf = (layer) => (layer && layer !== 'pushed' ? ` ly-${layer}` : '');

  // Picks a line for a new comment; Shift extends the pick on the same side of the same file.
  function select(index, side, line, extend) {
    C().edit((s) => {
      const was = s.selection;
      s.selection = extend && was && was.file === index && was.side === side
        ? { ...was, start: Math.min(was.anchor, line), end: Math.max(was.anchor, line) }
        : { file: index, side, start: line, end: line, anchor: line, channel: was?.channel || 'local' };
    });
  }

  // On the since-review diff, removed lines belong to the version you reviewed, so only new-side lines take comments.
  function CommentButton({ index, side, line, mode }) {
    if (line == null || C().isMerged() || (mode === 'since' && side === 'old')) return null;
    return html`<button type="button" class="add-comment" data-comment=${`${index}:${side}:${line}`} title="Comment (Shift-click another line for a range)"
      onClick=${(event) => select(index, side, line, event.shiftKey)}>+</button>`;
  }

  // The threads on a row's lines, and the comment form when the selection ends there.
  function ThreadRow({ file, index, anchored, keys, columns }) {
    const threads = [];
    for (const key of keys) {
      for (const thread of anchored.get(key) || []) {
        if (!threads.includes(thread)) threads.push(thread);
      }
    }
    const s = C().ui.value.selection;
    const form = s && s.file === index && keys.includes(`${s.side}:${s.end}`);
    if (!threads.length && !form) return null;
    return html`<tr class="thread-row"><td colspan=${columns}>
      ${threads.map((thread) => html`<${WB.threads.Thread} key=${thread.key} thread=${thread} />`)}
      ${form ? html`<${D().CommentForm} file=${file} />` : null}
    </td></tr>`;
  }

  const GapRow = ({ gap, columns }) => html`<tr class="gap">
    ${columns === 4 ? html`<td class="num"></td>` : html`<td class="num"></td><td class="num"></td>`}
    <td class="code" colspan=${columns === 4 ? 3 : null}><button type="button" class="gap-button" data-unfold=${gap.key}
      onClick=${() => C().flip('unfolded', gap.key, true)}><${Icon} name="chevron" /> ${gap.count} unchanged lines${gap.from != null ? html` <span class="muted">(${gap.from}–${gap.to})</span>` : null}</button></td>
  </tr>`;

  function InlineRow({ row, index, mode }) {
    const { line, layer } = row;
    const side = D().sideOf(line);
    const number = D().lineNumber(line, side);
    const selected = C().isSelected(index, side, number);
    return html`<tr class=${`${line.type}${stripeOf(layer)}${selected ? ' selected' : ''}`} data-old=${line.old ?? ''} data-new=${line.new ?? ''}>
      <td class="num" title=${LAYER_TITLES[layer]}>${line.old ?? ''}</td>
      <td class="num"><${CommentButton} index=${index} side=${side} line=${number} mode=${mode} />${line.new ?? ''}</td>
      <${Html} tag="td" class="code" html=${row.code} />
    </tr>`;
  }

  function SplitCell({ line, side, code, index, layer, mode }) {
    if (!line) return html`<td class="num blank"></td><td class="code blank"></td>`;
    const kind = line.type === 'context' ? '' : line.type;
    const number = D().lineNumber(line, side);
    const selected = C().isSelected(index, side, number) ? ' selected' : '';
    return html`<td class=${`num ${kind}${stripeOf(layer)}${selected}`} title=${LAYER_TITLES[layer]}><${CommentButton} index=${index} side=${side} line=${number} mode=${mode} />${number ?? ''}</td>
      <${Html} tag="td" class=${`code ${kind}${selected}`} html=${code} />`;
  }

  function SplitRow({ row, index, mode }) {
    const [left, right] = row.pair;
    return html`<tr data-old=${left?.old ?? ''} data-new=${right?.new ?? ''}>
      <${SplitCell} line=${left} side="old" code=${row.codes[0]} index=${index} layer=${null} mode=${mode} />
      <${SplitCell} line=${right} side="new" code=${row.codes[1]} index=${index} layer=${row.layer} mode=${mode} />
    </tr>`;
  }

  function DiffBody({ file, index, anchored, mode }) {
    const split = D().isSplit();
    const unfolded = C().ui.value.unfolded;
    const anchorKeys = [...anchored.keys()].join(' ');
    const unfoldedHere = [...unfolded].filter((key) => key.startsWith(`${file.path}:`)).join(' ');
    const rows = useMemo(() => (file.binary ? [] : D().rowsOf(file, mode, split, new Set(anchored.keys()), unfolded)), [file, mode, split, anchorKeys, unfoldedHere]);
    if (file.binary) return html`<p class="note">Binary file.</p>`;
    if (!rows.length) {
      if (mode === 'since') return html`<p class="note">The file's text is back as it was when you reviewed it.</p>`;
      return html`<p class="note">${file.status === 'R' ? 'Renamed without changes.' : 'Only the mode changed, or the file is empty.'}</p>`;
    }
    const columns = split ? 4 : 3;
    return html`<table class=${`diff ${split ? 'split' : 'diff-inline'}${mode === 'since' ? ' since' : ''}`}>
      <colgroup>${split ? html`<col class="num-col" /><col /><col class="num-col" /><col />` : html`<col class="num-col" /><col class="num-col" /><col />`}</colgroup>
      <tbody>${rows.map((row) => html`<${Fragment} key=${row.key}>
        ${row.gap ? html`<${GapRow} gap=${row.gap} columns=${columns} />`
          : split ? html`<${SplitRow} row=${row} index=${index} mode=${mode} />` : html`<${InlineRow} row=${row} index=${index} mode=${mode} />`}
        ${row.gap ? null : html`<${ThreadRow} file=${file} index=${index} anchored=${anchored} keys=${row.keys} columns=${columns} />`}
      <//>`)}</tbody>
    </table>`;
  }

  // A file as it is at the end of the change, without the diff: every line but the removed ones (the whole change
  // carries every line of the file).
  function AsFile({ file, index, anchored }) {
    const rows = useMemo(() => {
      const highlighter = WB.highlighter(file.path);
      return file.hunks.flatMap((h) => h.lines).filter((line) => line.type !== 'del').map((line) => ({ line, code: D().lineHtml(line, highlighter, null) }));
    }, [file]);
    return html`<table class="diff diff-file"><colgroup><col class="num-col" /><col /></colgroup>
      <tbody>${rows.map(({ line, code }) => html`<${Fragment} key=${line.new}>
        <tr class=${C().isSelected(index, 'new', line.new) ? 'selected' : ''} data-new=${line.new}>
          <td class="num"><${CommentButton} index=${index} side="new" line=${line.new} mode="whole" />${line.new}</td>
          <${Html} tag="td" class="code" html=${code} />
        </tr>
        <${ThreadRow} file=${file} index=${index} anchored=${anchored} keys=${[`new:${line.new}`]} columns=${2} />
      <//>`)}</tbody>
    </table>`;
  }

  // The few lines around a thread's code, for its card on the Review tab; null when the diff doesn't have them.
  function contextOf(thread, before = 2, after = 1) {
    const file = C().everythingFiles()?.find((f) => f.path === thread.path || (f.status === 'R' && f.oldPath === thread.path));
    if (!file || file.binary) return null;
    const lines = file.hunks.flatMap((h) => h.lines);
    const found = D().anchorLine(lines, thread);
    if (!found) return null;
    const at = lines.indexOf(found);
    const span = thread.endLine && thread.endLine > thread.line ? thread.endLine - thread.line : 0;
    const first = Math.max(0, at - span - before);
    return { file, at, span, first, lines: lines.slice(first, Math.min(lines.length - 1, at + after) + 1) };
  }

  function ContextRows({ context, thread }) {
    const { file, at, span, first, lines } = context;
    const highlighter = WB.highlighter(file.path);
    return html`<table class="diff diff-inline mini"><colgroup><col class="num-col" /><col class="num-col" /><col /></colgroup>
      <tbody>${lines.map((line, i) => {
        const on = first + i === at || (first + i >= at - span && first + i <= at && D().sideOf(line) === thread.side);
        return html`<tr key=${`${line.old}-${line.new}`} class=${`${line.type}${on ? ' on' : ''}`}><td class="num">${line.old ?? ''}</td><td class="num">${line.new ?? ''}</td>
          <${Html} tag="td" class="code" html=${D().signed(line, D().lineHtml(line, highlighter))} /></tr>`;
      })}</tbody></table>`;
  }

  Object.assign(WB.diffView, { select, DiffBody, AsFile, contextOf, ContextRows });
})();
