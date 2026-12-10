// The Changes tab's file tree, beside the diff: folders (folding with their chevron) and files, each file with its
// state (reviewed, changed since, uncommitted or unpushed lines, open comments); clicking one opens it in the diff.
// The file at the top of the diff is marked, and kept in sight as you scroll (changes-scroll.js); a folded folder
// holding it is marked instead.
// A folder's ✓ marks every file in it reviewed (or unmarks them all): at once on the page, then file by file to the
// server, its count showing how far it got and the folder locked until it's done.

(() => {
  const { html, signal, useRef, useLayoutEffect, Icon } = WB.ui;
  const work = signal(null);
  const C = () => WB.changes;

  // A folder's files in the whole branch, not just the ones this level shows (Since I reviewed hides the reviewed ones).
  const filesIn = (folder) => (C().shown.value?.files || []).filter((file) => file.path.startsWith(`${folder}/`) && (!file.undone || WB.compare.level.value === 'since'));
  // Not where you may be seeing only part of a file's change, nor once it's merged.
  const canMarkFolders = () => !C().isNarrow() && !C().isMerged();
  const folderReviewed = (folder) => filesIn(folder).every(C().isReviewed);
  const isLocked = (path) => !!work.value && path.startsWith(`${work.value.folder}/`);

  async function setFolderReviewed(folder) {
    if (work.value) return;
    const key = C().ticket.value.key;
    const on = !folderReviewed(folder);
    const files = filesIn(folder).filter((file) => C().isReviewed(file) !== on);
    if (!files.length) return;
    C().markLocally(files, on, key);
    if (on) C().foldReviewed(files, true);
    work.value = { folder, done: 0, total: files.length };
    try {
      for (const [index, file] of files.entries()) {
        await C().change(on ? 'approve' : 'unapprove', { path: file.path, oldPath: file.oldPath, version: file.nowVersion }, key);
        // The server's answer has only the files done so far: the rest stay marked on the page while they go.
        C().markLocally(files.slice(index + 1), on, key);
        work.value = { ...work.value, done: index + 1 };
      }
    } catch (error) {
      WB.toast(WB.esc(`${on ? 'Marking' : 'Unmarking'} ${folder} stopped: ${error.message}`), 'error');
      C().reviewResource(key).reload().catch((failed) => WB.quiet(failed, 'reading the review again'));
    } finally {
      work.value = null;
    }
  }

  function goTo(event, file) {
    event.preventDefault();
    WB.diffView.goTo(file.path);
  }

  function FolderRow({ label, path, depth, here }) {
    const closed = C().ui.value.closedFolders.has(path);
    const done = folderReviewed(path);
    const busy = work.value?.folder === path ? work.value : null;
    return html`<div class="dir-row">
      <button type="button" class=${`dir${closed ? ' closed' : ''}${closed && here?.startsWith(`${path}/`) ? ' has-current' : ''}`} data-folder=${path}
        aria-expanded=${closed ? 'false' : 'true'} style=${`--depth: ${depth}`} title=${path}
        onClick=${() => C().flip('closedFolders', path)}><${Icon} name="chevron" /><${Icon} name="folder" /><span class="name">${label}</span>
        ${busy ? html`<span class="count" title=${`Marked ${busy.done} of ${busy.total}`}>${busy.done}/${busy.total}</span>` : null}</button>
      ${canMarkFolders() ? html`<button type="button" class=${`dir-review${done ? ' on' : ''}`} data-review-folder=${path} disabled=${!!work.value} aria-busy=${busy ? 'true' : null}
        title=${busy ? `Marking ${busy.done} of ${busy.total}…` : done ? `Unmark every file in ${path}` : `Mark every file in ${path} reviewed`}
        onClick=${() => setFolderReviewed(path)}>${busy ? html`<span class="spinner"></span>` : html`<${Icon} name="check" />`}</button>` : null}
    </div>`;
  }

  function FileRow({ file, index, name, depth, here }) {
    const open = WB.diffView.openThreads(file).length;
    const reviewed = C().isReviewed(file);
    const changed = C().changedSinceReview(file);
    const layer = file.uncommitted ? 'unc' : file.unpushed ? 'local' : '';
    const notes = [reviewed ? 'reviewed' : changed ? 'changed since you reviewed it' : '', layer === 'unc' ? 'has uncommitted lines' : layer === 'local' ? 'not all pushed' : ''].filter(Boolean);
    const classes = [reviewed ? 'reviewed' : '', here === file.path ? 'tree-here' : ''].filter(Boolean).join(' ');
    return html`<a href="#" data-goto=${index} data-path=${file.path} style=${`--depth: ${depth}`} class=${classes} aria-current=${here === file.path ? 'location' : null} title=${`${file.path}${notes.length ? ` · ${notes.join(' · ')}` : ''}`}
        onClick=${(event) => goTo(event, file)}>
      <span class=${`tick${changed ? ' changed' : ''}`}>${reviewed ? '✓' : changed ? '!' : ''}</span>
      <span class="name">${name}</span>
      ${open ? html`<span class="count">${open}</span>` : null}
      ${layer ? html`<span class=${`dot ly-${layer}`}></span>` : null}
      <span class=${`status s-${file.status}`}>${file.status}</span>
    </a>`;
  }

  // One level of the tree, flat as the CSS wants it: each folder's row, then (when open) what's in it, then the files.
  function level(node, prefix, depth, here) {
    const D = WB.diffView;
    const rows = [];
    for (const { label, path, node: child } of D.subfolders(node, prefix)) {
      rows.push(html`<${FolderRow} key=${`folder ${path}`} label=${label} path=${path} depth=${depth} here=${here} />`);
      if (!C().ui.value.closedFolders.has(path)) rows.push(...level(child, `${path}/`, depth + 1, here));
    }
    for (const { file, index, name } of D.sortedFiles(node)) rows.push(html`<${FileRow} key=${`file ${file.path}`} file=${file} index=${index} name=${name} depth=${depth} here=${here} />`);
    return rows;
  }

  function FileTree() {
    const D = WB.diffView;
    const tree = useRef(null);
    const here = D.currentFile.value;
    const rows = level(D.fileTree(), '', 0, here);
    useLayoutEffect(() => D.fitTree());
    useLayoutEffect(() => {
      const row = tree.current.querySelector('a.tree-here, .dir.has-current');
      D.showInTree(tree.current, row?.closest('.dir-row') || row);
    }, [here]);
    return html`<nav class="tree" id="changes-tree" ref=${tree}>${rows.length ? rows : html`<p class="muted small tree-empty">No files</p>`}</nav>`;
  }

  WB.changes.folderReviewed = folderReviewed;
  Object.assign(WB.diffView, { FileTree, isLocked, folderWork: work });
})();
