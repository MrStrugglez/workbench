// The History side: the branch's commits and the base's in two lanes, and one commit with its files.

(() => {
  const { html, useMemo, useRef, useEffect, Ago, Empty, GitLabLink, Loaded } = WB.ui;
  const G = WB.tickets.git;
  if (!G) return;

  const commitUrl = (ticket, id) => `${ticket.webUrl.split('/-/')[0]}/-/commit/${id}`;
  const who = (row) => (row.you ? 'You' : row.author);

  function Graph({ rows }) {
    const { lines, dots, height } = useMemo(() => G.graph(rows), [rows]);
    return html`<svg class="tg-graph" width="44" height=${height} aria-hidden="true">${lines.map((line) => html`<path key=${line.d} d=${line.d} class=${`is-${line.lane}`} />`)}
      ${dots.map((dot) => html`<circle key=${dot.id} cx=${dot.x} cy=${dot.y} r="4.5" class=${`is-${dot.lane}${dot.hollow ? ' is-hollow' : ''}`} />`)}</svg>`;
  }

  function Row({ row, on, choose }) {
    return html`<button type="button" class=${`tg-commit-row${on ? ' on' : ''}${row.lane === 'own' ? '' : ' is-base'}`} data-commit=${row.id} aria-current=${on ? 'true' : null} title=${row.subject} onClick=${choose}>
      <span class="tg-subject">${row.subject}</span><span class="tg-about">${row.names.map((each) => html`<code key=${each.name} class=${`tg-ref is-${each.kind}`} title=${each.name}>${each.name}</code>`)}
        <span>${row.pushed ? who(row) : html`<span class="tg-public">Not pushed</span>`} · <${Ago} at=${row.at} /></span></span></button>`;
  }

  // The list as it was stays while a newer one is asked for, so nothing blinks after a commit or a fetch.
  function History({ ticket, facts, chosen, choose, more, setMore }) {
    WB.ui.useResource(facts.merged ? G.merged(ticket) : null); // where a merged ticket's history begins
    const resource = G.history(ticket, facts, more);
    const state = WB.ui.useResource(resource);
    const last = useRef(null);
    useEffect(() => { if (state.data) last.current = state.data; }, [state.data]);
    const shown = state.data || last.current;
    const body = ({ rows, older }) => (rows.length ? html`<div class="tg-history"><${Graph} rows=${rows} />
      ${rows.map((row) => html`<${Row} key=${row.id} row=${row} on=${row.id === chosen} choose=${() => choose(row.id)} />`)}
      <p class="tg-end">${rows[rows.length - 1].starts ? 'The branch starts here. ' : ''}${older ? html`<button type="button" class="link-button" disabled=${state.status === 'waiting'} onClick=${() => setMore(more + 1)}>Older commits</button>`
        : rows.some((row) => row.starts) ? '' : 'These are all its commits.'}</p></div>` : html`<${Empty} text="The branch has no commits on this Mac." />`);
    return html`<div class="tg-scroll" role="group" aria-label="History">${shown && state.status !== 'failed' ? body(shown) : html`<${Loaded} resource=${resource} skeleton="rows" failed="Couldn't read the history">${body}<//>`}</div>`;
  }

  function Commit({ ticket, commit }) {
    return html`<header class="tg-commit-head"><div class="tg-row tg-top"><h1 class="tg-grow">${commit.subject}</h1><${G.Copy} text=${commit.id} what="Commit id" />
        ${commit.pushed ? html`<${GitLabLink} href=${commitUrl(ticket, commit.id)} name=${commit.id.slice(0, 7)} />` : null}</div>
        ${commit.body ? html`<p>${commit.body}</p>` : null}
        <div class="tg-facts"><span>${who(commit)}, <${Ago} at=${commit.at} /></span><code>${commit.id.slice(0, 7)}</code>${commit.pushed ? null : html`<span class="tg-public">Not pushed</span>`}</div></header>
      ${commit.files.map((file, index) => html`<${G.Folding} key=${file.path} ticket=${ticket} file=${file} first=${index === 0} />`)}
      ${commit.files.length ? null : html`<p class="tg-note">${commit.parents.length > 1 ? 'A merge without conflicts, so it changed nothing itself.' : 'No files changed.'}</p>`}`;
  }

  const CommitView = ({ ticket, facts, id }) => html`<div class="tg-scroll tg-whole" key=${id}><${Loaded} resource=${G.commit(ticket, facts, id)} skeleton="text" failed="Couldn't read this commit">
    ${(commit) => html`<${Commit} ticket=${ticket} commit=${commit} />`}<//></div>`;

  Object.assign(G, { History, CommitView, commitUrl });
})();
