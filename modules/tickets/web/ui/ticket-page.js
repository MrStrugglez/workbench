// The ticket's screen (docs/ticket-revamp/specs/ticket.md): GitLab's issue page, changed in place. Also the centre while a ticket has no
// changes yet. `covered`: another screen is over it, so it rests.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useResource, Ago, Arm, GitLabLink, Loaded, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const { Description, Activity, Side, FieldClash, useFull, writeSteps, draftSteps, STEPS_LINE } = T.text;
  const listed = (names) => names.join(', ');

  function Title({ sheet, ticket, readOnly }) {
    const input = useRef(null);
    const title = sheet.value('title') ?? ticket.title;
    useFull(input, title);
    const typed = (event) => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); };
    return html`<textarea class="tt-title" rows="1" ref=${input} aria-label="Title" data-title readonly=${readOnly || sheet.saving.value} value=${title} onKeyDown=${typed}
      onInput=${(event) => sheet.set('title', event.currentTarget.value.replace(/\s*\n\s*/g, ' '))}></textarea>`;
  }

  // Merged: what's left to do with it
  const isNext = (row, kind) => Boolean(row?.next.lines.some((line) => line.kind === kind));

  function Finish({ sheet, row }) {
    const problem = T.mine.state.value.data?.problem;
    const hand = isNext(row, 'hand');
    const notYet = problem ? 'Can’t reach GitLab now.' : sheet.unsaved.value || sheet.isDrafting() ? sheet.notYet() : null;
    const first = sheet.unsaved.value ? 'Save and ' : '';
    const off = Boolean(notYet) || sheet.saving.value;
    const noSteps = sheet.page.state.value.data && !sheet.parts().some((part) => part.kind === 'testing');
    if (!hand) {
      return html`<section class="mt-hand-over"><h2>All done?</h2><p>It’s merged, and this board has no testing column. Closing it takes it off your list.</p>
        <div><${PublicButton} task=${sheet.close} act=${`close ${sheet.key}`} busy="Closing…" disabled=${off} data-close>${first ? `${first}close` : 'Close'} #${row.iid}<//><span class="muted">${notYet}</span></div></section>`;
    }
    return html`<section class="mt-hand-over"><h2>Ready for testing?</h2>
      <p>It’s merged, but its card is ${row.column ? html`still in <b>${row.column}</b>` : 'in no column'}. This moves it to <b>${row.columns?.testing}</b>, where the testers look.</p>
      <div><${PublicButton} task=${sheet.handOver} act=${`hand ${sheet.key}`} busy="Handing it over…" disabled=${off} data-hand>${first ? `${first}hand it to testing` : 'Hand it to testing'}<//><span class="muted">${notYet}</span>
        ${noSteps ? html`<span class="spacer"></span><span class="small">No testing steps yet.</span><button type="button" class="button" data-write-steps disabled=${sheet.saving.value} onClick=${() => writeSteps(sheet)}>Write them</button>
          <${Arm} job="draft" about="the testing steps" line=${STEPS_LINE} disabled=${sheet.saving.value} task=${() => draftSteps(sheet)} />` : null}</div></section>`;
  }

  // What isn't on GitLab yet, and the one button that puts it there
  function said(answer, iid) {
    const clashes = [...answer.page.sections.filter((section) => section.clash).map((section) => section.heading || 'the description'), ...Object.keys(answer.clashes).map((name) => T.words.FIELD_NAMES[name])];
    if (clashes.length) return `#${iid}: someone changed ${listed(clashes)} on GitLab too. Choose which stays.`;
    if (answer.left.length) return null;
    return answer.tookOver.length ? `#${iid} saved to GitLab, with what someone else changed there: ${listed(answer.tookOver)}` : `#${iid} saved to GitLab`;
  }

  function Bar({ sheet, page }) {
    const names = sheet.names.value;
    if (!names.length && !sheet.clashes.value) return null;
    const reason = sheet.notYet();
    const save = async () => {
      const answer = await sheet.save();
      const words = said(answer, sheet.ids.iid);
      if (words) WB.toast(WB.esc(words));
      requestAnimationFrame(() => { if (document.activeElement === document.body) (document.querySelector('.tt [data-side] button, .tt .tt-field-clash button') || page.current)?.focus(); });
    };
    const undo = () => { sheet.undoAll(); page.current.focus({ preventScroll: true }); };
    const left = sheet.left.value.filter(({ name }) => (name === 'description' ? sheet.text.value : sheet.fields.value[name]));
    const why = sheet.trouble.value || left.map(({ name, why: reasonOf }) => `${T.words.FIELD_NAMES[name] || name}: ${reasonOf}`).join(' ');
    return html`<div class="tt-bar" data-unsaved><div class="tt-bar-says"><div><b>Not on GitLab yet:</b> ${listed(names.length ? names : ['description'])}</div>
        ${why ? html`<div class="error-text small" role="alert">Couldn’t save. ${why}</div>` : null}
        ${sheet.clashes.value ? html`<div class="small">${reason}.</div>` : sheet.movedOn.value ? html`<div class="small">The description changed on GitLab meanwhile. Saving keeps those changes too.</div>` : null}</div>
      <button type="button" class="tt-quiet" data-undo-all disabled=${sheet.saving.value} onClick=${undo}>Undo all</button>
      <span data-line=${reason}><${PublicButton} task=${save} act=${`save ${sheet.key}`} busy="Saving…" error="said" disabled=${Boolean(reason) || sheet.saving.value} data-save>Save to GitLab<//></span></div>`;
  }

  // When the first changes come, the text moves from the centre to its screen: the box you were typing in stays the one you're in.
  let typing = null;
  const MOVING_MS = 1000;
  const WHERE = ['data-part', 'data-comment', 'data-title'];
  T.leftTyping = (key) => typing?.key === key && Date.now() - typing.at < MOVING_MS;
  function useTyping(page, key) {
    useLayoutEffect(() => {
      if (T.leftTyping(key)) {
        const box = page.current.querySelector(typing.where);
        box?.focus();
        box?.setSelectionRange(typing.start, typing.end);
      }
      typing = null;
      return () => {
        const box = document.activeElement;
        if (!page.current?.contains(box) || !box.matches('textarea')) return;
        const at = box.closest(WHERE.map((name) => `[${name}]`).join());
        if (!at) return;
        const where = at.dataset.part === undefined ? WHERE.filter((name) => at.hasAttribute(name)).map((name) => `[${name}]`)[0] : `[data-part="${CSS.escape(at.dataset.part)}"] textarea`;
        typing = { key, where, start: box.selectionStart, end: box.selectionEnd, at: Date.now() };
      };
    }, []);
  }

  function TicketPage({ ticket, covered = false }) {
    const page = useRef(null);
    const sheet = T.sheet(ticket);
    const { data } = useResource(sheet.page);
    useResource(T.mine);
    useEffect(() => sheet.watch(!covered), [covered]);
    useTyping(page, sheet.key);
    const row = T.mineRow(sheet.key);
    const readOnly = row?.state === 'merged';
    const finishing = isNext(row, 'hand') || isNext(row, 'close');
    return html`<article class="tt" tabindex="-1" ref=${page}><div class="tt-columns"><div class="tt-main">
        <div class="tf-crumb">${ticket.project}</div>
        <div class="tt-head"><${Title} sheet=${sheet} ticket=${ticket} readOnly=${readOnly || !data} /><${GitLabLink} href=${ticket.webUrl} name=${`#${ticket.iid}`} /></div>
        <${FieldClash} sheet=${sheet} name="title" />
        <${T.StateLine} ticket=${ticket} />
        <div class="tt-by">${data ? html`Created <${Ago} at=${data.createdAt} /> by <b>${data.author}</b>` : ' '}</div>
        ${finishing ? html`<${Finish} sheet=${sheet} row=${row} />` : null}
        <${Loaded} resource=${sheet.page} skeleton="text" failed="Couldn’t read the ticket">${(now) => html`<${Description} sheet=${sheet} page=${now} readOnly=${readOnly} finishing=${finishing} />`}<//>
        <${Activity} sheet=${sheet} /></div>
      ${data ? html`<${Side} sheet=${sheet} ticket=${ticket} page=${data} readOnly=${readOnly} />` : html`<aside></aside>`}</div>
      <${Bar} sheet=${sheet} page=${page} /></article>`;
  }

  T.TicketPage = TicketPage;
})();
