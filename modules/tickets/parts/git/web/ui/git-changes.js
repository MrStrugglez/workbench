// The Changes side of the Git screen: the files with their boxes (each can be discarded), the stashes, and under them the commit you're writing,
// with Undo commit while the last one isn't pushed.

(() => {
  const { html, useEffect, useRef, useState, Arm, Icon, Empty } = WB.ui;
  const G = WB.tickets.git;
  if (!G) return;
  const { plural, nameOf, folderOf } = G;
  const LETTERS = { A: 'New', M: 'Changed', D: 'Deleted', R: 'Renamed' };

  function Box({ label, checked, some, press, off }) {
    const box = useRef(null);
    useEffect(() => { box.current.indeterminate = Boolean(some); });
    return html`<input ref=${box} type="checkbox" class="tg-box" aria-label=${label} checked=${checked} disabled=${off} onChange=${press} />`;
  }

  function FileRow({ file, on, checked, choose, tick, discard }) {
    return html`<div class=${`tg-file${on ? ' on' : ''}`} data-file=${file.path}>
      <${Box} label=${`Commit ${file.path}`} checked=${checked} press=${tick} />
      <button type="button" class="tg-file-go" aria-current=${on ? 'true' : null} title=${file.path} onClick=${choose}><b>${nameOf(file.path)}</b><small><bdi>${folderOf(file.path) || ' '}</bdi></small></button>
      ${discard ? html`<button type="button" class="icon-button tg-row-discard" title=${discard.off || 'Discard changes…'} aria-label=${`Discard changes in ${nameOf(file.path)}`} disabled=${Boolean(discard.off)}
        onClick=${discard.press}><${Icon} name="git-undo" /></button>` : null}
      <b class=${`tg-status is-${file.status}`} title=${LETTERS[file.status]} aria-label=${LETTERS[file.status]}>${file.status}</b></div>`;
  }

  // Stashed files of this branch, under the list: each restores by itself.
  function Stashes({ ticket, facts, busy }) {
    const off = busy ? 'One moment' : facts.off.unstash;
    return facts.stashes.map((stash) => html`<div class="tg-stash" key=${stash.id} data-stash=${stash.id}>
      <span class="tg-grow" title=${stash.files.join('\n')}>${plural(stash.files.length, 'file')} stashed <${WB.ui.Ago} at=${stash.at} /></span>
      <button type="button" class="link-button" disabled=${Boolean(off)} title=${off || `Puts back ${G.named(stash.files)}`} onClick=${() => G.unstash(ticket, stash.id)}>Restore</button></div>`);
  }

  function Files({ ticket, facts, busy, chosen, choose }) {
    const { out } = G.writing(WB.ticketKey(ticket));
    const [menuAt, setMenuAt] = useState(null);
    const { files, nested } = facts;
    const ticked = G.ticked(files, out.value);
    const all = ticked.length === files.length;
    const discardOff = busy ? 'One moment' : facts.off.discard;
    const discard = (file) => ({ off: discardOff, press: (event) => G.askDiscard(ticket, file, event.currentTarget) });
    const more = facts.folder ? html`<button type="button" class=${`icon-button${menuAt ? ' on' : ''}`} title="Stash, discard or restore" aria-label="Stash, discard or restore"
      aria-expanded=${String(Boolean(menuAt))} aria-haspopup="dialog" data-cell="more" onClick=${(event) => setMenuAt(menuAt ? null : event.currentTarget)}><${Icon} name="more" /></button>` : null;
    return html`<div class="tg-scroll tg-files" role="group" aria-label="Changed files">
        ${files.length || more ? html`<div class="tg-list-head">
          ${files.length ? html`<${Box} label="Commit every file" checked=${all} some=${ticked.length && !all} press=${() => { out.value = G.allOrNone(files, out.peek()); }} />
            <span class="tg-grow">${all ? plural(files.length, 'changed file') : `${ticked.length} of ${plural(files.length, 'file')} to commit`}</span>` : html`<span class="tg-grow">No uncommitted changes</span>`}${more}</div>` : null}
        ${files.map((file) => html`<${FileRow} key=${file.path} file=${file} on=${file === chosen} checked=${ticked.includes(file)} choose=${() => choose(file.path)}
          tick=${() => { out.value = G.toggled(files, out.peek(), file.path); }} discard=${discard(file)} />`)}
        ${files.length || !facts.folder ? null : html`<${Empty} text="No uncommitted changes" />`}
        ${facts.folder ? null : html`<${Empty} text="The branch isn't checked out, so there are no files." />`}
        <${Stashes} ticket=${ticket} facts=${facts} busy=${busy} />
        ${nested.map((folder) => html`<p class="tg-note" key=${folder}><code>${folder}</code> is a git repository of its own, so it isn't part of this commit.</p>`)}</div>
      ${menuAt ? html`<${G.MoreMenu} ticket=${ticket} facts=${facts} busy=${busy} at=${menuAt} close=${() => setMenuAt(null)} />` : null}`;
  }

  function CommitProblem({ ticket }) {
    const key = WB.ticketKey(ticket);
    const problem = G.problem(key);
    if (!problem || !['commit', 'commitPush'].includes(problem.act)) return null;
    return html`<div class="tg-problem" role="alert"><div class="tg-row"><span class="tg-grow">${problem.message}</span><button type="button" class="icon-button" title="Close" aria-label="Close"
      onClick=${() => G.clearProblem(key)}><${Icon} name="x" /></button></div>${problem.details?.output ? html`<pre class="tg-output">${problem.details.output}</pre>` : null}</div>`;
  }

  // The focus goes back to the message only if nothing else took it while the press was going on.
  const stillHere = (from) => [from, document.body, null].includes(document.activeElement);

  // It grows upwards, so its buttons stay where they are while lines come and go above them.
  function CommitBox({ ticket, facts, busy, online }) {
    const key = WB.ticketKey(ticket);
    const { message, text, out } = G.writing(key);
    const field = useRef(null);
    const ticked = G.ticked(facts.files, out.value);
    const drafting = G.drafting(key);
    const why = (push) => G.whyNot(facts, message.value, ticked, busy, push, online);
    const commit = async (push) => {
      const from = document.activeElement;
      if (await G.commitNow(ticket, push) && stillHere(from)) field.current?.focus();
    };
    const draft = async () => {
      const from = document.activeElement;
      if (await G.draft(ticket) && stillHere(from)) field.current?.focus();
    };
    const handOff = busy || online ? 'One moment' : facts.off.handCommit;
    // What you type or tick doesn't count: only what changes by itself.
    const settled = G.useSettled(`${facts.head} ${facts.files.length > 0} ${facts.off.commitPush} ${Boolean(handOff)}`);
    const undoOff = busy ? 'One moment' : facts.off.undoCommit;
    const undoSettled = G.useSettled(`${facts.head} ${Boolean(undoOff)}`);
    const undo = !facts.undoable ? null
      : html`<button type="button" class="link-button" data-act="undo-commit" disabled=${Boolean(undoOff)} title=${undoOff || 'Takes the commit back. Its changes stay in your files.'}
          onClick=${undoSettled(() => G.undoCommit(ticket))}>Undo commit</button>`;
    const last = facts.toPush && facts.last && facts.last.id !== facts.base ? html`<p class="tg-last"><span class="tg-grow" title=${facts.last.subject}>Not pushed: ${facts.last.subject}</span>${undo}</p>` : null;
    if (!facts.files.length && !message.value && !text.value) return last ? html`<div class="tg-commit is-bare">${last}</div>` : null;
    return html`<div class="tg-commit">
      ${last}<${CommitProblem} ticket=${ticket} />
      ${facts.working && !facts.handed ? html`<p class="tg-small">Claude is working. This commits the files as you see them.</p>` : null}
      <div class="tg-message"><input type="text" ref=${field} data-focus="message" aria-label="Commit message" placeholder="Commit message" value=${message.value} onInput=${(event) => { message.value = event.target.value; }} />
        <${Arm} quiet job="draft" about="a commit message" line="Writes a message for the ticked files" size=${20} disabled=${!ticked.length || drafting} task=${draft} /></div>
      <textarea rows="2" aria-label="Description" placeholder="Description, if it needs one" value=${text.value} onInput=${(event) => { text.value = event.target.value; }}></textarea>
      <div class="tg-two"><button type="button" class="button" data-act="commit" disabled=${Boolean(why(false))} title=${why(false) || '⌘↩'} onClick=${() => commit(false)}>${busy === 'commit' ? 'Committing…' : `Commit ${plural(ticked.length, 'file')}`}</button>
        <button type="button" class="button public" data-act="commit-push" disabled=${Boolean(why(true))} title=${why(true) || '⇧⌘↩. Everyone on the project sees what you push'} onClick=${settled(() => commit(true))}><${Icon} name="globe" />
          <span>${busy === 'commitPush' ? 'Pushing…' : `Commit, push ${plural(facts.toPush + 1, 'commit')}`}</span></button></div>
      ${facts.files.length ? html`<span class="tg-hand" title=${handOff}><${Arm} job="push" about="all uncommitted work" line="Claude commits all the uncommitted work in sensible commits, then pushes it to GitLab" disabled=${Boolean(handOff)} size=${22}
        task=${settled(() => G.hand(ticket, 'commit'))}>Commit and push <${Icon} name="globe" /> <small>Public</small><//></span>` : null}
    </div>`;
  }

  Object.assign(G, { Files, CommitBox });
})();
