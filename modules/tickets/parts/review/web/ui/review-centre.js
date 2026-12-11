// The ticket's centre once it has changes (docs/ticket-revamp/specs/review.md): above, the levels and what's compared; then the
// tree, the diff and the map; under it what goes with your next review. And its keys.

(() => {
  const { html, signal, useRef, useEffect, useLayoutEffect, useResource, useComputed, useEscape, Icon, Ago, Arm, ActButton, ErrorPanel, Skeleton, StaleNote } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const F = T.frame;
  const A = R.acts;
  const G = R.going;
  const LABELS = { all: 'All changes', since: 'Since I reviewed', uncommitted: 'Uncommitted' };

  // What's compared, in words.
  function Compared({ desk }) {
    const { target, targetFrom, checkedOut } = desk.data.value;
    const now = checkedOut ? 'your files now' : 'its last commit';
    const level = desk.level.value;
    const base = html`<b>${target}</b>${targetFrom === 'default' ? ", the project's default" : ''}`;
    const words = { all: html`where it left ${base} → ${now}`, since: 'each file as you last reviewed it → now', uncommitted: `your last commit → ${now}` }[level];
    const plain = level === 'all' ? `where it left ${target}${targetFrom === 'default' ? ", the project's default" : ''} → ${now}` : words;
    return html`<span class="cr-compared" title=${plain}>${words}</span>`;
  }

  function Levels({ desk }) {
    const counts = desk.counts.value;
    const ahead = (name) => { if (name === 'uncommitted') desk.uncommitted.load().catch((error) => WB.quiet(error, 'reading the uncommitted changes ahead')); };
    return html`<div class="cr-levels" role="group" aria-label="What to compare">${R.LEVELS.map((name, index) => html`<button type="button" key=${name} data-level=${name}
      aria-pressed=${desk.level.value === name ? 'true' : 'false'} title=${`${LABELS[name]} (${index + 1})`} onPointerEnter=${() => ahead(name)} onClick=${() => A.toLevel(desk, name)}>${LABELS[name]} <em>${counts[name]}</em></button>`)}</div>`;
  }

  // In place of what's compared, when you came from the list.
  function ToList({ desk }) {
    const back = () => {
      G.openList(desk);
      return true;
    };
    useEscape(WB.ESCAPE.cameFrom, () => !F.panel.peek() && !desk.listing.peek() && back());
    return html`<span class="cr-compared"><button type="button" class="button cr-back" data-to-list title="The same comment in the list (Esc)" onClick=${back}><${Icon} name="back" />All comments</button></span>`;
  }

  function WhatWasMerged({ desk, ws }) {
    const { iid, targetBranch, mergedAt } = ws.merged || {};
    const left = desk.data.value.left || [];
    return html`<b class="cr-merged">What was merged</b>
      <span class="cr-compared">${iid ? html`!${iid} into <b>${targetBranch}</b>${mergedAt ? html`, <${Ago} at=${mergedAt} />` : null}` : null}
        ${left.length ? html` · <span class="warn-text" data-line=${left.join('\n')} tabindex="0">${left.length === 1 ? '1 file was' : `${left.length} files were`} never merged</span>` : null}</span>`;
  }

  function Toolbar({ desk, ws }) {
    const totals = useComputed(() => desk.shown.value.files.map(desk.diffOf).reduce((sum, diff) => [sum[0] + diff.additions, sum[1] + diff.deletions], [0, 0]).join(' '));
    const [added, removed] = totals.value.split(' ');
    const split = R.split.value;
    const state = desk.answer.value;
    const waiting = desk.shown.value.level !== desk.level.value && state.status !== 'failed';
    return html`<div class=${`cr-tools${state.refreshing ? ' is-refreshing' : ''}`}>
      ${R.replyOf(desk.level.value) ? html`<${R.OneReply} desk=${desk} />` : html`
        ${desk.merged.value ? null : html`<${Levels} desk=${desk} />`}
        ${desk.cameFrom.value ? html`<${ToList} desk=${desk} />` : desk.merged.value ? html`<${WhatWasMerged} desk=${desk} ws=${ws} />` : html`<${Compared} desk=${desk} />`}`}
      ${waiting ? html`<span class="spinner"></span>` : null}
      ${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => desk.readAgain({ show: true })} />` : null}
      <span class="cr-stat cr-total"><span class="cr-plus">+${added}</span> <span class="cr-minus">−${removed}</span></span>
      <${R.comments.Count} desk=${desk} />
      <button type="button" class="cr-split" aria-pressed=${split ? 'true' : 'false'} title=${`${split ? 'One column' : 'Side by side'} (S)`} aria-label="Side by side" onClick=${A.toggleSplit}><${Icon} name=${split ? 'one-column' : 'two-columns'} /></button>
    </div>`;
  }

  const BELOW_PX = 50;
  // Only while there is a Git screen to open.
  const OpenGit = () => (F.can('git') ? html`<button type="button" class="button" onClick=${() => F.open('git')}><${Icon} name="branch" />Open Git</button>` : null);

  function Nothing({ desk }) {
    const { level, note } = desk.shown.value;
    if (note) return html`<div class="cr-end"><p>${note}</p><${ActButton} class="button" task=${() => desk.readAgain({ show: true })}>Try again<//></div>`;
    if (desk.merged.value) return html`<div class="cr-end"><h2>The merge request changed no files</h2></div>`;
    const target = desk.data.value?.target;
    const words = { all: target ? `Nothing is changed since it left ${target}` : 'Nothing is changed', since: 'You have reviewed everything', uncommitted: 'Everything is committed' }[level]
      || "This reply's changes are no longer in the files";
    return html`<div class="cr-end"><h2>${words}</h2><div>
      ${level === 'all' ? null : html`<button type="button" class="button" onClick=${() => desk.setLevel('all')}>Show all changes</button>`}<${OpenGit} /></div></div>`;
  }

  // After the last file. High enough for that file to reach the top too. (Not with container units: WebKit then lays the
  // diff out twice, scrolling it in between.)
  function End({ desk, ws }) {
    const { all, since } = desk.counts.value;
    return html`<div class="cr-end cr-after" style=${{ minHeight: `${R.paper.size.value.height - BELOW_PX}px` }}>${desk.merged.value ? null : html`<div>
      ${ws.checkedOut ? html`<span class="muted">A second pair of eyes?</span>
        <${Arm} job="look" about="review these changes too" line=${`Reads ${all === 1 ? 'the file' : `all ${all} files`} and leaves private comments. Changes nothing.`} task=${() => R.askSecondPair(desk)} />` : null}
      ${since ? null : html`<${OpenGit} />`}</div>`}</div>`;
  }

  function Sheet({ desk, ws }) {
    const shown = desk.shown.value;
    useLayoutEffect(() => { R.paper.resolve(); }, [shown.level]);
    useLayoutEffect(() => { R.paper.follow(); }, [shown.files]);
    if (!shown.files.length) return html`<${R.comments.General} desk=${desk} /><${Nothing} desk=${desk} />`;
    return html`<${R.comments.General} desk=${desk} />${shown.files.map((file) => html`<${R.File} key=${`${shown.level} ${file.path}`} desk=${desk} file=${file} />`)}<${End} desk=${desk} ws=${ws} />`;
  }

  function Paper({ desk, children }) {
    const scroller = useRef(null);
    const sheet = useRef(null);
    useLayoutEffect(() => R.paper.attach(desk, scroller.current, sheet.current), [desk]);
    R.pick.usePicking(desk, scroller);
    return html`<div class="cr-paper" tabindex="-1" ref=${scroller}><span class="cr-probe" aria-hidden="true">${'m'.repeat(100)}</span><div ref=${sheet}>${children}</div></div>`;
  }

  function Body({ desk, ws }) {
    const answer = desk.answer.value;
    const review = desk.review.state.value;
    const failed = [[answer, "Couldn't read the changes", desk.readAgain], [review, "Couldn't read your review", desk.review.reload]].find(([state]) => state.status === 'failed');
    if (failed) return html`<${ErrorPanel} error=${failed[0].error} title=${failed[1]} retry=${() => failed[2]({ show: true })} />`;
    return desk.shown.value && review.data ? html`<${Sheet} desk=${desk} ws=${ws} />` : html`<${Skeleton} kind="rows" />`;
  }

  // Asks for what the level needs, and goes on checking while it's the page on screen.
  const onPage = signal(WB.state.view === 'tickets');
  WB.on('view-shown', (name) => { onPage.value = name === 'tickets'; });
  function useDesk(desk) {
    useResource(desk.all);
    useResource(desk.level.value === 'all' ? null : desk.resourceOf(desk.level.value));
    useResource(desk.review);
    useResource(desk.threads);
    useResource(onPage.value ? desk.print : null);
  }

  // Messages come at the bottom here, the newest only: at the top they'd cover the button that marks the next file.
  function useLowMessages() {
    useEffect(() => {
      const { classList } = WB.$('toasts');
      classList.add('cr-low');
      return () => classList.remove('cr-low');
    }, []);
  }

  function Centre({ ticket, ws }) {
    const desk = R.desk(WB.ticketKey(ticket));
    useDesk(desk);
    useLowMessages();
    const covered = Boolean(F.panel.value);
    useEffect(() => { if (!covered && desk.hasChanges.value) desk.seen.value = true; }, [covered, desk.hasChanges.value]);
    const ready = desk.shown.value && desk.data.value && desk.review.state.value.data;
    const listing = desk.listing.value;
    return html`<div class=${`cr${R.split.value ? ' cr-splits' : ''}${listing ? ' cr-listing' : ''}${desk.merged.value ? ' cr-is-merged' : ''}`}>
      ${ready ? html`<${Toolbar} desk=${desk} ws=${ws} /><${R.Tree} desk=${desk} />` : html`<div class="cr-tools"></div><div class="cr-tree"></div>`}
      <${Paper} key=${desk.key} desk=${desk}><${Body} desk=${desk} ws=${ws} /><//>
      ${ready ? html`<${R.FileMap} desk=${desk} />` : html`<div class="cr-map"></div>`}
      ${listing ? html`<${R.List} desk=${desk} ready=${ready} />` : null}
      ${ready ? html`<${R.comments.Bar} desk=${desk} />` : null}
    </div>`;
  }

  // Until the diff is read: what the branch itself says.
  const mayHaveChanges = (ws) => Boolean(ws.merged || !ws.localBranch || ws.aheadOfTarget || ws.uncommitted?.length);
  const shows = ({ ticket, ws }) => R.hasBranch(ws) && (R.desk(WB.ticketKey(ticket)).hasChanges.value ?? mayHaveChanges(ws));

  function useBack({ ticket }) {
    const desk = R.desk(WB.ticketKey(ticket));
    if (desk.listing.value) return { label: 'Back to the comments' };
    const count = desk.counts.value.all;
    if (!desk.seen.value && count) return { label: `See the ${count === 1 ? 'changed file' : `${count} changed files`}` };
    const place = desk.place.value;
    const path = place?.path || desk.current.value;
    return { label: 'Back to the changes', where: path ? `${A.nameOf(path)}${place?.line ? `:${place.line}` : ''}` : '' };
  }

  WB.fill('ticket.centre', { id: 'review', shows, component: Centre, useBack, comments: G.openAt, was: { changes: 'all', review: 'comments' } });

  // Keys: only while the diff itself is on screen.
  const onDiff = (act) => () => {
    const desk = R.openDesk();
    if (desk?.shown.peek() && !F.panel.peek() && !desk.listing.peek() && document.querySelector('.cr-paper')) act(desk);
  };
  const inCentre = (act) => () => {
    const desk = R.openDesk();
    if (desk?.shown.peek() && !F.panel.peek() && document.querySelector('.cr')) act(desk);
  };
  const level = (name) => inCentre((desk) => { if (!desk.merged.peek()) A.toLevel(desk, name); });
  const step = (by) => inCentre((desk) => (desk.listing.peek() ? G.step(desk, by) : A.step(desk, by)));
  function markCurrent(desk) {
    const file = desk.inLevel(desk.current.peek());
    if (file && !desk.merged.peek() && !desk.isReviewed(file)) A.mark(desk, file);
  }

  WB.fill('ticket.keys', { id: 'review', order: 10, keys: [
    ...R.LEVELS.map((name, index) => ({ press: String(index + 1), label: LABELS[name], run: level(name) })),
    { press: 'j', show: 'J K', label: 'Next or previous file', run: step(1) },
    { press: 'k', run: step(-1) },
    { press: 'x', label: 'Mark reviewed, go on', run: onDiff(markCurrent) },
  ] });
  WB.fill('ticket.keys', { id: 'review-split', order: 30, keys: [{ press: 's', label: 'Side by side', run: onDiff(A.toggleSplit) }] });
})();
