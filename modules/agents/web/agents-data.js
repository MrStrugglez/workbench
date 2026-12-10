// The Agents view's shared pieces (WB.agents): the agents of the last day and each one's trace (resources kept fresh
// every 3 s while shown), the filters (remembered), the pick in the address, the words and orbs every part uses, and
// hiding a chat. Also the rail's Agents link, which shows a Gloop while any Workbench chat works.

(() => {
  const { html, signal, effect, useRef, useMemo, useEffect, Html } = WB.ui;

  WB.on('chats-loaded', (chats) => {
    const working = chats.filter((c) => c.state === 'working' || c.state === 'starting').length;
    WB.rail.gloop('agents', working ? 'tool' : null, working, `${working} Workbench chat${working === 1 ? ' is' : 's are'} working`);
  });

  const EVERY_MS = 3000;
  const WINDOW_MS = 24 * 3600 * 1000;
  const STORE = 'workbench.agents.filters';

  // The server's clock reading is left out, so an answer that's otherwise the same changes nothing.
  const list = WB.resource('agents list', {
    load: (abort) => WB.api(`/api/agents?window=${WINDOW_MS}`, undefined, { signal: abort })
      .then(({ agents, hidden }) => ({ agents, hidden: hidden || [] })),
    every: EVERY_MS,
  });

  const trace = (id, sub) => WB.resource(`agents trace ${id}${sub ? `/${sub}` : ''}`, {
    url: `/api/agents/trace?id=${encodeURIComponent(id)}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}`,
    every: EVERY_MS,
  });

  function savedFilters() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || '{}');
    } catch (error) {
      WB.quiet(error, 'reading the Agents filters');
      return {};
    }
  }
  const filters = signal({ live: false, repo: '', search: '', ...savedFilters() });
  effect(() => localStorage.setItem(STORE, JSON.stringify(filters.value)));
  const setFilter = (name, value) => { filters.value = { ...filters.value, [name]: value }; };

  // Words

  function duration(ms) {
    if (ms == null || ms < 0) return '';
    if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const money = (value) => (value >= 100 ? `$${Math.round(value)}` : `$${value.toFixed(2)}`);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const repoOf = (agent) => (agent.project || agent.cwd || 'Elsewhere').split('/').pop();
  const ticketOf = (key) => WB.state.tickets?.find((t) => WB.ticketKey(t) === key);
  const isLive = (agent) => agent.state !== 'idle' && agent.state !== 'done';

  // What an agent works on: a place (the general Chat, Workbench), a ticket, or a branch.
  function workOf(agent) {
    const place = WB.CHAT_PLACES[agent.scope];
    if (place) return { key: agent.scope, label: place.label, ticket: false };
    if (agent.ticket) {
      const ticket = ticketOf(agent.ticket);
      return { key: `t:${agent.ticket}`, label: ticket ? `#${ticket.iid} ${ticket.title}` : `#${agent.ticket.split('-')[1]} ${agent.branch || ''}`, ticket: true };
    }
    return { key: `b:${agent.branch || ''}`, label: agent.branch || 'No branch', ticket: false };
  }

  // Where the agent's chat opens in Workbench, or null when it has none here.
  function chatTarget(agent) {
    if (WB.CHAT_PLACES[agent.scope] && agent.chat) return { key: agent.scope, chatId: agent.chat };
    if (agent.ticket && agent.chat) return { key: agent.ticket, chatId: agent.chat };
    return null;
  }

  // A ticket key ("12-34") opens the ticket; a place's key opens its view.
  function openWork(key) {
    const place = WB.CHAT_PLACES[key];
    if (place) location.hash = `#${place.view}`;
    else WB.openTicket(...key.split('-'), 'ticket');
  }

  function visibleAgents(agents) {
    const { live, repo, search } = filters.value;
    const words = search.trim().toLowerCase();
    return agents.filter((agent) => {
      if (live && !isLive(agent)) return false;
      if (repo && repoOf(agent) !== repo) return false;
      if (!words) return true;
      const text = [agent.title, agent.branch, repoOf(agent), workOf(agent).label, agent.source,
        ...agent.subagents.map((s) => s.title)].join(' ').toLowerCase();
      return text.includes(words);
    });
  }

  // The address: #agents is the map, #agents/trace the trace with nothing picked, #agents/<session>[/<subagent>] a
  // pick, and #agents/office (or the old #office) the office.
  function modeOf(hash) {
    const [first, second] = hash.split('/');
    if (first === 'office' || second === 'office') return 'office';
    return second ? 'trace' : 'map';
  }

  function pickOf(hash) {
    const [, id, sub] = hash.split('/');
    return { id: id && id !== 'trace' && id !== 'office' ? id : null, sub: sub || null };
  }

  function pick(id, sub) {
    const hash = `#agents/${id ? `${id}${sub ? `/${sub}` : ''}` : 'trace'}`;
    if (location.hash !== hash) location.hash = hash;
  }

  // Hiding a chat you don't care about (a quick test, say); the list lives in Workbench's config.
  const hide = (ids, button) => WB.act(button, () => WB.api('/api/config', { hiddenAgents: ids }), { then: [list] });

  // A chat's (green) or subagent's (blue) Gloop, drawn once and then only given its new mood, so it keeps moving.
  function Orb({ kind, mood, id, size }) {
    const host = useRef(null);
    const sub = kind === 'sub';
    const markup = useMemo(() => WB.gloop.html(mood, {
      size: size || (sub ? 16 : 20), kind: sub ? 'sub' : 'agent', seed: WB.gloop.seedOf(String(id)),
    }), [sub, id, size]);
    useEffect(() => WB.gloop.setMood(host.current?.querySelector('.gloop'), mood), [mood, markup]);
    return html`<span class="ag-orb" ref=${host}><${Html} tag="span" class="ag-orb" html=${markup} /></span>`;
  }

  WB.agents = {
    list, trace, filters, setFilter, visibleAgents, hide,
    duration, clock, money, plural, repoOf, ticketOf, isLive, workOf, chatTarget, openWork,
    modeOf, pickOf, pick, Orb, moodOf: WB.gloop.moodOf,
  };
})();
