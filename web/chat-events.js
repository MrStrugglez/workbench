// What the chat log shows, from the chat's events (chat.js streams them in): a list of entries, one per message,
// tool call, prompt or notice, each changed in place when its result or answer comes (a new object, so only it
// redraws), and the block Claude is writing right now. Drawn at most once a frame, however fast events come.
// WB.chatPanel.log: { entries, live, shown ('cleared' | 'empty' | 'chat'), reset(shown), handle(event, isLive),
// showLive(live), setState(state) }.

(() => {
  const { signal, batch } = WB.ui;
  const panel = WB.chatPanel;
  const STATE_MOODS = { starting: 'thinking', working: 'thinking', idle: 'ready', stopped: 'idle' };
  const QUIET_TOOLS = ['AskUserQuestion', 'ExitPlanMode'];

  const entries = signal([]);
  const live = signal(null);
  const shown = signal('cleared');
  let list = [];
  const where = new Map();  // 'tool <id>' / 'ask <id>' → its entry's index
  let nextLive;
  let frame = 0;
  let timer = 0;

  function flush() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    timer = 0;
    batch(() => {
      entries.value = list.slice();
      if (nextLive !== undefined) live.value = nextLive;
      nextLive = undefined;
    });
  }

  // A frame, or a moment when frames don't come (a hidden window).
  function soon() {
    if (frame || timer) return;
    frame = requestAnimationFrame(flush);
    timer = setTimeout(flush, 120);
  }

  function reset(kind) {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    timer = 0;
    list = [];
    where.clear();
    nextLive = undefined;
    batch(() => {
      entries.value = [];
      live.value = null;
      shown.value = kind;
    });
  }

  function add(entry, at) {
    if (at) where.set(at, list.length);
    list.push({ key: entry.event.seq ?? list.length, ...entry });
    soon();
  }

  function update(at, change) {
    const index = where.get(at);
    if (index === undefined) return;
    list[index] = { ...list[index], ...change };
    soon();
  }

  // While Claude works, the header's Gloop shows what it's doing right now (thinking, writing, a tool, needing you).
  function mood(next) {
    const state = panel.state.peek();
    if (next === 'waiting' || state === 'working' || state === 'starting') panel.mood.value = next;
  }

  function setState(state) {
    batch(() => {
      panel.state.value = state;
      panel.mood.value = STATE_MOODS[state] || 'idle';
    });
  }

  const ASKS = { AskUserQuestion: 'Claude has a question for you', ExitPlanMode: 'Claude has a plan for you' };

  function handle(event, isLive) {
    switch (event.kind) {
      case 'user': case 'assistant': case 'thinking': case 'notice':
        add({ kind: event.kind, event });
        break;
      case 'tool':
        if (!QUIET_TOOLS.includes(event.name)) add({ kind: 'tool', event, result: null }, `tool ${event.toolUseId}`);
        if (isLive) mood('tool');
        break;
      case 'tool_result':
        update(`tool ${event.toolUseId}`, { result: event });
        if (isLive) WB.emit('chat-tool-done');
        break;
      case 'permission':
        add({ kind: 'permission', event, answered: null }, `ask ${event.requestId}`);
        if (isLive) {
          WB.notify('Claude needs you', ASKS[event.tool] || `Allow ${event.tool}?`);
          mood('waiting');
        }
        break;
      case 'permission_answered':
        update(`ask ${event.requestId}`, { answered: event });
        if (isLive) mood(STATE_MOODS[panel.state.peek()]);
        break;
      case 'state':
        setState(event.state);
        if (isLive) WB.emit('chats-changed');
        break;
      case 'mode':
        panel.modes.value = { ...panel.modes.peek(), [panel.id.peek()]: event.mode };
        add({ kind: 'mode', event });
        break;
      case 'turn_end':
        add({ kind: 'turn_end', event }, `turn ${event.seq}`);
        if (isLive) {
          WB.emit('chat-turn-ended');
          WB.notify('Claude is done', panel.ask('doneTitle') || panel.place()?.label || '');
        }
        break;
      case 'turn_changes': {
        // What a reply changed comes a moment after its end: it joins that end.
        const index = where.get(`turn ${event.of}`);
        if (index !== undefined) update(`turn ${event.of}`, { event: { ...list[index].event, changes: event.changes } });
        break;
      }
      default: break;
    }
  }

  // What Claude is writing or thinking right now; the finished block replaces it.
  function showLive(block) {
    if (block) mood(block.type === 'thinking' ? 'thinking' : 'talking');
    nextLive = block;
    soon();
  }

  panel.log = { entries, live, shown, reset, handle, showLive, setState };
})();
