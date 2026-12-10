// One file in the Changes tab's diff: its header (fold it, its state, Diff | File, its Reviewed box) and its body. A
// file you reviewed that changed since shows the diff from the version you reviewed to now, with long unchanged
// stretches folded away, at Since I reviewed, and its whole change at All changes. Uncommitted may show only part of a file's
// change: then it can't be marked there, and its button goes to the rest. Reviewed marks show at once and go back if the server says no.

(() => {
  const { html, useRef, useEffect, useLayoutEffect, useAction, Icon, Ago } = WB.ui;
  const C = () => WB.changes;
  const D = () => WB.diffView;

  // A file can show as it is at the end of the change, without the diff.
  const canShowAsFile = (file) => !file.binary && file.status !== 'D' && file.hunks.length > 0;
  const showsAsFile = (file) => canShowAsFile(file) && C().ui.value.asFile.has(file.path);

  function DiffFile({ file, index }) {
    const c = C();
    const key = c.ticket.value.key;
    const collapsed = c.ui.value.collapsed.has(file.path);
    const mode = c.fileMode(file);
    const asFile = showsAsFile(file);
    const { anchored, outdated } = D().anchor(file, mode);
    const comments = D().openThreads(file).length;
    const reviewed = c.isReviewed(file);
    const changed = c.changedSinceReview(file);
    const section = useRef(null);
    const wasCollapsed = useRef(collapsed);
    const want = useRef(false);

    const mark = useAction(async () => {
      await c.change(want.current ? 'approve' : 'unapprove', { path: file.path, oldPath: file.oldPath, version: file.nowVersion }, key);
      if (c.isNarrow()) c.readAgain(); // The counts of the whole branch come from the server there.
    }, {
      optimistic: () => {
        c.foldReviewed([file], want.current);
        return c.markLocally([file], want.current, key);
      },
    });
    const setReviewed = (on) => {
      want.current = on;
      mark.run();
    };
    useEffect(() => {
      if (mark.error) WB.toast(WB.esc(mark.error.message), 'error');
    }, [mark.error]);
    useLayoutEffect(() => {
      // Folding a file you're reading inside would leave you further down the list: this takes you to its header.
      if (collapsed && !wasCollapsed.current) D().align(section.current, { onlyIfAbove: true });
      wasCollapsed.current = collapsed;
    }, [collapsed]);

    const toggle = () => c.flip('collapsed', file.path);
    // Clicking anywhere on the header folds it, except on its buttons and box, or when you were selecting the path.
    const onHead = (event) => {
      if (!event.target.closest('button, a, input, label') && !String(window.getSelection())) toggle();
    };
    const layer = file.uncommitted ? html`<span class="pill ly-unc" title="Some of its lines aren't committed">Uncommitted</span>`
      : file.unpushed ? html`<span class="pill ly-local" title="Some of it is committed but not on GitLab yet">Not pushed</span>` : null;

    return html`<section class="file" id=${`file-${index}`} data-file=${index} data-path=${file.path} ref=${section}>
      <div class="file-head" onClick=${onHead}>
        <div class="file-name">
          <button type="button" class=${`chev${collapsed ? ' collapsed' : ''}`} data-toggle title=${collapsed ? 'Expand' : 'Collapse'} onClick=${toggle}><${Icon} name="chevron" /></button>
          <span class=${`status s-${file.status}`}>${file.status}</span>
          <span class="path">${file.status === 'R' ? html`<span class="muted">${file.oldPath} →</span> ${file.newPath}` : file.path}</span>
        </div>
        <div class="file-info">
          ${layer}
          ${canShowAsFile(file) && !collapsed ? html`<${ShapeSwitch} file=${file} asFile=${asFile} />` : null}
          ${comments ? html`<span class="chip small">${comments} comment${comments === 1 ? '' : 's'}</span>` : null}
          <span class="counts"><span class="add-text">+${file.additions}</span> <span class="del-text">−${file.deletions}</span></span>
          ${changed && collapsed ? html`<span class="chip small warn">Changed since you reviewed it</span>` : null}
          ${c.isMerged() ? null : file.unseen && !reviewed ? html`<button type="button" class="button small see-rest" data-see-rest title="This file has more changes you haven't reviewed than the uncommitted ones"
            onClick=${() => D().showLevel('all', file.path)}>See the rest (${file.unseen} line${file.unseen === 1 ? '' : 's'})</button>` : html`<label class=${`approved-box${reviewed ? ' on' : ''}`} title=${reviewed ? 'You\'ve reviewed this version. Claude is told to keep it as it is.' : changed ? 'Mark this version reviewed' : 'Mark the file reviewed: it folds away, and Claude is told to keep it as it is'}>
            <input type="checkbox" data-approved checked=${reviewed} disabled=${mark.busy || D().isLocked(file.path)}
              onChange=${(event) => setReviewed(event.currentTarget.checked)} /> Reviewed</label>`}
        </div>
      </div>
      ${collapsed ? null : html`<div class="file-body">
        ${changed && !asFile && !c.isNarrow() ? html`<${SinceBar} file=${file} mode=${mode} reapprove=${() => setReviewed(true)} busy=${mark.busy} />` : null}
        ${outdated.length ? html`<div class="outdated"><div class="muted small">Outdated: the code these were on has changed.</div>
          ${outdated.map((thread) => html`<${WB.threads.Thread} key=${thread.key} thread=${thread} where=${true} />`)}</div>` : null}
        ${asFile ? html`<${D().AsFile} file=${file} index=${index} anchored=${anchored} />` : html`<${D().DiffBody} file=${file} index=${index} anchored=${anchored} mode=${mode} />`}
      </div>`}
    </section>`;
  }

  const ShapeSwitch = ({ file, asFile }) => html`<div class="seg small-seg" role="group">
    <button type="button" data-file-shape="diff" class=${asFile ? '' : 'on'} title="The changes" onClick=${() => C().flip('asFile', file.path, false)}>Diff</button>
    <button type="button" data-file-shape="file" class=${asFile ? 'on' : ''} title="The file as it is after the change, without the diff" onClick=${() => C().flip('asFile', file.path, true)}>File</button>
  </div>`;

  // On a file that changed since you reviewed it: how much, and a switch between that and its whole change.
  function SinceBar({ file, mode, reapprove, busy }) {
    const review = C().reviewOf(file);
    const since = file.sinceReview;
    const usable = C().sinceAvailable(file);
    return html`<div class="since-bar">
      <span class="since-text"><${Icon} name="refresh" />You reviewed this${review?.at ? html` <${Ago} at=${review.at} />` : null}<span class="muted">· ${file.undone ? 'the change was taken back since' : 'it changed since'}</span>
        ${usable ? html`<span class="counts"><span class="add-text">+${since.additions}</span> <span class="del-text">−${since.deletions}</span></span>` : null}</span>
      ${usable && since.target ? html`<${TargetNote} carried=${since.target} />` : null}
      ${usable ? html`<div class="seg small-seg" role="group">
        <button type="button" data-file-mode="since" class=${mode === 'since' ? 'on' : ''} title="Only what changed after you reviewed it" onClick=${() => D().showLevel('since', file.path)}>Only what changed since</button>
        <button type="button" data-file-mode="whole" class=${mode === 'whole' ? 'on' : ''} title="Everything the branch changes in this file" disabled=${!!file.undone} onClick=${() => D().showLevel('all', file.path)}>The whole change</button>
      </div>` : html`<span class="muted small">The version you reviewed is gone from git, so this is the whole change.</span>`}
      <div class="spacer"></div>
      <button type="button" class="button small" data-reapprove title="Mark this version reviewed" disabled=${busy} aria-busy=${busy ? 'true' : null}
        onClick=${reapprove}>${busy ? html`<span class="spinner"></span>` : html`<${Icon} name="check" />`} Reviewed again</button>
    </div>`;
  }

  // When the target branch (develop) was merged or rebased in after your review, its changes to the file are left out.
  function TargetNote({ carried }) {
    const target = C().shown.value.target || 'the target branch';
    return carried === 'applied'
      ? html`<span class="muted small" title=${`Changes that came in from ${target} after you reviewed are left out`}>Leaving out ${target}'s changes</span>`
      : html`<span class="muted small warn-text" title=${`${target} and this branch changed the same lines since you reviewed, so its changes can't be left out`}>Includes ${target}'s changes</span>`;
  }

  WB.diffView.DiffFile = DiffFile;
})();
