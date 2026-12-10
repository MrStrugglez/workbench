// The Changes tab's toolbar: the levels and what's compared, "Files changed: refresh" when the diff changed
// while you were writing, notes when something couldn't be read again, how much you've reviewed (a button to show
// only what's still to review), asking Claude to review, Collapse all (Expand all once they all are), and Inline | Side by side. A thin moving line
// along it while the diff is read again because you asked (↻ or refresh).

(() => {
  const { html, useRef, useEffect, ActButton, Ago } = WB.ui;

  // Claude looks over the changes at the level picked, without editing anything.
  async function askSelfReview() {
    const C = WB.changes;
    const { key } = C.ticket.value;
    const { chatId } = await WB.api('/api/review/self', C.bodyFor(key, { level: WB.compare.level.value, chatId: WB.activeChatId?.() }));
    WB.emit('chat-started', { id: chatId, key });
    WB.toast('Claude is reviewing the changes. Its suggestions arrive on the Review tab as Private comments.');
  }

  // What couldn't be read again (or at all, for GitLab's comments): the rest stays as it was, with this beside it.
  function Notes() {
    const C = WB.changes;
    const parts = [['the diff', C.changes.value], ['your review', C.review.value], ['GitLab\'s comments', C.threads.value]];
    return parts.map(([what, resource]) => {
      const state = resource?.state.value;
      const failed = state?.status === 'failed' && what === 'GitLab\'s comments';
      if (!state || !(state.stale || failed)) return null;
      return html`<div class="stale-note" key=${what} title=${state.error?.message}>
        Couldn't ${failed ? 'load' : 'refresh'} ${what}${state.stale && state.at ? html` · <${Ago} at=${state.at} />` : null}
        <${ActButton} task=${() => resource.reload({ show: true })} class="link-button small">Retry<//>
      </div>`;
    });
  }

  function Toolbar({ data }) {
    const C = WB.changes;
    const ref = useRef(null);
    const ui = C.ui.value;
    const ws = C.ticket.value.ws;
    const files = C.shownFiles().map(({ file }) => file);
    const additions = files.reduce((sum, f) => sum + f.additions, 0);
    const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
    const { all = 0, reviewed = 0 } = C.counts() || {};
    const changed = data.files.filter((file) => !file.undone && C.changedSinceReview(file)).length;
    const layout = C.layout.value;
    const allFolded = files.length > 0 && files.every((f) => ui.collapsed.has(f.path));
    const refreshing = [C.changes.value, C.review.value, C.threads.value].some((r) => r?.state.value.refreshing);

    // The toolbar wraps onto two lines when the pane is narrow; the sticky file headers sit below it.
    useEffect(() => {
      const toolbar = ref.current;
      const size = new ResizeObserver(([entry]) => {
        const height = `${Math.ceil(entry.target.getBoundingClientRect().height)}px`;
        const pane = toolbar.parentElement;
        if (pane && pane.style.getPropertyValue('--toolbar-height') !== height) setTimeout(() => pane.style.setProperty('--toolbar-height', height));
      });
      size.observe(toolbar);
      return () => size.disconnect();
    }, []);

    return html`<div class=${`changes-toolbar${refreshing ? ' is-refreshing' : ''}`} id="changes-toolbar" ref=${ref}>
      <div class="toolbar-group">
        ${C.isMerged() ? html`<${WB.compare.Merged} data=${data} mr=${ws.merged} />` : html`<${WB.compare.Compare} data=${data} />`}
        ${C.comparing() ? html`<span class="spinner"></span>` : null}
        ${data.note ? null : html`<span class="small stat">${files.length} file${files.length === 1 ? '' : 's'} <span class="add-text">+${additions}</span> <span class="del-text">−${deletions}</span></span>`}
        ${ui.filesChanged ? html`<${ActButton} class="button small warn" task=${() => C.readAgain({ show: true })} busy="Refreshing…">Files changed: refresh<//>` : null}
        <${Notes} />
      </div>
      <div class="toolbar-group tg-end">
        ${all ? html`<button type="button" class=${`progress-button${reviewed === all ? ' done' : ''}`} data-todo onClick=${() => WB.diffView.showLevel('since')}
            title=${`${changed ? `${changed} changed since you reviewed them. ` : ''}Show only what's still to review`}>
          <span class="progress" style=${`--done: ${Math.round((reviewed / all) * 100)}%`}></span>${reviewed}/${all} reviewed${changed ? html` · <span class="warn-text">${changed} changed</span>` : null}</button>` : null}
        ${ws?.checkedOut && !C.isMerged() && files.length ? html`<${ActButton} class="button small" icon="sparkle" task=${askSelfReview} busy="Asking…"
            title="Claude looks over the changes shown here, without editing anything; what it finds comes back as Private suggestions for you to keep or dismiss">Ask Claude to review<//>` : null}
        ${files.length ? html`<button type="button" class="button small" data-collapse-all onClick=${() => WB.diffView.foldAll(!allFolded)}>${allFolded ? 'Expand all' : 'Collapse all'}</button>` : null}
        <div class="seg small-seg" data-group="layout">
          <button type="button" data-layout="inline" class=${layout === 'inline' ? 'on' : ''} onClick=${() => { C.layout.value = 'inline'; }}>Inline</button>
          <button type="button" data-layout="split" class=${layout === 'split' ? 'on' : ''} onClick=${() => { C.layout.value = 'split'; }}
            title=${layout === 'split' && !WB.diffView.isSplit() ? 'Too narrow for side by side: shown inline until there\'s room' : null}>Side by side</button>
        </div>
      </div>
      ${data.note ? null : html`<${WB.compare.Legend} files=${files} />`}
    </div>`;
  }

  WB.changes.askSelfReview = askSelfReview;
  WB.changes.Toolbar = Toolbar;
})();
