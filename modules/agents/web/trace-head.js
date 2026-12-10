// The trace's header: where the picked agent sits (repo › ticket or branch › chat › subagent, each step you can go to
// a link), what it is, the facts (turns, time busy, failed calls, cost, when it started), Files, Open, and what it's
// waiting on.

(() => {
  const { html, Ago } = WB.ui;
  const A = WB.agents;

  // Failed calls inside subagents, however deep.
  A.subFailures = (steps) => steps.reduce((sum, s) => sum + (s.subagent
    ? s.subagent.steps.filter((x) => x.error).length + A.subFailures(s.subagent.steps) : 0), 0);

  const Sep = () => html`<span class="crumb-sep">›</span>`;

  function Crumbs({ agent, subagent }) {
    const work = A.workOf(agent);
    const repo = A.repoOf(agent);
    const ticket = agent.ticket && !WB.CHAT_PLACES[agent.scope] ? agent.ticket : null;
    return html`<nav class="crumbs" aria-label="Where this agent is">
      <button type="button" class="crumb" title="Show only this repo" onClick=${() => A.setFilter('repo', repo)}>${repo}</button><${Sep} />
      ${ticket ? html`<button type="button" class="crumb" title="Open the ticket" onClick=${() => A.openWork(ticket)}>${work.label}</button>`
        : html`<span class="crumb plain">${work.label}</span>`}<${Sep} />
      ${subagent ? html`<button type="button" class="crumb c-chat" title="The chat that started this subagent" onClick=${() => A.pick(agent.id)}>${agent.title}</button><${Sep} />
          <span class="crumb c-sub crumb-here">${subagent.title}</span>`
        : html`<span class="crumb c-chat crumb-here">${agent.title}</span>`}
    </nav>`;
  }

  // The trace only reads the agent's log, so what it's waiting on is answered in its chat.
  function Waiting({ agent }) {
    if (agent?.state !== 'waiting' || !agent.chat || !A.chatTarget(agent)) return null;
    const labels = (agent.waiting || []).map((w) => w.label).filter(Boolean);
    return html`<div class="ag-waiting">
      <span>Waiting for you: ${labels.join(' · ') || 'a prompt'}</span>
      <button type="button" class="button small primary" onClick=${() => WB.openChat(A.chatTarget(agent))}>Answer</button>
    </div>`;
  }

  function facts({ shown, agent, sub, turns }) {
    const busy = turns.reduce((sum, t) => sum + Math.max(0, t.end - t.at), 0);
    const failures = turns.reduce((sum, t) => sum + t.failures + A.subFailures(t.steps), 0);
    return [
      shown?.source && !sub ? html`<span class="app-tag">${shown.source}</span>` : null,
      shown?.type ? html`<span class="app-tag">${shown.type}</span>` : null,
      agent && !sub ? `${A.repoOf(agent)} · ${A.workOf(agent).label}` : null,
      turns.length ? `${A.plural(turns.length, 'turn')} · busy ${A.duration(busy)}` : null,
      failures ? html`<span class="error-text">${A.plural(failures, 'failed call')}</span>` : null,
      shown?.cost ? A.money(shown.cost) : null,
      shown?.startedAt ? html`started <${Ago} at=${shown.startedAt} />` : null,
    ].filter(Boolean);
  }

  A.TraceHead = function TraceHead({ chosen, agent, subagent, trace, files, onFiles }) {
    const { sub } = chosen;
    const shown = sub ? subagent : agent;
    const title = shown?.title || trace?.title || (sub ? 'Subagent' : 'Agent');
    const place = agent && WB.CHAT_PLACES[agent.scope];
    const openKey = agent && !sub ? (place ? agent.scope : agent.ticket) : null;
    const parts = facts({ shown, agent, sub, turns: trace?.turns || [] });
    return html`<header class="ag-trace-head" id="ag-trace-head">
      ${agent ? html`<${Crumbs} agent=${agent} subagent=${subagent} />` : null}
      <div class="ag-head-row">
        <${A.Orb} kind=${sub ? 'sub' : 'chat'} mood=${shown ? A.moodOf(shown) : 'idle'} id=${sub ? `${chosen.id}/${sub}` : chosen.id} />
        <span class=${`kind-tag ${sub ? 'k-sub' : 'k-chat'}`}>${sub ? 'Subagent' : 'Claude chat'}</span>
        <h2 title=${title}>${title}</h2>
        <div class="spacer"></div>
        ${files ? html`<button type="button" class="button small" title="Preview the files this agent read or changed" onClick=${onFiles}>
          Files <span class="ag-files-n">${files}</span></button>` : null}
        ${openKey ? html`<button type="button" class="button small" onClick=${() => A.openWork(openKey)}>Open ${place ? place.label : 'ticket'}</button>` : null}
      </div>
      <div class="ag-facts">${parts.map((part, i) => html`${i ? html`<span class="ag-sep">·</span>` : null}${part}`)}</div>
      ${sub ? null : html`<${Waiting} agent=${agent} />`}
    </header>`;
  };
})();
