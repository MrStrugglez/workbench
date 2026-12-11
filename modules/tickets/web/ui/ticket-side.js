// The right of the ticket's screen, as on GitLab: assignee, labels, milestone, due date and board column, each changed on the page and saved
// with the rest; the merge request and the project.

(() => {
  const { html, useEffect, useRef, useState, useResource, useEscape, Icon, Loaded } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const W = T.words;
  const FILTER_FROM = 9;
  const initials = (name) => name.split(/\s+/).map((word) => word[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  const Face = ({ name }) => html`<span class="tt-face" aria-hidden="true">${initials(name)}</span>`;

  // A label in its own colour; a scoped one in two pieces.
  const COLOUR = /^#[0-9a-f]{3,8}$/i;
  function Label({ label }) {
    const [scope, ...rest] = label.name.split('::');
    const style = { '--label': COLOUR.test(label.color || '') ? label.color : '#626168', '--label-text': COLOUR.test(label.textColor || '') ? label.textColor : '#ffffff' };
    return html`<span class="tt-label" style=${style} title=${label.name}><i>${scope}</i>${rest.length ? html`<em>${rest.join('::')}</em>` : null}</span>`;
  }

  const named = (value) => value.name || value.title || value;
  const FIELDS = [
    { name: 'assignee', title: 'Assignee', draw: (value) => html`<span class="tt-person"><${Face} name=${value.name} />${value.name}</span>` },
    { name: 'labels', title: 'Labels', many: true, draw: (value) => html`<span class="tt-labels">${value.map((label) => html`<${Label} key=${label.name} label=${label} />`)}</span>` },
    { name: 'milestone', title: 'Milestone', draw: named },
    { name: 'due', title: 'Due date', draw: (value) => new Date(`${value}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) },
    { name: 'column', title: 'Board', none: 'No column', draw: named },
  ];
  const isEmpty = (value) => !value || (Array.isArray(value) && !value.length);

  function Options({ sheet, field, found, close }) {
    const [typed, setTyped] = useState('');
    const now = sheet.value(field.name);
    const chosen = field.many ? now || [] : now ? [now] : [];
    const isOn = (option) => chosen.some((each) => (each.id ?? named(each)) === (option.id ?? named(option)));
    const options = [...chosen.filter((each) => !found.some((option) => (option.id ?? named(option)) === (each.id ?? named(each)))), ...found];
    const shown = options.filter((option) => named(option).toLowerCase().includes(typed.trim().toLowerCase()));
    const pick = (option) => {
      if (field.many) sheet.set(field.name, isOn(option) ? chosen.filter((each) => each.name !== option.name) : W.withLabel(chosen, option));
      else {
        sheet.set(field.name, isOn(option) ? null : option);
        close();
      }
    };
    return html`${options.length >= FILTER_FROM ? html`<input class="form-control" type="search" placeholder="Filter" aria-label=${`Filter ${field.title.toLowerCase()}`} value=${typed} onInput=${(event) => setTyped(event.currentTarget.value)} />` : null}
      <div class="tt-options" role="group" aria-label=${field.title}>${shown.map((option) => html`<button type="button" key=${option.id ?? named(option)} class="tt-option" aria-pressed=${isOn(option) ? 'true' : 'false'} onClick=${() => pick(option)}>
        <span class="tt-tick">${isOn(option) ? html`<${Icon} name="check" />` : null}</span>${field.name === 'labels' ? html`<${Label} label=${option} />` : html`<span>${named(option)}</span>`}</button>`)}
        ${shown.length ? null : html`<span class="muted small">${typed ? 'Nothing found.' : 'There are none.'}</span>`}</div>`;
  }

  function Picker({ sheet, field, close }) {
    const box = useRef(null);
    useEffect(() => { box.current.querySelector('input, button')?.focus({ preventScroll: true }); }, []);
    // A pressed button doesn't have the focus in WebKit, so only typing somewhere else keeps Escape from here.
    const isElsewhere = () => document.activeElement.matches('input, textarea') && !box.current.contains(document.activeElement);
    useEscape(WB.ESCAPE.typing - 1, () => (isElsewhere() ? false : close()));
    if (field.name === 'due') {
      return html`<div class="tt-pick" ref=${box}><input class="form-control" type="date" aria-label="Due date" value=${sheet.value('due') || ''} onChange=${(event) => sheet.set('due', event.currentTarget.value || null)} />
        ${sheet.value('due') ? html`<button type="button" class="tt-option" onClick=${() => { sheet.set('due', null); close(); }}><span class="tt-tick"></span>No due date</button>` : null}</div>`;
    }
    return html`<div class="tt-pick" ref=${box}><${Loaded} resource=${sheet.choices(field.name)} skeleton="text" failed=${`Couldn’t read what it can be`}>
      ${(found) => html`<${Options} sheet=${sheet} field=${field} found=${found} close=${close} />`}<//></div>`;
  }

  // Someone else changed the same thing on GitLab
  function FieldClash({ sheet, name, draw = named, none = 'None' }) {
    const field = sheet.fields.value[name];
    if (!field?.theirs) return null;
    const theirs = field.theirs.value;
    return html`<div class="tt-field-clash" role="alert">On GitLab it’s now <b>${isEmpty(theirs) ? none : draw(theirs)}</b>
      <span><button type="button" class="button small" onClick=${() => sheet.chooseField(name, 'yours')}>Use mine</button><button type="button" class="button small" onClick=${() => sheet.chooseField(name, 'theirs')}>Use GitLab’s</button></span></div>`;
  }

  function Field({ sheet, field, readOnly, open, setOpen }) {
    const row = useRef(null);
    const value = sheet.value(field.name);
    const close = () => {
      setOpen(null);
      requestAnimationFrame(() => row.current?.querySelector('[data-pick]')?.focus({ preventScroll: true }));
      return true;
    };
    const isOpen = open && !sheet.saving.value;
    return html`<div class="tt-field" data-field=${field.name} ref=${row}><div class="tt-field-head"><b>${field.title}</b><span class="spacer"></span>
        ${readOnly ? null : html`<button type="button" class="link-button" data-pick aria-expanded=${isOpen ? 'true' : 'false'} aria-label=${isOpen ? `Done with ${field.title.toLowerCase()}` : `Edit ${field.title.toLowerCase()}`} disabled=${sheet.saving.value}
          onClick=${() => (isOpen ? close() : setOpen(field.name))}>${isOpen ? 'Done' : 'Edit'}</button>`}</div>
      ${isOpen ? html`<${Picker} sheet=${sheet} field=${field} close=${close} />` : isEmpty(value) ? html`<span class="muted">${field.none || 'None'}</span>` : html`<div class="tt-value">${field.draw(value)}</div>`}
      <${FieldClash} sheet=${sheet} name=${field.name} draw=${field.draw} none=${field.none} /></div>`;
  }

  const firstNames = (people) => T.my.listed(people.map((person) => person.name.split(' ')[0]));
  function MergeRequest({ ticket }) {
    const row = T.mineRow(WB.ticketKey(ticket));
    const mr = ticket.mergeRequests.find((each) => each.iid === row?.mr);
    if (!mr) return html`<span class="muted">None yet</span>`;
    const reviewers = mr.reviewers || [];
    const who = mr.state !== 'opened' ? '' : reviewers.length ? `, reviewed by ${firstNames(reviewers)}` : ', no reviewer';
    return html`<button type="button" class="link-button" onClick=${() => T.frame.show('mr')}>!${mr.iid}${who}</button>`;
  }

  function Side({ sheet, ticket, page, readOnly }) {
    const [open, setOpen] = useState(null);
    useResource(T.mine);
    const fields = FIELDS.map((field) => html`<${Field} key=${field.name} sheet=${sheet} field=${field} readOnly=${readOnly || (field.name === 'column' && !page.hasBoard)} open=${open === field.name} setOpen=${setOpen} />`);
    return html`<aside class="tt-side-bar" aria-label="About the ticket">${fields}
      <div class="tt-field"><div class="tt-field-head"><b>Merge request</b></div><${MergeRequest} ticket=${ticket} /></div>
      <div class="tt-field"><div class="tt-field-head"><b>Project</b></div><span class="small tt-project">${page.project}</span></div></aside>`;
  }

  Object.assign(T.text, { Side, Face, Label, FieldClash });
})();
