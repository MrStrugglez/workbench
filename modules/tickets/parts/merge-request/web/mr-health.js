// MR health: a band on each ticket's page, between its header and its tabs (slot ticket.band), so it's seen from every
// tab: the MR, whether it can merge, and when it can't, each thing that stops it with what to do about it. It opens by
// itself when something blocks the MR and is one line otherwise; folding it is remembered per ticket until what
// blocks the MR changes. Until GitLab answers it's drawn from the ticket list's MR, so it never blinks.
// Each ticket's is the resource 'mr-health one <key>', asked again when its workspace answers (a push, say), every ten
// seconds while GitLab is checking or the pipeline runs, every half minute while something blocks the MR, and every
// minute otherwise. What it hears goes into the ticket list (T.noteMr), so the card and the Dashboard follow.

(() => {
  const { html, signal, effect, useEffect, useEvent, useResource, Icon, Ago, StaleNote } = WB.ui;
  const T = WB.tickets;
  const M = WB.mrHealth;
  const FOLDS_KEY = 'workbench.mr-health.folds';
  const ASK_AGAIN_MS = 10000;

  // ticket key -> { blockers: what blocked it when you folded or opened it, open }
  const folds = signal(readFolds());
  effect(() => localStorage.setItem(FOLDS_KEY, JSON.stringify(folds.value)));

  function readFolds() {
    try {
      return JSON.parse(localStorage.getItem(FOLDS_KEY)) || {};
    } catch {
      return {};
    }
  }

  const healthOf = (ticket) => WB.resource(`mr-health one ${WB.ticketKey(ticket)}`, {
    url: `/api/mr-health?${WB.ticketQuery(ticket)}`,
    every: (health) => (M.isChecking(health) ? 10000 : health?.status && health.status !== 'mergeable' ? 30000 : 60000),
    fresh: 15000,
  });

  const listMr = (ticket) => ticket.mergeRequests.find((m) => m.state === 'opened') || ticket.mergeRequests[0];

  function Band({ ticket, ws }) {
    const key = WB.ticketKey(ticket);
    const resource = healthOf(ticket);
    const state = useResource(resource);
    // The workspace answers every few seconds while a worktree is set up; GitLab needn't be asked that often.
    useEvent('workspace-loaded', () => {
      if (Date.now() - (resource.state.value.at || 0) > ASK_AGAIN_MS) resource.load().catch(() => undefined);
    });
    const health = state.data;
    // The ticket's card and the Dashboard say what this says, without waiting for the list's next refresh.
    useEffect(() => {
      if (health?.mr && health.status) {
        T.noteMr(health.mr.webUrl, { state: health.mr.state, draft: health.mr.draft, mergeStatus: health.status, pipeline: health.pipeline });
      }
    }, [health]);
    if (health) return health.mr ? html`<${Health} ticket=${ticket} ws=${ws} health=${health} state=${state} resource=${resource} ticketKey=${key} />` : html`<${NoMr} ws=${ws} />`;
    const mr = listMr(ticket);
    if (!mr) return html`<${NoMr} ws=${ws} />`;
    const block = T.mrBlock(mr);
    const tone = block?.tone || T.mrLook(mr).className;
    const words = block?.sentence || (mr.draft ? 'Draft' : T.mrStates[mr.state]?.label || mr.state);
    return html`<section class=${`mh-band mh-${tone}`}>
      <div class="mh-head">
        <${MrName} mr=${mr} />
        <span class="mh-headline">${words}</span>
        <span class="mh-end">${state.status === 'failed'
          ? html`<span class="error-text small">${state.error.message}</span>
              <button type="button" class="link-button small" onClick=${() => resource.reload({ show: true }).catch(() => undefined)}>Try again</button>`
          : html`<span class="muted small"><span class="spinner"></span> Asking GitLab…</span>`}</span>
      </div>
    </section>`;
  }

  function NoMr({ ws }) {
    if (!ws || (!ws.localBranch && !ws.remoteBranch)) return null;
    return html`<section class="mh-band mh-none"><div class="mh-head"><span class="muted">No merge request yet</span></div></section>`;
  }

  function MrName({ mr }) {
    return html`<a class="mh-mr" href=${mr.webUrl} target="_blank" rel="noopener" title="Open the MR on GitLab">!${mr.iid}</a>
      <span class="muted">→</span><span class="branch" title="The branch it merges into">${mr.targetBranch}</span>`;
  }

  function Health({ ticket, ws, health, state, resource, ticketKey: key }) {
    const seen = M.summary(health);
    const blockers = seen.blockers.map((b) => b.id).join(' ');
    const fold = folds.value[key];
    const open = fold && fold.blockers === blockers ? fold.open : seen.blockers.length > 0;
    const toggle = () => { folds.value = { ...folds.value, [key]: { blockers, open: !open } }; };
    const brief = seen.blockers.length > 1 ? seen.blockers.map((b) => b.short.toLowerCase()).join(' · ') : '';
    const merged = health.mr.state === 'merged';
    return html`<section class=${`mh-band mh-${seen.tone}${open ? ' is-open' : ''}`} aria-label="Merge request health">
      <div class="mh-head" onClick=${(event) => { if (!event.target.closest('a, button')) toggle(); }}>
        <${MrName} mr=${health.mr} />
        <span class="mh-headline">${seen.checking ? html`<span class="spinner"></span> ` : null}${seen.headline}
          ${merged && health.mergedAt ? html`, <${Ago} at=${health.mergedAt} />` : null}</span>
        ${!open && brief ? html`<span class="mh-brief">${brief}</span>` : null}
        <span class="mh-end">
          ${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => resource.reload({ show: true }).catch(() => undefined)} />` : null}
          ${merged ? html`<button type="button" class="button small" onClick=${() => T.run('close')}>Close ticket</button>` : null}
          <a class="link-button small" href=${health.mr.webUrl} target="_blank" rel="noopener">Open in GitLab <${Icon} name="external" /></a>
          ${merged ? null : html`<button type="button" class="icon-button mh-fold" aria-expanded=${open ? 'true' : 'false'}
            title=${open ? 'Fold' : 'Show every check'} onClick=${toggle}><${Icon} name="chevron" /></button>`}
        </span>
      </div>
      ${open && !merged ? html`<${M.Rows} ticket=${ticket} ws=${ws} health=${health} seen=${seen} />` : null}
    </section>`;
  }

  Object.assign(M, { healthOf, Band });
  WB.fill('ticket.band', { id: 'mr-health', order: 10, showsMr: true, component: Band });
})();
