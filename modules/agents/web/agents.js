// The Agents view: a map of every agent of the last day, or a trace. The trace has a tree on the left (repo → ticket
// or branch → chat → subagents; arrow keys move through it) and the one you pick on the right: its turns, folded, each
// with the tool calls it made, how long they took and which failed, and subagents as cards at the call that started
// them. Chats are green and subagents blue everywhere, as on the map. The pick lives in the address
// (#agents/<session> or #agents/<session>/<subagent>), so a link and Back open it. Office mode (#agents/office, or the
// old #office) shows the agent office in its own frame, there only while it's shown, so a closed office costs nothing.

(() => {
  const { html, useState, useRef, useEffect, useLayoutEffect, useResource, useEvent, Loaded } = WB.ui;
  const A = WB.agents;

  const fromEnd = (element) => element.scrollHeight - element.scrollTop - element.clientHeight;

  // The last turn opens at first, and when a new turn starts while the last was open.
  function useOpenTurns(turns) {
    const [open, setOpen] = useState(() => new Set());
    const count = useRef(null);
    useEffect(() => {
      if (!turns) return;
      const before = count.current;
      count.current = turns.length;
      const last = turns.length - 1;
      if (last >= 0 && (before === null || (turns.length > before && open.has(before - 1)))) setOpen((now) => new Set(now).add(last));
    }, [turns]);
    const toggle = (index) => setOpen((now) => {
      const next = new Set(now);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
    return [open, setOpen, toggle];
  }

  // The picked agent's trace, kept at its end while you're there, with "Jump to now" while it works and you've
  // scrolled up from its latest step.
  function TraceView({ chosen }) {
    const { data: list } = useResource(A.list);
    const resource = A.trace(chosen.id, chosen.sub);
    const { data: trace } = useResource(resource);
    const turns = trace?.turns;
    const [open, setOpen, toggle] = useOpenTurns(turns);
    const [subOpen, setSubOpen] = useState({});
    const [preview, setPreview] = useState(null);
    const [far, setFar] = useState(false);
    const body = useRef(null);
    const atEnd = useRef(true);
    const jumping = useRef(false);

    const agent = list?.agents.find((a) => a.id === chosen.id);
    const subagent = chosen.sub ? agent?.subagents.find((s) => s.id === chosen.sub) : null;
    const working = Boolean(turns?.some((t) => t.status === 'working'));

    function onScroll() {
      atEnd.current = fromEnd(body.current) < 40;
      setFar(fromEnd(body.current) >= 160);
    }

    useLayoutEffect(() => {
      const element = body.current;
      if (!element || !turns) return;
      if (jumping.current) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
      else if (atEnd.current) element.scrollTop = element.scrollHeight;
      jumping.current = false;
      setFar(fromEnd(element) >= 160);
    }, [turns, open, subOpen]);

    function jumpToNow() {
      if (turns?.length) setOpen((now) => new Set(now).add(turns.length - 1));
      jumping.current = true;
    }

    const ctx = {
      sessionId: chosen.id,
      subOpen,
      toggleSub: (id, value) => setSubOpen((now) => ({ ...now, [id]: value })),
      preview: (path) => setPreview({ path }),
    };
    const files = trace ? A.traceFiles(trace).length : 0;

    return html`<section class="ag-main">
      <${A.TraceHead} chosen=${chosen} agent=${agent} subagent=${subagent} trace=${trace} files=${files} onFiles=${() => setPreview({ list: true })} />
      <div class="ag-trace-body" id="ag-trace-body" ref=${body} onScroll=${onScroll}>
        <${Loaded} resource=${resource} skeleton="rows" failed="Couldn't read its log"
            empty=${(t) => !t.turns.length && 'Nothing in its log yet.'}>
          ${(t) => t.turns.map((turn, i) => html`<${A.Turn} key=${`${turn.at}-${i}`} turn=${turn} open=${open.has(i)}
            onToggle=${() => toggle(i)} ctx=${ctx} />`)}
        <//>
      </div>
      <button type="button" class="ag-jump" id="ag-jump" hidden=${!working || !far} onClick=${jumpToNow}>↓ Jump to now</button>
      ${preview ? html`<${A.Preview} chosen=${chosen} trace=${trace} preview=${preview} onPreview=${setPreview} />` : null}
    </section>`;
  }

  const Unpicked = () => html`<section class="ag-main">
    <div class="ag-trace-body" id="ag-trace-body"><p class="empty">Pick an agent on the left to see what it did.</p></div>
  </section>`;

  function AgentsView({ hash }) {
    const mode = A.modeOf(hash);
    const chosen = mode === 'trace' ? A.pickOf(hash) : { id: null, sub: null };
    if (chosen.id) A.lastPick = chosen;
    // Ticket titles label the agents' work: when the tickets come, the labels follow.
    const [tickets, setTickets] = useState(0);
    useEvent('tickets-loaded', () => setTickets((n) => n + 1));

    let inside;
    if (mode === 'office') {
      inside = html`<div class="ag-body ag-office" id="ag-body">
        <iframe class="office-frame" src="/m/agents/web/office/index.html" title="Agent office"></iframe></div>`;
    } else if (mode === 'map') {
      inside = html`<div class="ag-body ag-mapping" id="ag-body"><${A.MapView} tickets=${tickets} /></div>`;
    } else {
      inside = html`<div class="ag-body ag-tracing" id="ag-body">
        <${A.Tree} chosen=${chosen} tickets=${tickets} />
        ${chosen.id ? html`<${TraceView} key=${`${chosen.id}/${chosen.sub || ''}`} chosen=${chosen} tickets=${tickets} />` : html`<${Unpicked} />`}
      </div>`;
    }
    return html`<div class=${`ag${mode === 'office' ? ' ag-in-office' : ''}`}><${A.Toolbar} mode=${mode} />${inside}</div>`;
  }

  WB.registerView('agents', { component: AgentsView });
})();
