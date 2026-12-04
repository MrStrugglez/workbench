// Drawing the Changes tab's diff: the file tree, each file with its header, and its lines with syntax colours.
// Each added line carries a stripe saying where it is (committed but not pushed, or not committed; none when it's on
// GitLab). A file you reviewed that changed since shows the diff from the version you reviewed to now, with long
// unchanged stretches folded away, or its whole change. Threads sit on their lines (threads.js draws them).

(() => {
  const SIGN = { add: '+', del: '−', context: '' };
  const SPLIT_MIN_WIDTH = 760;
  const FOLD_CONTEXT = 3;
  const FOLD_AT_LEAST = 4;
  const view = () => WB.changes.view;
  const C = () => WB.changes;

  const lineNumber = (line, side) => (side === 'new' ? line.new : line.old);
  const sideOf = (line) => (line.type === 'del' ? 'old' : 'new');
  const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

  // Side by side only when there's room for two columns of code; narrower, it's drawn inline.
  const isSplit = () => view().layout === 'split' && (WB.$('changes-files')?.clientWidth ?? SPLIT_MIN_WIDTH) >= SPLIT_MIN_WIDTH;

  // The lines a file shows: since you reviewed it, or its whole change (the server sends every line of both).
  function linesOf(file) {
    const hunks = C().fileMode(file) === 'since' ? file.sinceReview.hunks : file.hunks;
    return hunks.flatMap((h) => h.lines);
  }

  // The file tree, like GitLab's: folders first, then files, each alphabetical; a folder holding only one folder
  // shows as one row (lib/src/features). The diff lists files in this same order.

  function fileTree() {
    const root = { folders: new Map(), files: [] };
    C().shownFiles().forEach(({ file, index }) => {
      const parts = file.path.split('/');
      const name = parts.pop();
      let node = root;
      for (const part of parts) {
        if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), files: [] });
        node = node.folders.get(part);
      }
      node.files.push({ file, index, name });
    });
    return root;
  }

  function subfolders(node, prefix) {
    return [...node.folders.keys()].sort(byName).map((name) => {
      let child = node.folders.get(name);
      let label = name;
      while (!child.files.length && child.folders.size === 1) {
        const [only] = child.folders.keys();
        label += `/${only}`;
        child = child.folders.get(only);
      }
      return { label, path: prefix + label, node: child };
    });
  }

  const sortedFiles = (node) => [...node.files].sort((a, b) => byName(a.name, b.name));

  function order(node = fileTree(), prefix = '') {
    return [...subfolders(node, prefix).flatMap((f) => order(f.node, `${f.path}/`)), ...sortedFiles(node).map((f) => f.index)];
  }

  function renderTree() {
    const tree = WB.$('changes-tree');
    if (tree) tree.innerHTML = treeLevel(fileTree(), '', 0) || '<p class="muted small tree-empty">No files</p>';
  }

  function treeLevel(node, prefix, depth) {
    const indent = `style="--depth: ${depth}"`;
    const folders = subfolders(node, prefix).map(({ label, path, node: child }) => {
      const closed = view().closedFolders.has(path);
      return `<button type="button" class="dir${closed ? ' closed' : ''}" data-folder="${WB.esc(path)}" ${indent} title="${WB.esc(path)}">
          ${WB.icon('chevron')}${WB.icon('folder')}<span class="name">${WB.esc(label)}</span>
        </button>
        ${closed ? '' : treeLevel(child, `${path}/`, depth + 1)}`;
    });
    const files = sortedFiles(node).map(({ file, index, name }) => {
      const open = openThreads(file).length;
      const reviewed = C().isReviewed(file);
      const changed = C().changedSinceReview(file);
      const layer = file.uncommitted ? 'unc' : file.unpushed ? 'local' : '';
      const notes = [reviewed ? 'reviewed' : changed ? 'changed since you reviewed it' : '', layer === 'unc' ? 'has uncommitted lines' : layer === 'local' ? 'not all pushed' : ''].filter(Boolean);
      return `<a href="#" data-goto="${index}" ${indent} class="${reviewed ? 'reviewed' : ''}" title="${WB.esc(file.path)}${notes.length ? ` · ${notes.join(' · ')}` : ''}">
          <span class="tick${changed ? ' changed' : ''}">${reviewed ? '✓' : changed ? '!' : ''}</span>
          <span class="name">${WB.esc(name)}</span>
          ${open ? `<span class="count">${open}</span>` : ''}
          ${layer ? `<span class="dot ly-${layer}"></span>` : ''}
          <span class="status s-${file.status}">${file.status}</span>
        </a>`;
    });
    return folders.join('') + files.join('');
  }

  // Files

  const threadsOn = (file) => WB.threads.all().filter((t) => t.path === file.path || (file.status === 'R' && t.path === file.oldPath));
  const openThreads = (file) => threadsOn(file).filter((t) => !t.resolved);

  function renderFiles() {
    const files = WB.$('changes-files');
    if (!files) return;
    const shown = C().shownFiles();
    const away = C().threadsAway();
    const notice = away.length ? `<div class="changes-notice">${WB.icon('chat')}<span>${away.length} open comment${away.length === 1 ? ' isn\'t' : 's aren\'t'} on a line in this view
        (on the MR as a whole, or on other files).</span><button type="button" class="link-button" data-goto-review>See them in Review</button></div>` : '';
    if (view().data.failed) {
      files.innerHTML = `<p class="empty"><span class="error-text">${WB.esc(view().data.note)}</span> <button type="button" class="button small" data-refresh>Try again</button></p>`;
      return;
    }
    if (view().data.note) {
      files.innerHTML = `<p class="empty">${WB.esc(view().data.note)}</p>`;
      return;
    }
    if (!shown.length) {
      const todo = WB.compare.state.view === 'todo' && view().data.files.length;
      files.innerHTML = `<p class="empty">${todo ? `${WB.icon('check')} You've reviewed every file as it is now.` : `No changes from ${WB.esc(view().data.baseLabel)} to ${WB.esc(view().data.endLabel)}.`}</p>`;
      return;
    }
    files.innerHTML = notice + order().map((index) => `<section class="file" id="file-${index}" data-file="${index}">${renderFile(view().data.files[index], index)}</section>`).join('');
  }

  function rerenderFile(index) {
    const section = document.getElementById(`file-${index}`);
    if (section) section.innerHTML = renderFile(view().data.files[index], index);
    renderTree();
    C().renderBars();
  }

  function renderFile(file, index) {
    const collapsed = view().collapsed.has(file.path);
    const path = file.status === 'R' ? `<span class="muted">${WB.esc(file.oldPath)} →</span> ${WB.esc(file.newPath)}` : WB.esc(file.path);
    const mode = C().fileMode(file);
    const { anchored, outdated } = anchor(file, mode);
    const comments = openThreads(file).length;
    const reviewed = C().isReviewed(file);
    const changed = C().changedSinceReview(file);
    const layer = file.uncommitted ? '<span class="pill ly-unc" title="Some of its lines aren\'t committed">Uncommitted</span>'
      : file.unpushed ? '<span class="pill ly-local" title="Some of it is committed but not on GitLab yet">Not pushed</span>' : '';

    return `<div class="file-head">
        <div class="file-name">
          <button class="chev${collapsed ? ' collapsed' : ''}" data-toggle title="${collapsed ? 'Expand' : 'Collapse'}">${WB.icon('chevron')}</button>
          <span class="status s-${file.status}">${file.status}</span>
          <span class="path">${path}</span>
        </div>
        <div class="file-info">
          ${layer}
          ${comments ? `<span class="chip small">${comments} comment${comments === 1 ? '' : 's'}</span>` : ''}
          <span class="counts"><span class="add-text">+${file.additions}</span> <span class="del-text">−${file.deletions}</span></span>
          ${changed && collapsed ? '<span class="chip small warn">Changed since you reviewed it</span>' : ''}
          <label class="approved-box${reviewed ? ' on' : ''}" title="${reviewed ? 'You\'ve reviewed this version. Claude is told to keep it as it is.' : changed ? 'Mark this version reviewed' : 'Mark the file reviewed: it folds away, and Claude is told to keep it as it is'}">
            <input type="checkbox" data-approved${reviewed ? ' checked' : ''}> Reviewed</label>
        </div>
      </div>
      ${collapsed ? '' : `<div class="file-body">
        ${changed ? sinceBar(file, mode) : ''}
        ${outdated.length ? `<div class="outdated"><div class="muted small">Outdated: the code these were on has changed.</div>${outdated.map((t) => WB.threads.render(t, { where: true })).join('')}</div>` : ''}
        ${renderBody(file, index, anchored, mode)}
      </div>`}`;
  }

  // On a file that changed since you reviewed it: how much, and a switch between that and its whole change.
  function sinceBar(file, mode) {
    const review = C().reviewOf(file);
    const since = file.sinceReview;
    const usable = C().sinceAvailable(file);
    return `<div class="since-bar">
        <span class="since-text">${WB.icon('refresh')}You reviewed this${review?.at ? ` <span title="${WB.esc(new Date(review.at).toLocaleString())}">${WB.esc(WB.timeAgo(review.at))}</span>` : ''}<span class="muted">· it changed since</span>
          ${usable ? `<span class="counts"><span class="add-text">+${since.additions}</span> <span class="del-text">−${since.deletions}</span></span>` : ''}</span>
        ${usable && since.target ? targetNote(since.target) : ''}
        ${usable ? `<div class="seg small-seg" role="group">
          <button type="button" data-file-mode="since" class="${mode === 'since' ? 'on' : ''}" title="Only what changed after you reviewed it">Since I reviewed</button>
          <button type="button" data-file-mode="whole" class="${mode === 'whole' ? 'on' : ''}" title="Everything the branch changes in this file">Whole change</button>
        </div>` : `<span class="muted small">${whyNoSince(file)}</span>`}
        <div class="spacer"></div>
        <button type="button" class="button small" data-reapprove title="Mark this version reviewed">${WB.icon('check')} Reviewed again</button>
      </div>`;
  }

  function whyNoSince(file) {
    if (view().data.to !== 'now') return 'What changed since you reviewed it shows in views that end now; this is the whole change.';
    if (file.status === 'D' || !file.nowVersion) return 'The file has been deleted since you reviewed it.';
    return 'The version you reviewed is gone from git, so this is the whole change.';
  }

  // When the target branch (develop) was merged or rebased in after your review, its changes to the file are left out.
  function targetNote(carried) {
    const target = WB.esc(view().data.targetLabel || 'the target branch');
    return carried === 'applied'
      ? `<span class="muted small" title="Changes that came in from ${target} after you reviewed are left out">Leaving out ${target}'s changes</span>`
      : `<span class="muted small warn-text" title="${target} and this branch changed the same lines since you reviewed, so its changes can't be left out">Includes ${target}'s changes</span>`;
  }

  function renderBody(file, index, anchored, mode) {
    if (file.binary) return '<p class="note">Binary file.</p>';
    const lines = linesOf(file);
    if (!lines.length) {
      if (mode === 'since') return '<p class="note">The file\'s text is back as it was when you reviewed it.</p>';
      return `<p class="note">${file.status === 'R' ? 'Renamed without changes.' : 'Only the mode changed, or the file is empty.'}</p>`;
    }
    const split = isSplit();
    const highlighters = [WB.highlighter(file.path), WB.highlighter(file.path)];
    const items = foldItems(lines, file, anchored, mode === 'since');
    const rows = (split ? pairUp(items) : items).map((item) => (item.gap
      ? gapRow(item.gap, split ? 4 : 3)
      : renderRow(split ? item : [item.line], file, index, anchored, highlighters, mode))).join('');
    const columns = split ? '<col class="num-col"><col><col class="num-col"><col>' : '<col class="num-col"><col class="num-col"><col>';
    return `<table class="diff ${split ? 'split' : 'diff-inline'}${mode === 'since' ? ' since' : ''}"><colgroup>${columns}</colgroup>${rows}</table>`;
  }

  // Long unchanged stretches fold into one row you can open, keeping a few lines around each change and every line a
  // thread is on.
  function foldItems(lines, file, anchored, fold) {
    if (!fold) return lines.map((line) => ({ line }));
    const near = new Array(lines.length).fill(false);
    lines.forEach((line, i) => {
      const hasThread = anchored.has(`new:${line.new}`) || anchored.has(`old:${line.old}`);
      if (line.type === 'context' && !hasThread) return;
      for (let j = Math.max(0, i - FOLD_CONTEXT); j <= Math.min(lines.length - 1, i + FOLD_CONTEXT); j += 1) near[j] = true;
    });
    const items = [];
    for (let i = 0; i < lines.length;) {
      if (near[i]) {
        items.push({ line: lines[i] });
        i += 1;
        continue;
      }
      let j = i;
      while (j < lines.length && !near[j]) j += 1;
      const key = `${file.path}:${lines[i].new ?? lines[i].old}`;
      if (j - i < FOLD_AT_LEAST || view().unfolded.has(key)) lines.slice(i, j).forEach((line) => items.push({ line }));
      else items.push({ gap: { key, count: j - i, from: lines[i].new, to: lines[j - 1].new } });
      i = j;
    }
    return items;
  }

  // One cell per column, not one spanning them: a fixed-layout table takes its column widths from its first row.
  const gapRow = (gap, columns) => `<tr class="gap">${'<td class="num"></td>'.repeat(columns === 4 ? 1 : 2)}<td class="code"${columns === 4 ? ' colspan="3"' : ''}><button type="button" class="gap-button" data-unfold="${WB.esc(gap.key)}">${WB.icon('chevron')} ${gap.count} unchanged lines${gap.from != null ? ` <span class="muted">(${gap.from}–${gap.to})</span>` : ''}</button></td></tr>`;

  // Side by side: removed lines beside the added lines that replaced them; folded stretches stay one row.
  function pairUp(items) {
    const rows = [];
    let i = 0;
    while (i < items.length) {
      const item = items[i];
      if (item.gap || item.line.type === 'context') {
        rows.push(item.gap ? item : [item.line, item.line]);
        i += 1;
        continue;
      }
      const removed = [];
      const added = [];
      while (i < items.length && !items[i].gap && items[i].line.type === 'del') removed.push(items[i++].line);
      while (i < items.length && !items[i].gap && items[i].line.type === 'add') added.push(items[i++].line);
      for (let j = 0; j < Math.max(removed.length, added.length); j += 1) rows.push([removed[j], added[j]]);
    }
    return rows;
  }

  function renderRow(pair, file, index, anchored, highlighters, mode) {
    const split = isSplit();
    let html;
    let keys;
    if (split) {
      const [left, right] = pair;
      const layer = right?.type === 'add' ? WB.compare.layerOf(file, right.new) : null;
      html = `<tr data-old="${left?.old ?? ''}" data-new="${right?.new ?? ''}">${splitCell(left, 'old', index, highlighters[0], null, mode)}${splitCell(right, 'new', index, highlighters[1], layer, mode)}</tr>`;
      keys = [left && left.old != null ? `old:${left.old}` : null, right && right.new != null ? `new:${right.new}` : null];
    } else {
      const [line] = pair;
      const side = sideOf(line);
      const layer = line.type === 'add' ? WB.compare.layerOf(file, line.new) : null;
      const selected = C().isSelected(index, side, lineNumber(line, side));
      html = `<tr class="${line.type}${layer && layer !== 'pushed' ? ` ly-${layer}` : ''}${selected ? ' selected' : ''}" data-old="${line.old ?? ''}" data-new="${line.new ?? ''}">
        <td class="num"${layerTitle(layer)}>${line.old ?? ''}</td>
        <td class="num">${commentButton(index, side, lineNumber(line, side), mode)}${line.new ?? ''}</td>
        <td class="code"><span class="sign">${SIGN[line.type]}</span>${lineText(line, highlighters[0])}</td>
      </tr>`;
      keys = [line.old != null ? `old:${line.old}` : null, line.new != null ? `new:${line.new}` : null];
    }

    const threads = [];
    for (const key of keys.filter(Boolean)) {
      for (const thread of anchored.get(key) || []) {
        if (!threads.includes(thread)) threads.push(thread);
      }
    }
    const s = view().selection;
    const form = s && s.file === index && keys.includes(`${s.side}:${s.end}`);
    const extra = threads.map((t) => WB.threads.render(t)).join('') + (form ? commentForm() : '');
    return html + (extra ? `<tr class="thread-row"><td colspan="${split ? 4 : 3}">${extra}</td></tr>` : '');
  }

  const LAYER_TITLES = { local: 'Committed, not pushed', unc: 'Not committed' };
  const layerTitle = (layer) => (LAYER_TITLES[layer] ? ` title="${LAYER_TITLES[layer]}"` : '');

  function splitCell(line, side, index, highlighter, layer, mode) {
    if (!line) return '<td class="num blank"></td><td class="code blank"></td>';
    const kind = line.type === 'context' ? '' : line.type;
    const number = lineNumber(line, side);
    const selected = C().isSelected(index, side, number);
    const stripe = layer && layer !== 'pushed' ? ` ly-${layer}` : '';
    return `<td class="num ${kind}${stripe}${selected ? ' selected' : ''}"${layerTitle(layer)}>${commentButton(index, side, number, mode)}${number ?? ''}</td>
      <td class="code ${kind}${selected ? ' selected' : ''}">${lineText(line, highlighter)}</td>`;
  }

  // On the since-review diff, removed lines belong to the version you reviewed, so only new-side lines take comments.
  const commentButton = (index, side, line, mode) => (line == null || (mode === 'since' && side === 'old') ? ''
    : `<button class="add-comment" data-comment="${index}:${side}:${line}" title="Comment (Shift-click another line for a range)">+</button>`);

  const lineText = (line, highlighter) => `${highlighter.line(line.text)}${line.noNewline ? ' <span class="eol" title="No newline at end of file">⊘</span>' : ''}`;

  // Threads stay on their code as it changes: on the same line when its text still matches, on the nearest line with
  // the same text when it moved, and under "Outdated" when the code is gone. On the since-review diff only new-side
  // threads can sit on a line; the rest are on lines it doesn't show, not outdated.
  function anchor(file, mode) {
    const anchored = new Map();
    const outdated = [];
    const lines = linesOf(file);
    for (const thread of threadsOn(file)) {
      if (mode === 'since' && thread.side === 'old') continue;
      const found = anchorLine(lines, thread);
      if (found) {
        const key = `${thread.side}:${lineNumber(found, thread.side)}`;
        if (!anchored.has(key)) anchored.set(key, []);
        anchored.get(key).push(thread);
      } else if (!thread.resolved && mode !== 'since') {
        outdated.push(thread);
      }
    }
    return { anchored, outdated };
  }

  function anchorLine(lines, thread) {
    const side = thread.side;
    const lineNo = thread.endLine || thread.line;
    const text = thread.anchorText;
    const candidates = lines.filter((l) => lineNumber(l, side) != null);
    let found = candidates.find((l) => lineNumber(l, side) === lineNo && (text == null || l.text === text));
    if (!found && text != null) {
      const sameText = candidates.filter((l) => l.text === text);
      sameText.sort((a, b) => Math.abs(lineNumber(a, side) - lineNo) - Math.abs(lineNumber(b, side) - lineNo));
      found = sameText[0];
    }
    return found || null;
  }

  // The form for a new comment. On the On GitLab view of a ticket with an MR it can go to GitLab instead, as you.
  function commentForm() {
    const s = view().selection;
    const lines = s.start === s.end ? `line ${s.start}` : `lines ${s.start}–${s.end}`;
    const canPublic = C().canCommentOnGitlab();
    const isPublic = canPublic && s.channel === 'gitlab';
    const mr = WB.state.workspace?.mr;
    return `<div class="comment-form ch-${isPublic ? 'gitlab' : 'local'}">
      <div class="comment-form-head">
        ${canPublic ? `<div class="seg small-seg channel-seg" role="group" aria-label="Where the comment goes">
            <button type="button" data-channel="local" class="${isPublic ? '' : 'on'}">${WB.icon('lock')} Private, for Claude</button>
            <button type="button" data-channel="gitlab" class="${isPublic ? 'on' : ''}">${WB.icon('globe')} On GitLab</button>
          </div>` : WB.threads.channelTag('local')}
        <span class="muted small">on ${lines}${s.side === 'old' ? ' (removed)' : ''}</span>
      </div>
      <textarea class="comment-input" data-new-comment ${isPublic ? '' : 'data-images'} rows="4" placeholder="${isPublic ? `Comment on !${mr?.iid} as you: your colleagues will see it` : 'What should Claude change? Paste or drop screenshots.'} (⌘Enter)"></textarea>
      <div class="form-actions">
        ${s.side === 'new' ? '<button class="button small" data-suggest title="Start from the current code">Suggest change</button>' : ''}
        ${isPublic ? '' : `<button class="button small" data-images-pick title="Add a screenshot (or paste or drop one in)">${WB.icon('image')} Image</button>`}
        ${!canPublic && mr ? '<span class="muted small form-hint">To comment on GitLab, compare On GitLab</span>' : ''}
        <div class="spacer"></div>
        <button class="button small" data-cancel>Cancel</button>
        <button class="button small primary${isPublic ? ' post-gitlab' : ''}" data-add>${isPublic ? 'Post to GitLab' : 'Add to my review'}</button>
      </div>
    </div>`;
  }

  // The few lines around a thread's code, for its card on the Review tab; null when the diff doesn't have them.
  function contextRows(thread, before = 2, after = 1) {
    const file = C().everythingFiles()?.find((f) => f.path === thread.path || (f.status === 'R' && f.oldPath === thread.path));
    if (!file || file.binary) return null;
    const lines = file.hunks.flatMap((h) => h.lines);
    const found = anchorLine(lines, thread);
    if (!found) return null;
    const at = lines.indexOf(found);
    const span = thread.endLine && thread.endLine > thread.line ? thread.endLine - thread.line : 0;
    const first = Math.max(0, at - span - before);
    const last = Math.min(lines.length - 1, at + after);
    const highlighter = WB.highlighter(file.path);
    const rows = lines.slice(first, last + 1).map((line, i) => {
      const on = first + i === at || (first + i >= at - span && first + i <= at && sideOf(line) === thread.side);
      return `<tr class="${line.type}${on ? ' on' : ''}"><td class="num">${line.old ?? ''}</td><td class="num">${line.new ?? ''}</td>
        <td class="code"><span class="sign">${SIGN[line.type]}</span>${lineText(line, highlighter)}</td></tr>`;
    }).join('');
    return `<table class="diff diff-inline mini"><colgroup><col class="num-col"><col class="num-col"><col></colgroup>${rows}</table>`;
  }

  WB.diffView = { isSplit, renderTree, renderFiles, rerenderFile, contextRows, lineNumber, linesOf };
})();
