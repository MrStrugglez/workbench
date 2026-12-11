// The Changes side while a merge goes on: its conflicted files, how far resolving them is, and under them the merge's message and Commit merge.

(() => {
  const { html, useRef, Chips } = WB.ui;
  const G = WB.tickets.git;
  if (!G) return;
  const { plural, nameOf, folderOf } = G;

  const stateOf = (file) => {
    if (file.resolved) return { words: 'Resolved', tone: 'tg-ok' };
    if (file.kind === 'text') return { words: plural(file.count || 1, 'conflict'), tone: 'tg-warn' };
    return { words: 'Choose a version', tone: 'tg-warn' };
  };

  function Row({ file, on, choose }) {
    const { words, tone } = stateOf(file);
    return html`<div class=${`tg-file is-conflict${on ? ' on' : ''}`} data-file=${file.path}>
      <button type="button" class="tg-file-go" aria-current=${on ? 'true' : null} title=${file.path} onClick=${choose}><b>${nameOf(file.path)}</b><small><bdi>${folderOf(file.path) || ' '}</bdi></small></button>
      <span class=${`tg-conflict-state ${tone}`}>${words}</span></div>`;
  }

  function Conflicts({ facts, chosen, choose }) {
    const { files, clean, own } = facts.merging;
    const done = files.filter((file) => file.resolved).length;
    const items = files.map((file) => ({ name: nameOf(file.path), state: file.resolved ? 'done' : 'wait', says: stateOf(file).words.toLowerCase() }));
    return html`<div class="tg-scroll tg-files" role="group" aria-label="Conflicted files">
      <div class="tg-list-head"><span class="tg-grow">Conflicts</span>${files.length > 1 ? html`<${Chips} items=${items} label="Conflicts" />` : null}
        <span class="tg-done-count">${done} of ${files.length} resolved</span></div>
      ${files.map((file) => html`<${Row} key=${file.path} file=${file} on=${file.path === chosen?.path} choose=${() => choose(file.path)} />`)}
      ${clean ? html`<p class="tg-list-foot">${plural(clean, 'other file')} merged cleanly</p>` : null}
      ${own.length ? html`<p class="tg-note">Your ${plural(own.length, 'uncommitted file')} ${own.length === 1 ? "isn't" : "aren't"} part of the merge. ${own.length === 1 ? 'It stays' : 'They stay'} as ${own.length === 1 ? 'it is' : 'they are'}.</p>` : null}</div>`;
  }

  // The merge's message, and Commit merge (⌘↩). The button says what's left; it ignores a press just after it turned on by itself.
  function MergeBox({ ticket, facts, busy }) {
    const key = WB.ticketKey(ticket);
    const words = G.mergeWords(key);
    const field = useRef(null);
    const left = facts.merging.unresolved;
    const why = busy ? 'One moment' : facts.off.commitMerge;
    const settled = G.useSettled(`${facts.head} ${left} ${Boolean(why)}`);
    const shown = words.value ?? facts.merging.message; // null: not written in; '' is a message emptied by you
    const commit = settled(() => G.commitMerge(ticket));
    return html`<div class="tg-commit is-merge">
      <div class="tg-message"><input type="text" ref=${field} data-focus="message" aria-label="The merge's message" placeholder="The merge's message" value=${shown}
        onInput=${(event) => { words.value = event.target.value; }} /></div>
      <button type="button" class=${`button${why ? '' : ' primary'}`} data-act="commit" disabled=${Boolean(why) || !shown.trim()} title=${why || '⌘↩'} onClick=${commit}>
        ${busy === 'commitMerge' ? 'Committing…' : left ? `Commit merge: ${left} still to resolve` : 'Commit merge'}</button></div>`;
  }

  // A merge that stopped without conflicts (one started with --no-commit, say).
  const MergeNote = ({ facts }) => html`<div class="tg-scroll tg-whole"><div class="tg-page"><h1>Merging ${facts.target}</h1>
    <p>It has no conflicts. ${plural(facts.merging.clean, 'file')} came in from ${facts.target}. Commit the merge when it looks right.</p></div></div>`;

  Object.assign(G, { Conflicts, MergeBox, MergeNote });
})();
