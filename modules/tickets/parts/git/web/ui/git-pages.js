// What's on the right when no file is chosen: all committed, merged (with cleaning up), or no branch yet.

(() => {
  const { html, Ago, GitLabLink, Icon, PublicButton, useResource } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const { plural } = G;

  const Card = ({ title, line, children }) => html`<div class="tg-card"><div class="tg-grow"><b>${title}</b><small>${line}</small></div>${children}</div>`;
  const MergeRequest = ({ mr }) => (mr ? html`<${Card} title=${`Merge request !${mr.iid}`} line="Its reviewers, checks and merging have their own screen.">
    <button type="button" class="button" onClick=${() => T.frame.show('merge-request')}>See it</button><//>` : null);

  const Code = ({ ticket, facts }) => (facts.folder ? html`<${Card} title="Open the code" line=${G.short(facts.folder)}>
    <button type="button" class="button" onClick=${() => G.openIn(ticket, 'vscode')}>Open in VS Code</button><//>` : null);

  function heading(facts) {
    if (!facts.folder && !facts.local) return ['On GitLab only', 'The branch is on GitLab. Open a worktree to work on it here.'];
    if (facts.toPush) return ['Everything is committed', `${plural(facts.toPush, 'commit')} ${facts.toPush === 1 ? 'is' : 'are'} only on this Mac.`];
    if (!facts.onGitLab) return ['Nothing has changed yet', 'There are no commits yet. The branch is only on this Mac.'];
    if (!facts.allPushed && facts.local) return ['Everything is committed', `GitLab's copy of the branch doesn't have the commits of ${facts.target} it has here.`];
    const id = facts.head?.slice(0, 7);
    return ['Everything is committed and pushed', html`GitLab has your latest commit, <code>${id}</code>.`];
  }

  // The Push card comes last, and a press on it just after anything here changed does nothing: cards come and go above it, and a commit
  // made elsewhere turns it on.
  function Clean({ ticket, facts, busy, online }) {
    const [title, line] = heading(facts);
    const { conflicts, target } = facts;
    const openBase = () => document.querySelector('.tg [data-cell=base]')?.click();
    const pushOff = busy || online ? 'One moment' : facts.off.push;
    const settled = G.useSettled(`${facts.head} ${facts.toPush} ${facts.behind} ${Boolean(pushOff)}`);
    return html`<div class="tg-scroll tg-whole"><div class="tg-page"><h1>${title}</h1><p>${line}</p>
      ${facts.behind ? html`<${Card} title=${`${target} has ${plural(facts.behind, 'new commit')}`} line=${conflicts?.length ? `${plural(conflicts.length, 'file')} will conflict.` : conflicts ? 'They merge without conflicts.' : facts.off.merge}>
        <button type="button" class="button" disabled=${Boolean(busy || facts.operation)} onClick=${openBase}>Merge ${target}</button><//>` : null}
      ${facts.toPush || (facts.onGitLab && !facts.allPushed && facts.local) ? html`<${Card} title=${facts.toPush ? `Push ${plural(facts.toPush, 'commit')}` : 'Push the branch'} line="Everyone on the project sees them.">
        <${PublicButton} disabled=${Boolean(pushOff)} title=${pushOff} task=${settled(() => G.do(ticket, 'push', { commit: facts.head }))}>Push to GitLab<//><//>` : null}
      <${MergeRequest} mr=${facts.mr} />
      <${Code} ticket=${ticket} facts=${facts} /></div></div>`;
  }

  // Rule 15: the branch goes only when it's proven merged, so the card says which.
  function CleanUp({ ticket, facts, busy }) {
    const cleaning = facts.cleanUp;
    if (!cleaning) {
      const gone = facts.deleted;
      return gone ? html`<${Card} title="Cleaned up" line=${`The local branch ${gone.branch} was deleted. A copy of it is kept.`}>
        <button type="button" class="button" disabled=${Boolean(busy)} onClick=${() => G.bringBack(ticket, gone.id)}>Bring it back</button><//>` : null;
    }
    const what = cleaning.worktree ? cleaning.delete ? 'Removes the worktree and the local branch. Everything in them was merged.' : `Removes the worktree. ${cleaning.stays || ''}`
      : cleaning.delete ? 'Deletes the local branch. Everything in it was merged.' : cleaning.stays;
    const off = busy ? 'One moment' : facts.off.cleanUp;
    if (!cleaning.worktree && !cleaning.delete) return null;
    return html`<${Card} title="Clean up this Mac" line=${what}>
      <button type="button" class=${`button${off ? '' : ' primary'}`} data-act="clean-up" disabled=${Boolean(off)} title=${off} onClick=${(event) => G.askCleanUp(ticket, facts, event.currentTarget)}>Clean up…</button><//>`;
  }

  function Merged({ ticket, facts, busy }) {
    const known = useResource(G.merged(ticket)).data;
    const by = known?.you ? 'You merged' : known?.by ? `${known.by} merged` : null;
    const at = known?.at || facts.merged.mergedAt;
    return html`<div class="tg-scroll tg-whole"><div class="tg-page"><h1 class="tg-row"><span class="tg-public"><${Icon} name="git-merge" /></span><span class="tg-grow">Merged into ${facts.target}</span>
        ${known?.commit ? html`<${GitLabLink} href=${G.commitUrl(ticket, known.commit)} name=${known.commit.slice(0, 7)} />` : null}</h1>
      <p>${by ? `${by} !${facts.merged.iid}` : `!${facts.merged.iid} was merged`}${at ? html` <${Ago} at=${at} />` : null}. ${known?.squashed ? `Its commits became one on ${facts.target}, and nothing is left to push.` : 'Nothing is left to push.'}</p>
      <${CleanUp} ticket=${ticket} facts=${facts} busy=${busy} />
      <${MergeRequest} mr=${facts.merged} />
      <${Code} ticket=${ticket} facts=${facts} /></div></div>`;
  }

  function NoBranch({ close }) {
    const toStart = () => {
      close();
      WB.togglePanel('chat', false);
      WB.$('chat-input').focus();
    };
    return html`<div class="tg-page tg-centred"><h1>No branch yet</h1><p>Starting the ticket makes its branch and worktree.</p><button type="button" class="button primary" onClick=${toStart}>Go to the ways to start</button></div>`;
  }

  Object.assign(G, { Clean, Merged, NoBranch });
})();
