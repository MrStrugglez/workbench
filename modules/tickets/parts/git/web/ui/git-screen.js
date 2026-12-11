// The Git screen and its tab (docs/ticket-revamp/specs/git.md): the bar, what's going on, the files or the history at the left and what's chosen at
// the right. Keys: ⌘↩ commit, ⇧⌘↩ commit and push, ↑ ↓ through the list, Space ticks the file. No single key changes git.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useResource, ErrorPanel, Skeleton, StaleNote } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const TYPING = 'input:not([type=checkbox]), textarea, select, [contenteditable]';
  const OVER = '.tg-menu, .backdrop, .menu, .dd-panel, .viewer';
  const IN_LIST = '.tg-file, .tg-commit-row';

  function useTab({ ticket, ws }) {
    const { data, stale, at } = useResource(ws?.repo ? G.facts(ticket) : null);
    useEffect(() => { if (data) G.follow(ticket, data); }, [data]);
    if (!ws) return {};
    const off = T.offUntilStarted(ws);
    if (!ws.repo) return { fact: 'No clone', detail: 'on this Mac', off };
    return data ? { ...G.tab(data), off, at: stale ? at : null } : { off };
  }

  // ↑ ↓ choose the next one and take the focus along; what's typed in keeps its own arrows.
  function move(root, step) {
    const rows = [...root.querySelectorAll('.tg-file-go, .tg-commit-row')];
    const at = rows.findIndex((row) => row.getAttribute('aria-current'));
    const to = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))];
    to?.click();
    to?.focus();
    to?.scrollIntoView({ block: 'nearest' });
  }

  function useKeys(root, ticket) {
    useLayoutEffect(() => {
      const screen = root.current.closest('.tf-screen');
      const press = (event) => {
        if (event.defaultPrevented || event.isComposing || event.altKey || document.querySelector(OVER) || WB.sidePanel.shown.peek()) return;
        const command = event.metaKey || event.ctrlKey;
        if (command && event.key === 'Enter') {
          event.preventDefault();
          if (!event.repeat && root.current.querySelector('.tg-commit')) root.current.querySelector(`[data-act=${event.shiftKey ? 'commit-push' : 'commit'}]`)?.click();
        }
        if (command || event.target.closest(TYPING)) return;
        const inList = event.target === screen || event.target.closest(IN_LIST);
        if (inList && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          move(root.current, event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === ' ' && !event.target.matches('[type=checkbox]') && (event.target === screen || event.target.closest('.tg-file'))) {
          event.preventDefault();
          root.current.querySelector('.tg-file.on [type=checkbox]')?.click();
        }
      };
      screen.addEventListener('keydown', press);
      return () => screen.removeEventListener('keydown', press);
    }, [ticket]);
  }

  function Tabs({ tab, choose, count }) {
    const button = (id, label) => html`<button type="button" role="tab" aria-selected=${String(tab === id)} class=${tab === id ? 'on' : null} onClick=${() => choose(id)}>${label}
      ${id === 'changes' && count ? html`<span class="tg-count">${count}</span>` : null}</button>`;
    return html`<div class="tg-tabs" role="tablist">${button('changes', 'Changes')}${button('history', 'History')}</div>`;
  }

  function Work({ ticket, facts, close }) {
    const key = WB.ticketKey(ticket);
    const root = useRef(null);
    const tab = T.kept(key, 'git side', null);
    const path = T.kept(key, 'git file', null);
    const commit = T.kept(key, 'git commit', null);
    const more = T.kept(key, 'git older', 0);
    const busy = G.busy(key) || facts.acting;
    const online = G.online(key);
    useKeys(root, ticket);
    const side = tab.value || (facts.merged && !facts.files.length ? 'history' : 'changes');
    const chosen = facts.files.find((file) => file.path === path.value || (file.old && file.old === path.value)) || facts.files[0];
    const conflicts = facts.merging?.files || [];
    const conflict = conflicts.find((file) => file.path === path.value) || conflicts.find((file) => !file.resolved) || conflicts[0];
    const props = { ticket, facts, busy, online };
    const right = () => {
      if (side === 'history' && commit.value) return html`<${G.CommitView} ticket=${ticket} facts=${facts} id=${commit.value} />`;
      if (side === 'changes' && facts.merging && conflict) return html`<${G.ConflictView} ticket=${ticket} facts=${facts} file=${conflict} busy=${busy} />`;
      if (side === 'changes' && facts.merging) return html`<${G.MergeNote} facts=${facts} />`;
      if (side === 'changes' && chosen) return html`<${G.FileView} ticket=${ticket} file=${chosen} facts=${facts} busy=${busy} />`;
      return facts.merged ? html`<${G.Merged} ...${props} />` : html`<${G.Clean} ...${props} />`;
    };
    if (!facts.head && !facts.folder && !facts.merged) return html`<div class="tg" ref=${root}><${G.NoBranch} close=${close} /></div>`;
    return html`<div class="tg" ref=${root}><${G.Bar} ...${props} /><${G.Banners} ...${props} />
      <div class="tg-main"><div class="tg-left"><${Tabs} tab=${side} choose=${(id) => { tab.value = id; }} count=${facts.merging ? facts.merging.files.length : facts.files.length} />
          ${side === 'history' ? html`<${G.History} ticket=${ticket} facts=${facts} chosen=${commit.value} choose=${(id) => { commit.value = id; }} more=${more.value} setMore=${(n) => { more.value = n; }} />`
            : facts.merging ? html`<${G.Conflicts} facts=${facts} chosen=${conflict} choose=${(next) => { path.value = next; }} /><${G.MergeBox} ...${props} />`
              : html`<${G.Files} ...${props} chosen=${chosen} choose=${(next) => { path.value = next; }} /><${G.CommitBox} ...${props} />`}</div>
        <div class="tg-right">${right()}</div></div></div>`;
  }

  function Screen({ ticket, ws, close }) {
    const resource = ws.repo ? G.facts(ticket) : null;
    const state = useResource(resource);
    useEffect(() => { resource?.resume(); }, [resource]);
    if (!ws.repo) return html`<div class="tg"><${G.NoBranch} close=${close} /></div>`;
    if (!state.data) {
      return state.status === 'failed' ? html`<${ErrorPanel} error=${state.error} title="Couldn't look at git" retry=${() => resource.reload({ show: true })} />` : html`<${Skeleton} kind="rows" />`;
    }
    return html`${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => resource.reload({ show: true })} />` : null}
      <${Work} key=${WB.ticketKey(ticket)} ticket=${ticket} facts=${state.data} close=${close} />`;
  }

  WB.fill('ticket.panels', { id: 'git', order: 30, label: 'Git', press: 'g', size: 'full', screen: Screen, useTab });
})();
