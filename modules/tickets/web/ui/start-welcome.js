// The chat's place with no chat (docs/ticket-revamp/specs/starting.md): starting a ticket that has no work yet, with Gloop's hand up, the new
// branch's name, base and place, and the two buttons; "Ready when you are" once there's a branch to work on.

(() => {
  const { html, useEffect, useRef, useResource, useAction, Hand, Icon, ActButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const S = T.starting;
  const W = T.startWords;

  // The picked one is always in the list, also before the list is here.
  function Base({ ticket, value }) {
    const known = useResource(S.branches(ticket)).data?.remote || [];
    const names = known.includes(value) ? known : [value, ...known];
    return html`<span class="st-select"><select aria-label="Branch to start from" value=${value} onChange=${(event) => S.choose(ticket, { base: event.target.value })}>
      ${names.map((name) => html`<option key=${name} value=${name}>${name}</option>`)}</select></span>`;
  }

  function Where({ ticket, value, worktrees }) {
    return html`<span class="st-select is-where"><select aria-label="Where to work" value=${value} onChange=${(event) => S.choose(ticket, { where: event.target.value })}>
      ${worktrees ? html`<option value="worktree">its own worktree</option>` : null}
      <option value="clone">my clone</option></select></span>`;
  }

  // Why nothing was made, beside what to change. The ticket's own branch can be used as it is.
  function Refused({ refused, use }) {
    return html`<div class="st-refused" role="alert">${refused.text}
      ${refused.use ? html` <${ActButton} class="link-button" task=${use} data-use>It’s this ticket’s own: use it<//>` : null}</div>`;
  }

  function NoClone({ ticket }) {
    const pick = async () => {
      const folder = await WB.pickFolder(`Choose your clone of ${ticket.project}`);
      if (folder) await S.clone(ticket, folder);
    };
    return html`<div class="st-how"><p>No clone of ${ticket.project} found on this Mac.</p><${ActButton} class="button" task=${pick} data-handoff>Choose folder…<//></div>`;
  }

  function How({ ticket, offer, name, use }) {
    const how = S.how(ticket);
    const refused = S.refused(WB.ticketKey(ticket));
    useEffect(() => {
      if (refused?.about !== 'name') return;
      name.current.focus();
      name.current.select();
    }, [refused]);
    const typed = (event) => S.choose(ticket, { branch: event.target.value.replace(/\n/g, '') });
    const tidy = () => S.how(ticket).branch !== tidied(how.branch) && S.choose(ticket, { branch: tidied(how.branch) || null });
    const key = (event) => { if (event.key === 'Enter') event.preventDefault(); };
    return html`<div class="st-how">
      <textarea ref=${name} class=${`st-name mono${refused?.about === 'name' ? ' is-bad' : ''}`} rows="2" spellcheck="false" autocomplete="off" aria-label="Name of the new branch" value=${how.branch}
        aria-invalid=${refused?.about === 'name' ? 'true' : null} onInput=${typed} onBlur=${tidy} onKeyDown=${key}></textarea>
      ${refused?.about === 'name' ? html`<${Refused} refused=${refused} use=${use} />` : null}
      <div class="st-from"><span>from</span><${Base} ticket=${ticket} value=${how.base} /><span>in</span><${Where} ticket=${ticket} value=${how.where} worktrees=${offer.worktrees} /></div>
      ${refused && refused.about !== 'name' ? html`<${Refused} refused=${refused} use=${use} />` : null}
      ${how.where === 'clone' ? html`<p class="st-clone">Your clone leaves ${offer.cloneOn || 'the commit it’s on'} and switches to this branch.</p>` : null}</div>`;
  }
  const tidied = (name) => name.trim().replace(/\s+/g, '-');

  // The two ways that reach GitLab. Both wait while either is asked, so one press starts one thing.
  function Ways({ ticket, begin }) {
    const how = S.how(ticket);
    const way = (id, label, line, main) => html`<button type="button" class=${`st-way${main ? ' is-main' : ''}`} data-start=${id} data-handoff=${main ? '' : null} data-line=${line}
      aria-describedby=${`st-line-${id}`} aria-busy=${begin.busy ? 'true' : null} disabled=${begin.busy} onClick=${() => begin.run(id)}>
      ${begin.busy === id ? html`<span class="spinner"></span>` : html`<${Icon} name="globe" />`}<b>${label}</b><span id=${`st-line-${id}`} hidden>${line}</span></button>`;
    return html`${way('all', 'Hand it over', W.handLine(how), true)}${way('only', 'Only the branch and merge request', W.onlyLine(how))}`;
  }

  function New({ ticket, offer }) {
    const name = useRef(null);
    const begin = useAction((way, more) => S.begin(ticket, way, more));
    const last = useRef('all');
    const run = (way, more) => {
      last.current = way;
      return begin.run(way, more);
    };
    // What's refused about the start shows where to change it; anything else is said here.
    const other = begin.error && !begin.error.details?.about ? begin.error.message : null;
    return html`<div class="st-hero"><${Hand} size=${54} />
      <h2>${offer.merged ? 'Merged. Is there more to do?' : 'Let Gloop handle this one'}</h2>
      ${offer.repo ? html`<${How} ticket=${ticket} offer=${offer} name=${name} use=${() => run(last.current, { use: true })} />
        ${other ? html`<p class="st-refused" role="alert">${other}</p>` : null}
        <${Ways} ticket=${ticket} begin=${{ run, busy: begin.busy && last.current }} />` : html`<${NoClone} ticket=${ticket} />`}</div>`;
  }

  function Ready() {
    const hand = () => WB.sendToChat(T.HANDOFF).catch((error) => WB.quiet(error, 'handing the ticket over'));
    return html`<div class="st-hero is-ready"><${Hand} size=${54} /><h2>Ready when you are</h2>
      <${ActButton} class="st-way is-main" task=${hand} data-handoff data-line="Gloop does the ticket, and you review and commit."><b>Hand it over</b><//></div>`;
  }

  const Away = () => html`<div class="st-hero is-ready"><${Hand} size=${54} /><h2>It has a branch already</h2></div>`;

  function Welcome() {
    const ticket = WB.selectedTicket();
    T.selectedKey.value;
    const answer = useResource(ticket ? S.of(ticket) : null).data;
    if (!ticket) return null;
    const stage = S.stageOf(ticket);
    if (stage === 'new' && answer.offer) return html`<${New} ticket=${ticket} offer=${answer.offer} />`;
    if (stage === 'ready') return ['failed', 'halfway'].includes(answer.start?.phase) ? null : html`<${Ready} />`;
    return stage === 'away' ? html`<${Away} />` : null;
  }

  T.StartWelcome = Welcome;
})();
