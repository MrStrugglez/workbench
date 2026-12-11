// The merge box: what stands between the branch and its target, a line each with what can be done about it, and the merge at its end
// (docs/ticket-revamp/specs/merge-request.md). The heading, the lines and the count are the server's. What the buttons do is in state/mr-*.js.

(() => {
  const { html, useEffect, useResource, useState, Ago, Arm, Chips, Icon, GitLabLink, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const W = M.words;
  const { Face } = T.text;
  const LOOKS = { ok: 'check', bad: 'x', warn: 'mr-warn', muted: 'mr-clock', run: 'mr-clock', private: 'lock', public: 'globe', talk: 'chat', merge: 'mr-merge' };
  const HEADS = { merged: 'merge', closed: 'bad', empty: 'muted', ask: 'public', checking: 'run', blocked: 'warn', waiting: 'muted', pipeline: 'run', left: 'warn', ready: 'ok' };
  const toGit = () => T.frame.show('git');

  const Row = ({ look, tone = look, title, note, chips, children, below, head, id }) => html`<div class=${`mq-row is-${tone}${head ? ' is-head' : ''}`} data-row=${id}>
    <span class="mq-mark"><${Icon} name=${LOOKS[look]} /></span>
    <div class="mq-says"><div class="mq-title"><span>${title}</span>${chips}</div>${note ? html`<div class="mq-note">${note}</div>` : null}</div>
    ${children ? html`<div class="mq-acts">${children}</div>` : null}${below}</div>`;
  const OpenGit = () => !T.frame.can('git') ? null : html`<button type="button" class="button" onClick=${toGit}>Open Git</button>`;

  // A job for Claude; while he works on the ticket, the way to the chat.
  function Fix({ sheet, ...rest }) {
    if (T.chatLook(sheet.key) !== 'working') return html`<${Arm} job="fix" ...${rest} />`;
    return html`<button type="button" class="button mq-on-it" title="Follow it in the chat" onClick=${() => WB.openChat({ key: sheet.key })}><${T.GloopDot} />Claude is on it</button>`;
  }

  // The lines

  function Pipeline({ sheet, page, line }) {
    const branch = useResource(WB.pipelines?.branch(page.project, page.sourceBranch, page.iid) || null);
    const jobs = (branch?.data?.shown?.stages || []).flatMap((stage) => stage.jobs);
    const failed = line.tone === 'bad' || line.tone === 'warn' ? jobs.find((job) => job.status === 'failed' && !job.allowFailure && !job.bridge) : null;
    const note = [failed && html`<code>${failed.name}</code> failed`, line.note].filter(Boolean);
    const chips = page.stages.length > 1 ? html`<${Chips} label="Pipeline" items=${W.stages(page.stages)} />` : null;
    return html`<${Row} id="pipeline" look=${line.tone === 'warn' ? 'bad' : line.tone} tone=${line.tone} title=${line.text} chips=${chips} note=${note.length ? note.map((each, n) => html`${n ? ', ' : ''}${each}`) : null}>
      ${failed && WB.pipelineGraph?.askClaude ? html`<${Fix} sheet=${sheet} about=${`${failed.name} failed`} line="Finds out why it failed and changes the code on this Mac. You commit it." task=${() => WB.pipelineGraph?.askClaude({ project: page.project, id: failed.id, what: 'job' })} />` : null}
      ${failed && WB.pipelines?.ticket ? html`<button type="button" class="button" onClick=${() => WB.pipelines?.ticket.openLog({ project: page.project, job: failed })}>Log</button>`
        : WB.pipelines?.branch ? html`<button type="button" class="link-button" onClick=${() => T.frame.show('pipelines')}>See the pipeline</button>` : null}<//>`;
  }

  function Approvals({ sheet, page, line, off }) {
    const again = page.reviews.filter((one) => one.changes);
    const why = again.map((one) => W.notAgain(one, page.work)).find(Boolean);
    const isArmed = M.useArmed(why || 'ready');  // it turns on by itself once the thread is settled
    const ask = again.map((one) => html`<${PublicButton} key=${one.username} class="is-outlined" busy="Asking…" disabled=${off || Boolean(why) || !isArmed} title=${why} task=${() => sheet.askAgain(one)}>Ask ${one.short} again<//>`);
    return html`<${Row} id="approvals" look=${line.tone} title=${line.text} note=${[line.note, why].filter(Boolean).join('. ')}
      chips=${page.approvals?.required > 1 ? html`<${Chips} label="Approvals" items=${W.approvals(page)} />` : null}>${ask.length ? ask : null}<//>`;
  }

  function Threads({ sheet, page, line, answer }) {
    const open = page.talk.filter((entry) => entry.kind === 'thread' && !entry.resolved);
    const one = (entry) => {
      const { who, text } = entry.notes[0];
      const hasAnswer = entry.notes[entry.notes.length - 1].mine && !entry.notes[0].mine;
      return html`<div class="mq-thread" key=${entry.id} data-open-thread=${entry.id}><${Face} name=${who} /><span class="mq-line" title=${text}><b>${who.split(' ')[0]}</b> ${hasAnswer ? 'has your answer. Resolve it when it’s settled.' : text}</span>
        ${WB.reviewPage?.desk ? html`<${Fix} sheet=${sheet} about=${`${who}’s comment`} line="Changes the code, or tells you why not. Only you see the answer: nothing goes to GitLab." task=${() => sheet.hand(entry)} />` : null}
        <button type="button" class="button" onClick=${() => answer(entry.id)}>Answer</button></div>`;
    };
    return html`<${Row} id="threads" look="talk" tone=${line.tone} title=${line.text} note=${line.note} below=${html`<div class="mq-threads">${open.map(one)}</div>`} />`;
  }

  function Conflict({ sheet, page, ticket, ws, line }) {
    const health = useResource(ws.repo ? T.branchHealthOf(ticket) : null);
    const { targetBranch: target, sourceBranch: branch } = page;
    const files = health?.data?.conflicts;
    const known = files?.length ? health.data : { target, targetRef: `origin/${target}`, head: branch };
    return html`<${Row} id="conflict" look="bad" title=${line.text} note=${files?.length ? `${W.plural(files.length, 'file')} changed on both sides` : null}>
      ${ws.folder ? html`<${Fix} sheet=${sheet} about="the conflicts" line=${`Puts the request in the chat’s box, for you to send: Claude merges ${target} in and resolves the conflicts on this Mac.`} task=${async () => T.fillChat(T.bringInRequest(known))} />` : null}<${OpenGit} /><//>`;
  }

  function Draft({ sheet, line, off }) {
    return html`<${Row} id="draft_status" look="warn" title=${line.text}><${PublicButton} class="is-outlined" busy="Saving…" disabled=${off} task=${sheet.ready} data-mr="ready">Mark as ready<//><//>`;
  }

  function Line(props) {
    const { line, page } = props;
    const Known = { pipeline: Pipeline, approvals: Approvals, threads: Threads, conflict: Conflict, draft_status: Draft }[line.id];
    if (Known) return html`<${Known} ...${props} />`;
    if (line.id === 'fine') return html`<${Row} id="fine" look="ok" title=${html`<span class="is-plain">${line.text}</span>`} />`;
    return html`<${Row} id=${line.id} look=${line.tone} title=${line.text}>${line.id === 'need_rebase' ? html`<${OpenGit} />` : html`<${GitLabLink} href=${page.webUrl} name=${`!${page.iid}`} />`}<//>`;
  }

  function Work({ page, isReady }) {
    const { files, commits } = page.work;
    if (!files && !commits) return null;
    return html`<${Row} id="work" look="private" tone="warn" title=${`Not in it yet: ${W.workIn(page.work)}`} note=${isReady ? 'Merging now would leave this behind, on this Mac only.' : 'Nobody but you can see this until you push.'}><${OpenGit} /><//>`;
  }

  // Heads

  function AskReview({ sheet, page, off }) {
    const people = useResource(sheet.choices('reviewers'));
    const [all, setAll] = useState(false);
    const others = (people.data || []).filter((one) => one.id !== page.me);
    const picked = sheet.picked.value;
    const shown = all ? others : [...others.slice(0, M.FEW), ...picked.filter((one) => !others.slice(0, M.FEW).some((each) => each.id === one.id))];
    const column = sheet.columnFor('review');
    const card = column ? `, card to ${column}` : '';
    const trouble = sheet.trouble.value.assign;
    const work = W.workIn(page.work);
    return html`<div class="mq-row is-head is-public" data-row="ask"><span class="mq-mark"><${Icon} name="globe" /></span><div class="mq-full">
      <div class="mq-title">${page.box.heading.text}</div><div class="mq-note">GitLab tells who you assign, and #${sheet.ids.iid} becomes In review.</div>
      <div class="mq-people" role="group" aria-label="Reviewers">${shown.map((one) => html`<button type="button" key=${one.id} class="mq-person" aria-pressed=${picked.some((each) => each.id === one.id) ? 'true' : 'false'} disabled=${sheet.doing.value.assign}
          onClick=${() => sheet.pick(one)}><${Face} name=${one.name} />${one.name}</button>`)}
        ${others.length > shown.length ? html`<button type="button" class="link-button" onClick=${() => setAll(true)}>${others.length - shown.length} more</button>` : null}
        ${people.status === 'failed' && !people.data ? html`<span class="mq-note">Couldn’t read who’s on the project. <button type="button" class="link-button" onClick=${() => M.quietly(people.reload?.() || sheet.choices('reviewers').reload({ show: true }), 'asking who can review')}>Try again</button></span>` : null}</div>
      <div class="mq-do"><${PublicButton} task=${sheet.assign} act=${`mr assign ${sheet.key}`} busy="Assigning…" disabled=${off || !picked.length} data-mr="assign">${picked.length ? `Assign ${W.shorts(picked, others)}` : 'Assign a reviewer'}${card}<//>
        ${work ? html`<span class="mq-warns">They won’t see your ${work}.</span>` : null}</div>
      ${trouble ? html`<div class="error-text small" role="alert">${trouble}</div>` : null}</div></div>`;
  }

  function Head({ page }) {
    const { kind, text } = page.box.heading;
    const { work } = page;
    const note = { empty: 'The first push fills it. Assign a reviewer when there is something to read.', checking: 'It says what blocks the merge in a moment.' }[kind];
    return html`<${Row} head look=${HEADS[kind]} title=${text} note=${note} id="head">${kind === 'empty' && (work.files || work.commits) ? html`<${OpenGit} />` : null}<//>`;
  }

  function MergedHead({ page }) {
    const by = page.mergedBy ? `By ${page.mergedBy}` : '';
    const as = page.commit ? html`, ${page.squashed ? 'squashed ' : ''}as <code>${page.commit.slice(0, 8)}</code>` : '';
    return html`<${Row} head look="merge" id="head" title=${html`${page.box.heading.text} <${Ago} at=${page.mergedAt} />`} note=${html`${by}${as}.${page.branchExists === false ? ' The branch is deleted on GitLab.' : ''}`} />`;
  }

  // What came of the last press, and the card that didn't go along
  function Told({ sheet, page }) {
    const isArmed = M.useArmed(sheet.cardLeft.value);
    const told = sheet.told.value || (W.wasStopped(page) ? { tone: 'warn', text: 'It no longer merges by itself: there’s a new commit' } : null);
    const card = sheet.cardLeft.value;
    return html`${told ? html`<div class=${`mq-told is-${told.tone}`} role=${told.tone === 'busy' ? 'status' : 'alert'}>${told.tone === 'busy' ? html`<span class="spinner"></span>` : null}<span>${told.text}</span>
        ${sheet.told.value && told.tone !== 'busy' ? html`<button type="button" class="tt-quiet" aria-label="Hide this" onClick=${() => { sheet.told.value = null; }}><${Icon} name="x" /></button>` : null}</div>` : null}
      ${card ? html`<div class="mq-told is-warn" role="alert"><span>${card.text}</span><${PublicButton} class="is-outlined" busy="Moving…" disabled=${sheet.unreached.value || !isArmed} task=${sheet.moveCard} data-mr="move-card">Move the card<//></div>` : null}`;
  }

  function Box({ sheet, page, ticket, ws, answer }) {
    const off = sheet.unreached.value;
    const { kind } = page.box.heading;
    const isReady = ['ready', 'left', 'pipeline'].includes(kind);
    useEffect(() => { if (ws.repo && page.box.lines.some((line) => line.id === 'conflict')) M.quietly(T.branchHealthOf(ticket).load(), "checking the ticket's branch"); }, [page.sha]);
    if (kind === 'merged') return html`<section class="mq-box" aria-label="Merge"><${MergedHead} page=${page} /><${Told} sheet=${sheet} page=${page} /><${M.Done} sheet=${sheet} page=${page} ticket=${ticket} /></section>`;
    return html`<section class="mq-box" aria-label="Merge">
      ${kind === 'ask' ? html`<${AskReview} sheet=${sheet} page=${page} off=${off} />` : html`<${Head} page=${page} />`}
      <${Told} sheet=${sheet} page=${page} />
      ${isReady ? html`<${Work} page=${page} isReady />` : null}
      ${page.box.lines.map((line) => html`<${Line} key=${line.id} line=${line} sheet=${sheet} page=${page} ticket=${ticket} ws=${ws} off=${off} answer=${answer} />`)}
      ${isReady || kind === 'empty' ? null : html`<${Work} page=${page} />`}
      <${M.Merge} sheet=${sheet} page=${page} off=${off} /></section>`;
  }

  Object.assign(M, { Box, Row, OpenGit, FEW: 6 });
})();
