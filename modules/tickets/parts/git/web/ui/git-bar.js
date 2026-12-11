// The Git screen's bar: the folder, the branch, the base, fetch or pull, and push; and under it what's going on or went wrong.

(() => {
  const { html, useState, Icon, Arm } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const MENUS = { folder: G.FolderMenu, branch: G.BranchMenu, base: G.BaseMenu };

  function Cell({ id, cell, icon, opens, on, press, look = '' }) {
    return html`<button type="button" class=${`tg-cell tg-cell-${id}${on ? ' on' : ''}${cell.lent ? ' is-lent' : ''}${cell.warn ? ' is-warn' : ''} ${look}`} disabled=${cell.off}
      data-cell=${id} title=${cell.why || cell.name} aria-expanded=${opens ? String(Boolean(on)) : null} aria-haspopup=${opens ? 'dialog' : null} aria-busy=${cell.spin ? 'true' : null} onClick=${press}>
      ${cell.spin ? html`<span class="spinner"></span>` : html`<${Icon} name=${icon} />`}<span><b>${cell.name}</b><small>${cell.line}</small></span>
      ${opens && !cell.off ? html`<span class="tg-down"><${Icon} name="chevron" /></span>` : null}</button>`;
  }

  // Fetch can turn into Pull under the pointer, and Push into a press others see: a press just after was meant for what was there.
  function Bar({ ticket, facts, busy, online }) {
    const [menu, setMenu] = useState(null); // { id, at: its button }
    const opener = (id) => ({ opens: true, on: menu?.id === id, press: (event) => { const at = event.currentTarget; setMenu(menu?.id === id ? null : { id, at }); } });
    const fetch = G.fetchCell(facts, busy || online);
    const push = G.pushCell(facts, busy || online);
    const fetchSettled = G.useSettled(fetch.act);
    const pushSettled = G.useSettled(`${facts.head} ${push.off}`);
    const Open = menu && MENUS[menu.id];
    return html`<div class="tg-bar">
        <${Cell} id="folder" icon="folder" cell=${G.folderCell(facts)} ...${opener('folder')} />
        <${Cell} id="branch" icon=${facts.merged ? 'git-merge' : 'branch'} cell=${G.branchCell(facts)} ...${opener('branch')} />
        ${facts.merged ? null : html`<${Cell} id="base" icon="git-merge" cell=${G.baseCell(facts, busy)} ...${opener('base')} />
          <${Cell} id="fetch" icon=${fetch.act === 'pull' ? 'git-pull' : 'refresh'} cell=${fetch} press=${fetchSettled(() => G.do(ticket, fetch.act))} />
          <${Cell} id="push" icon="globe" cell=${push} look=${push.off ? '' : 'is-public'} press=${pushSettled(() => G.do(ticket, 'push', { commit: facts.head }))} />`}
      </div>
      ${Open ? html`<${Open} key=${menu.id} ticket=${ticket} facts=${facts} busy=${busy} online=${online} at=${menu.at} close=${() => setMenu(null)} />` : null}`;
  }

  // Under the bar

  const Row = ({ icon, tone = 'warn', children, acts, ...rest }) => html`<div class=${`tg-banner is-${tone}`} ...${rest}>${icon ? html`<${Icon} name=${icon} />` : html`<span class="spinner"></span>`}
    <span class="tg-grow">${children}</span>${acts}</div>`;

  const inCode = (ticket) => html`<button type="button" class="button" onClick=${() => G.openIn(ticket, 'vscode')}>Open in VS Code</button>`;

  function Operation({ ticket, facts, busy }) {
    const { kind, ours, unresolved } = facts.operation;
    if (ours) {
      return html`<${Row} icon="git-pull" acts=${html`<button type="button" class="button" disabled=${Boolean(busy || facts.off.putBack)} title=${facts.off.putBack} onClick=${() => G.do(ticket, 'putBack')}>Put it back</button>`}>
        <b>A pull was cut off halfway.</b> Putting it back leaves your branch and files as they were before it.<//>`;
    }
    if (kind === 'merge') return html`<${Merging} ticket=${ticket} facts=${facts} busy=${busy} />`;
    return html`<${Row} icon="git-merge" acts=${inCode(ticket)}>
      <b>${unresolved ? `${G.plural(unresolved, 'file')} ${unresolved === 1 ? 'has' : 'have'} conflicts.` : `A ${kind} is going on here.`}</b> Finish the ${kind} in VS Code or Terminal.<//>`;
  }

  // A merge going on, by Workbench or by hand: what's left to resolve, the hand-over and Abort merge (which asks).
  function Merging({ ticket, facts, busy }) {
    const left = facts.merging?.unresolved || 0;
    const target = facts.target;
    const abortOff = busy ? 'One moment' : facts.off.abort;
    const abort = html`<button type="button" class="button" data-act="abort" disabled=${Boolean(abortOff)} title=${abortOff} onClick=${(event) => G.askAbort(ticket, facts, event.currentTarget)}>Abort merge</button>`;
    if (facts.working) {
      return html`<${Row} tone="busy" acts=${abort}><b>Claude is ${left ? 'resolving the conflicts' : 'working here'}.</b> Follow it in the chat.<//>`;
    }
    if (!left) {
      return html`<${Row} icon="check" tone="ok" acts=${abort}><b>${facts.merging?.files.length ? 'All conflicts are resolved.' : `Merging ${target}.`}</b> Look them over, then commit the merge.<//>`;
    }
    const hand = html`<${Arm} job="fix" about="the conflicts" line="Resolves the conflicts on this Mac, keeping what both sides meant, and asks when it isn't clear. You commit the merge."
      disabled=${Boolean(busy || facts.off.useVersion)} task=${() => G.hand(ticket, 'merge')} />`;
    return html`<${Row} icon="git-warn" acts=${html`${hand}${abort}`}><b>${G.plural(left, 'file')} ${left === 1 ? 'conflicts' : 'conflict'} with ${target}.</b> Resolve ${left === 1 ? 'it' : 'them'}, then commit the merge.<//>`;
  }

  function Place({ ticket, facts, busy }) {
    if (!facts.place && !facts.merged) {
      const why = facts.off.open;
      return html`<${Row} icon="folder" acts=${html`<button type="button" class="button" disabled=${Boolean(busy || why)} title=${why} onClick=${() => G.do(ticket, 'open')}>Open a worktree</button>`}>
        <b>${facts.gone ? 'Its folder is gone.' : "The branch isn't checked out."}</b> Its commits are safe. A worktree gives it a folder again.<//>`;
    }
    if (!facts.lent || facts.merged) return null;
    const why = facts.off.handBack;
    return html`<${Row} icon="folder" data-banner="lent" acts=${html`<button type="button" class="button" disabled=${Boolean(busy || why)} title=${why} onClick=${() => G.do(ticket, 'handBack')}>Hand it back</button>`}>
      <b>This branch is in your clone.</b> You and Claude work there until you hand it back. Then the clone returns to ${facts.back}.<//>`;
  }

  // The commit's own problems show in its box.
  function Problem({ ticket, facts, busy }) {
    const key = WB.ticketKey(ticket);
    const problem = G.problem(key);
    if (!problem || ['commit', 'commitPush'].includes(problem.act)) return null;
    const pull = problem.details?.kind === 'pullConflicts';
    const undo = problem.details?.kind === 'named' && problem.details.undo && facts.undoable;
    const acts = html`${pull ? html`<${Arm} job="fix" about="the commits that conflict" line="Puts your commits on top of GitLab's and resolves the conflicts, on this Mac" disabled=${Boolean(busy || facts.working)}
        task=${() => G.hand(ticket, 'pull')} />` : null}
      ${undo ? html`<button type="button" class="button" disabled=${Boolean(busy || facts.off.undoCommit)} title=${facts.off.undoCommit} onClick=${() => { G.clearProblem(key); G.undoCommit(ticket); }}>Undo commit</button>` : null}
      <button type="button" class="icon-button" title="Close" aria-label="Close" onClick=${() => G.clearProblem(key)}><${Icon} name="x" /></button>`;
    return html`<${Row} icon="question" tone="bad" role="alert" data-problem=${problem.act} acts=${acts}>${problem.committed ? html`<b>Committed on this Mac, but not pushed.</b> ` : null}${problem.message}
      ${problem.details?.output ? html`<pre class="tg-output">${problem.details.output}</pre>` : null}<//>`;
  }

  const Banners = (props) => {
    const { facts } = props;
    return html`<div class="tg-banners"><${Problem} ...${props} />${facts.operation ? html`<${Operation} ...${props} />` : html`<${Place} ...${props} />`}
      ${facts.handed ? html`<${Row} tone="busy"><b>Claude is committing and pushing.</b> Follow it in the chat.<//>` : null}</div>`;
  };

  Object.assign(G, { Bar, Banners });
})();
