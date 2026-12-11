// The right of the merge request's screen, as on GitLab: assignee, reviewers with their answers, labels and milestone, each changed and saved by
// itself; the ticket with its state; its card's column.

(() => {
  const { html, useEffect, useRef, useState, useResource, useEscape, Icon, Loaded, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const W = M.words;
  const { Face, Label } = T.text;
  const FILTER_FROM = 9;
  const TITLES = { assignees: 'Assignee', reviewers: 'Reviewers', labels: 'Labels', milestone: 'Milestone' };
  const named = (one) => one.name || one.title;

  function Answer({ review }) {
    if (!review) return null;
    const [icon, look, says] = review.approved ? ['check', 'ok', 'approved'] : review.changes ? ['mr-warn', 'warn', 'requested changes'] : review.done ? ['check', 'muted', 'reviewed it'] : ['mr-clock', 'muted', 'hasn’t reviewed it'];
    return html`<span class=${`mq-answer is-${look}`} role="img" aria-label=${says} title=${`${review.name} ${says}`}><${Icon} name=${icon} /></span>`;
  }

  function Value({ what, page }) {
    const values = M.valuesOf(page, what);
    if (!values.length) return html`<span class="muted">None</span>`;
    if (what === 'milestone') return html`<span>${values[0].title}</span>`;
    if (what === 'labels') return html`<span class="tt-labels">${values.map((label) => html`<${Label} key=${label.name} label=${label} />`)}</span>`;
    return values.map((one) => html`<div class="mq-who-is" key=${one.id}><${Face} name=${one.name} /><span title=${one.name}>${one.name}</span>${what === 'reviewers' ? html`<${Answer} review=${page.reviews.find((each) => each.username === one.username)} />` : null}</div>`);
  }

  function Options({ sheet, what, found }) {
    const [typed, setTyped] = useState('');
    const { was, now } = sheet.detail.value;
    const id = M.idOf[what];
    const isOn = (one) => now.some((each) => id(each) === id(one));
    const all = [...was.filter((one) => !found.some((each) => id(each) === id(one))), ...found];
    const shown = all.filter((one) => named(one).toLowerCase().includes(typed.trim().toLowerCase()));
    return html`${all.length >= FILTER_FROM ? html`<input class="form-control" type="search" placeholder="Filter" aria-label=${`Filter ${TITLES[what].toLowerCase()}`} value=${typed} onInput=${(event) => setTyped(event.currentTarget.value)} />` : null}
      <div class="tt-options" role="group" aria-label=${TITLES[what]}>${shown.map((one) => html`<button type="button" key=${id(one)} class="tt-option" aria-pressed=${isOn(one) ? 'true' : 'false'} disabled=${sheet.doing.value.detail} onClick=${() => sheet.toggle(one)}>
        <span class="tt-tick">${isOn(one) ? html`<${Icon} name="check" />` : null}</span>${what === 'labels' ? html`<${Label} label=${one} />` : html`<span>${named(one)}</span>`}</button>`)}
        ${shown.length ? null : html`<span class="muted small">${typed ? 'Nothing found.' : 'There are none.'}</span>`}</div>`;
  }

  function Picker({ sheet, what }) {
    const box = useRef(null);
    const { was, now } = sheet.detail.value;
    const step = what === 'reviewers' ? W.cardStep(was, now) : null;
    const column = sheet.columnFor(step);
    const ids = (list) => list.map(M.idOf[what]).sort().join();
    useEffect(() => { box.current.querySelector('input, button')?.focus({ preventScroll: true }); }, []);
    // After the question, before a text box is left; only typing somewhere else keeps Escape from here.
    const isElsewhere = () => document.activeElement.matches('input, textarea') && !box.current.contains(document.activeElement);
    useEscape(WB.ESCAPE.typing - 1, () => (isElsewhere() ? false : sheet.closeDetail()));
    return html`<div class="tt-pick" ref=${box}><${Loaded} resource=${sheet.choices(what)} skeleton="text" failed="Couldn’t read what it can be">${(found) => html`<${Options} sheet=${sheet} what=${what} found=${found} />`}<//>
      ${column ? html`<p class="mq-note">The card goes to ${column}.</p>` : null}${what === 'reviewers' && now.length > was.length ? html`<p class="mq-note">GitLab tells who you add.</p>` : null}
      <div class="mq-do"><${PublicButton} task=${sheet.saveDetail} act=${`mr detail ${sheet.key}`} busy="Saving…" disabled=${sheet.unreached.value || ids(was) === ids(now)} data-mr="save-detail">Save<//></div>
      ${sheet.trouble.value.detail ? html`<div class="error-text small" role="alert">${sheet.trouble.value.detail}</div>` : null}</div>`;
  }

  function Detail({ sheet, what, page }) {
    const row = useRef(null);
    const detail = sheet.detail.value;
    const isOpen = detail?.what === what && detail.mr === page.iid;
    const wasOpen = useRef(false);
    useEffect(() => {
      if (wasOpen.current && !isOpen && (M.isAdrift() || row.current.contains(document.activeElement))) row.current.querySelector('[data-pick]')?.focus({ preventScroll: true });
      wasOpen.current = isOpen;
    }, [isOpen]);
    const canEdit = page.state === 'opened' || what === 'labels';
    const title = TITLES[what];
    return html`<div class="tt-field" data-detail=${what} ref=${row}><div class="tt-field-head"><b>${title}</b><span class="spacer"></span>
        ${canEdit ? html`<button type="button" class="link-button" data-pick aria-expanded=${isOpen ? 'true' : 'false'} aria-label=${isOpen ? `Cancel ${title.toLowerCase()}` : `Edit ${title.toLowerCase()}`} disabled=${sheet.doing.value.detail}
          onClick=${() => (isOpen ? sheet.closeDetail() : sheet.openDetail(what))}>${isOpen ? 'Cancel' : 'Edit'}</button>` : null}</div>
      ${isOpen ? html`<${Picker} sheet=${sheet} what=${what} />` : html`<${Value} what=${what} page=${page} />`}</div>`;
  }

  function Side({ sheet, page }) {
    useResource(T.mine);
    const row = T.mineRow(sheet.key);
    return html`<aside class="mq-side" aria-label="Details">${Object.keys(TITLES).map((what) => html`<${Detail} key=${what} sheet=${sheet} what=${what} page=${page} />`)}
      <div class="tt-field"><div class="tt-field-head"><b>Ticket</b></div><button type="button" class="link-button" onClick=${() => T.frame.show('ticket')}>#${sheet.ids.iid}</button>${row ? html`<div><${T.StateChips} state=${row.state} /></div>` : null}</div>
      ${row?.columns ? html`<div class="tt-field"><div class="tt-field-head"><b>Board</b></div><span>${row.column || 'No column'}</span></div>` : null}</aside>`;
  }

  M.Side = Side;
})();
