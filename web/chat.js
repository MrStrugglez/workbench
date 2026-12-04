// The chat panel: a Claude chat, live. Messages, tool calls with their results, permission prompts, Claude's
// questions (AskUserQuestion) and plans to approve, all answered here. It serves the selected ticket in the Tickets
// view, and the chats of a place without tickets (Workbench, the general Chat view): the panel moves there while that
// view is open.

(() => {
  const STATES = {
    starting: ['busy', 'Starting…'],
    working: ['busy', 'Working…'],
    idle: ['ok', 'Ready'],
    stopped: ['', 'Stopped'],
  };

  const chat = {
    id: null,
    source: null,
    lastSeq: 0,
    connectedAt: 0,
    state: null,
    tools: new Map(),
    cards: new Map(),
    sent: [],
    chosenByTicket: new Map(),
    newChatMode: localStorage.getItem('workbench.chatMode') || 'default',
  };

  const log = () => WB.$('chat-log');
  const NEW_CHAT = 'new';  // chosenByTicket's value when you pressed New chat and haven't sent yet
  WB.activeChatId = () => chat.id;

  // Where the panel is: the selected ticket's chats, or a place's own (null in the Tickets view).

  const place = () => WB.CHAT_PLACES[WB.chatScope] || null;

  function context() {
    if (place()) {
      const info = WB.state[WB.chatScope] || {};
      return { key: WB.chatScope, chats: info.chats || [], repo: info.root, label: place().label };
    }
    const ws = WB.state.workspace;
    const chats = ws?.chats || [];
    const folder = chats.find((c) => c.id === chat.id)?.cwd || ws?.folder || ws?.repo;
    return { key: WB.state.selectedKey, chats, repo: folder,
             label: `#${WB.selectedTicket()?.iid ?? ''}` };
  }

  // Where the chat runs, for its scope chip (scope.js).
  WB.chatWhere = () => ({ scope: place() ? WB.chatScope : 'ticket', folder: context().repo, chatId: chat.id });

  // Choosing and connecting

  function renderPicker() {
    const { chats } = context();
    const picker = WB.$('chat-picker');
    let html = chats.map((c, index) => `<option value="${WB.esc(c.id)}"${c.id === chat.id ? ' selected' : ''}>
      ${WB.esc(c.title && !c.title.startsWith('#') ? c.title.slice(0, 50) : `Chat ${chats.length - index}`)} · ${WB.esc(when(c.createdAt))}</option>`).join('');
    if (!chat.id) html = `<option value="" selected>New chat</option>${html}`;
    picker.innerHTML = html || '<option value="">New chat</option>';
    picker.disabled = chats.length === 0;

    log().dataset.fileRoot = context().repo || '';
    log().dataset.session = chat.id || '';

    const current = chats.find((c) => c.id === chat.id);
    WB.$('chat-mode').value = current?.mode || chat.newChatMode;
    renderBlocker();
    WB.renderScopeChip();
  }

  // A ticket's chat stays in the folder it started in (the ticket's worktree or your clone), so it only takes messages
  // while the ticket's branch is checked out there.
  function renderBlocker() {
    const ws = WB.state.workspace;
    const hasBranch = ws && (ws.localBranch || ws.remoteBranch);
    const folder = ws?.chats.find((c) => c.id === chat.id)?.cwd;
    const blocker = place() || !ws ? null
      : !hasBranch ? { text: 'Start work first, so Claude has a branch to work on.', action: 'start', label: 'Start work' }
        : !ws.folder ? { text: `${ws.branch} isn't checked out anywhere.`, action: 'worktree-open', label: 'Open worktree' }
          : folder && folder !== ws.folder ? movedAway(ws, folder) : null;
    const input = WB.$('chat-input');
    input.disabled = !!blocker;
    input.placeholder = blocker ? blocker.text : place() ? place().placeholder : `Message Claude about ${context().label}`;
    WB.$('chat-blocker').innerHTML = blocker
      ? `<span>${WB.esc(blocker.text)}</span><button type="button" class="button small primary" data-blocker="${blocker.action}">${blocker.label}</button>`
      : '';
    WB.$('chat-blocker').hidden = !blocker;
  }

  function movedAway(ws, folder) {
    if (ws.place === 'clone' && folder === ws.worktree?.path) {
      return { text: 'The branch is in your clone, so this chat waits until you hand it back.', action: 'worktree-open', label: 'Hand back to Claude' };
    }
    return { text: `This chat worked in ${folder.split('/').pop()}, and the branch is in ${ws.place === 'clone' ? 'your clone' : 'its worktree'} now.`,
             action: 'new-chat', label: 'New chat there' };
  }

  function when(millis) {
    const date = new Date(millis);
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString([], { timeStyle: 'short' })
      : date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  function connect(id) {
    chat.source?.close();
    chat.source = null;
    chat.id = id;
    chat.lastSeq = 0;
    chat.state = null;
    chat.tools.clear();
    chat.cards.clear();
    chat.sent = [];
    chat.connectedAt = Date.now();
    liveBlock = null;
    following = true;
    log().innerHTML = id ? '' : emptyState();
    setState(id ? null : 'none');
    renderPicker();
    if (!id) return;

    chat.chosenByTicket.set(context().key, id);
    chat.source = new EventSource(`/api/chat/events?chat=${encodeURIComponent(id)}&after=0`);
    chat.source.onmessage = (message) => {
      const event = JSON.parse(message.data);
      if (event.seq <= chat.lastSeq || chat.id !== id) return;
      chat.lastSeq = event.seq;
      handle(event, event.at >= chat.connectedAt - 1500);
    };
    chat.source.addEventListener('live', (message) => {
      if (chat.id === id) showLive(JSON.parse(message.data));
    });
  }

  // What Claude is writing or thinking right now, drawn at most once a frame. The finished block replaces it.
  let liveFrame = 0;
  let liveBlock = null;

  function showLive(live) {
    liveBlock = live;
    if (live) headerMood(live.type === 'thinking' ? 'thinking' : 'talking');
    if (!liveFrame) liveFrame = requestAnimationFrame(drawLive);
  }

  function drawLive() {
    liveFrame = 0;
    let element = log().querySelector('.live');
    if (!liveBlock) return element?.remove();
    if (!element) {
      log().insertAdjacentHTML('beforeend', '<div class="live"></div>');
      element = log().lastElementChild;
    }
    element.innerHTML = liveBlock.type === 'thinking'
      ? `<div class="thinking-live">${WB.gloop.html('thinking', { size: 18 })} Thinking…</div>${liveBlock.text ? `<div class="thinking-text">${WB.esc(liveBlock.text)}</div>` : ''}`
      : `<div class="msg assistant markdown">${WB.markdown(liveBlock.text)}</div>`;
    if (element !== log().lastElementChild) log().append(element);
    followIfFollowing();
  }

  function emptyState() {
    if (WB.chatScope === 'workbench') {
      return `<div class="chat-empty"><p><strong>Change Workbench</strong></p>
        <p class="muted small">Ask for a change below. Claude works in Workbench's own folder; when it's done, use Reload or Restart
        on the left to see it.</p></div>`;
    }
    if (place()?.empty) return place().empty();
    const ticket = WB.selectedTicket();
    return `<div class="chat-empty">
      <p><strong>No chat yet${ticket ? ` for #${ticket.iid}` : ''}.</strong></p>
      <p class="muted small">Start work from the ticket, or write below: your first message starts a chat in the ticket's clone.
      Reviews you send to Claude from the Changes or Review tab arrive here.</p>
    </div>`;
  }

  // Events

  function handle(event, isLive) {
    switch (event.kind) {
      case 'user':
        log().querySelector('.msg.user.latest')?.classList.remove('latest');
        append(renderUser(event));
        break;
      case 'assistant': append(`<div class="msg assistant markdown">${WB.markdown(event.text)}</div>`); break;
      case 'thinking': append(`<details class="thinking"><summary>${WB.icon('chevron')}Thought</summary><div class="thinking-text">${WB.esc(event.text)}</div></details>`); break;
      case 'tool':
        if (!['AskUserQuestion', 'ExitPlanMode'].includes(event.name)) append(renderTool(event));
        if (isLive) headerMood('tool');
        break;
      case 'tool_result': attachResult(event); if (isLive) WB.emit('chat-tool-done'); break;
      case 'permission':
        append(renderPermission(event));
        if (isLive) {
          WB.notify('Claude needs you', { AskUserQuestion: 'Claude has a question for you', ExitPlanMode: 'Claude has a plan for you' }[event.tool] || `Allow ${event.tool}?`);
          headerMood('waiting');
        }
        break;
      case 'permission_answered': markAnswered(event); if (isLive) headerMood(STATE_MOODS[chat.state]); break;
      case 'notice': append(`<div class="notice${event.isError ? ' error-text' : ''}">${WB.esc(event.text)}</div>`); break;
      case 'state': setState(event.state); if (isLive) WB.emit('chats-changed'); break;
      case 'mode':
        WB.$('chat-mode').value = event.mode;
        append(`<div class="notice">Permission mode: ${WB.esc(WB.$('chat-mode').selectedOptions[0]?.textContent || event.mode)}</div>`);
        break;
      case 'turn_end':
        append(`<div class="turn-end">${event.isError ? 'Stopped' : 'Done'}${event.durationMs ? ` · ${Math.round(event.durationMs / 1000)}s` : ''}</div>`);
        if (isLive) {
          WB.emit('chat-turn-ended');
          WB.notify('Claude is done', place() ? place().label : WB.selectedTicket()?.title || '');
        }
        break;
      default: break;
    }
    followIfFollowing();
  }

  // New events go above the live block, which stays last until its finished version arrives.
  function append(html) {
    const live = log().querySelector('.live');
    if (live) live.insertAdjacentHTML('beforebegin', html);
    else log().insertAdjacentHTML('beforeend', html);
  }

  // The log follows new text until you scroll up, and again once you scroll back to the bottom. Scrolling up stops
  // it at once, so a small scroll isn't pulled back down by the next streamed word.
  const FOLLOW_SLACK_PX = 24;
  let following = true;
  const isAtBottom = () => log().scrollHeight - log().scrollTop - log().clientHeight <= FOLLOW_SLACK_PX;

  function followIfFollowing() {
    if (following) log().scrollTop = log().scrollHeight;
  }

  function followFromBottom() {
    following = true;
    log().scrollTop = log().scrollHeight;
  }

  function watchScrolling() {
    log().addEventListener('scroll', () => { following = isAtBottom(); }, { passive: true });
    log().addEventListener('wheel', (event) => { if (event.deltaY < 0) following = false; }, { passive: true });
  }

  // A chat always opens at its latest message: whenever the log comes back into view, it goes to the bottom.
  const reappears = new ResizeObserver(([entry]) => {
    const visible = entry.contentRect.height > 0;
    if (visible && !reappears.visible) followFromBottom();
    reappears.visible = visible;
  });

  // The header's Gloop keeps living across state changes, so it only changes mood.
  const STATE_MOODS = { starting: 'thinking', working: 'thinking', idle: 'ready', stopped: 'idle' };
  function showStateMark(state, label) {
    const host = WB.$('chat-state');
    if (!label) {
      host.innerHTML = '';
      return;
    }
    if (!host.querySelector('.gloop')) host.innerHTML = `${WB.gloop.html(STATE_MOODS[state], { size: 20 })}<span class="chat-state-label"></span>`;
    WB.gloop.setMood(host.querySelector('.gloop'), STATE_MOODS[state]);
    host.querySelector('.chat-state-label').textContent = label;
  }

  // While Claude works, the header's Gloop shows what it's doing right now (thinking, writing, a tool, needing you).
  function headerMood(mood) {
    const gloop = WB.$('chat-state').querySelector('.gloop');
    if (gloop && (mood === 'waiting' || chat.state === 'working' || chat.state === 'starting')) WB.gloop.setMood(gloop, mood);
  }

  function setState(state) {
    chat.state = state;
    const [, label] = STATES[state] || ['', ''];
    showStateMark(state, label);
    const working = state === 'working' || state === 'starting';
    WB.$('chat-stop').hidden = !working;
    WB.$('chat-hint').innerHTML = working ? `${WB.gloop.html('tool', { size: 16 })} Claude is working. You can still send messages.` : '';
  }

  function renderUser(event) {
    const rerun = rerunButton(event);
    if (event.source === 'review' || event.source === 'start') {
      const first = event.text.split('\n')[0];
      return `<details class="msg user collapsible latest"><summary>${rerun}<span class="bubble-tag">${event.source === 'review' ? reviewKind(event.text) : 'Start'}</span>${WB.esc(first)}</summary>
        <div class="markdown">${WB.markdown(event.text)}</div>${WB.images.html(event.images)}</details>`;
    }
    return `<div class="msg user latest">${rerun}${WB.images.html(event.images)}${WB.mentions.html(event.text, event.refs)}</div>`;
  }

  // A review message is your own review, colleagues' threads from GitLab, or a request for Claude's own review.
  const reviewKind = (text) => (text.startsWith('GitLab feedback') ? 'GitLab feedback' : text.startsWith('Self-review') ? 'Self-review' : 'Review');

  // Any message you sent in a Workbench chat can be sent again as it was, text and images.
  function rerunButton(event) {
    if (!chat.id) return '';
    const index = chat.sent.push({ text: event.text || '', images: event.images || [], refs: event.refs || [] }) - 1;
    return `<button type="button" class="rerun" data-rerun="${index}" title="Run again">${WB.icon('refresh')}</button>`;
  }

  async function rerun(index) {
    const message = chat.sent[index];
    if (message) await WB.sendToChat(message.text, message.images, message.refs).catch(() => undefined);
  }

  // Tools

  function relative(path) {
    const { repo } = context();
    return repo && path?.startsWith(`${repo}/`) ? path.slice(repo.length + 1) : path || '';
  }

  function toolSummary(name, input) {
    switch (name) {
      case 'Bash': return input.command;
      case 'Read': case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit': return relative(input.file_path || input.notebook_path);
      case 'Glob': return input.pattern;
      case 'Grep': return `${input.pattern}${input.path ? ` in ${relative(input.path)}` : ''}`;
      case 'WebFetch': return input.url;
      case 'WebSearch': return input.query;
      case 'Task': case 'Agent': return input.description;
      case 'TodoWrite': return 'Updated its to-do list';
      case 'Skill': return input.skill || input.command;
      default: return '';
    }
  }

  // A file tool's path is a link: it previews the image or Markdown file, or opens the file in VS Code.
  function toolSummaryHtml(name, input) {
    const file = ['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(name) && (input.file_path || input.notebook_path);
    if (!file) return WB.esc(toolSummary(name, input));
    return `<a class="file-link" href="#" data-file="${WB.esc(file)}" data-line="${WB.esc(input.offset || '')}" data-column=""
      title="${WB.esc(file)}">${WB.esc(relative(file))}</a>`;
  }

  function renderTool(event) {
    const input = event.input || {};
    chat.tools.set(event.toolUseId, true);
    const details = event.name === 'TodoWrite' && Array.isArray(input.todos)
      ? `<ul class="todos">${input.todos.map((t) => `<li class="${WB.esc(t.status)}">${t.status === 'completed' ? '☑' : t.status === 'in_progress' ? '▶' : '☐'} ${WB.esc(t.content)}</li>`).join('')}</ul>`
      : toolInput(event.name, input);
    return `<details class="tool" data-tool="${WB.esc(event.toolUseId)}">
      <summary>${WB.icon('chevron')}<span class="tool-name">${WB.esc(event.name)}</span>
        <span class="tool-summary">${toolSummaryHtml(event.name, input)}</span><span class="tool-status"><span class="spinner"></span></span></summary>
      <div class="tool-details">${details}</div>
    </details>`;
  }

  function toolInput(name, input) {
    switch (name) {
      case 'Bash': return `<pre class="code">${WB.esc(input.command)}</pre>`;
      case 'Edit': return editDiff(input.old_string, input.new_string);
      case 'MultiEdit': return (input.edits || []).map((e) => editDiff(e.old_string, e.new_string)).join('');
      case 'Write': return `<pre class="code">${WB.esc(input.content)}</pre>`;
      case 'Read': case 'Glob': case 'Grep': case 'WebSearch': case 'WebFetch': return '';
      default: return `<pre class="code">${WB.esc(JSON.stringify(input, null, 2))}</pre>`;
    }
  }

  function editDiff(before, after) {
    const removed = String(before ?? '').split('\n').map((l) => `<div class="del">- ${WB.esc(l)}</div>`).join('');
    const added = String(after ?? '').split('\n').map((l) => `<div class="add">+ ${WB.esc(l)}</div>`).join('');
    return `<div class="edit-diff">${removed}${added}</div>`;
  }

  function attachResult(event) {
    const row = log().querySelector(`[data-tool="${CSS.escape(event.toolUseId)}"]`);
    if (!row) return;
    row.querySelector('.tool-status').innerHTML = event.isError ? '<span class="error-text">✕</span>' : '<span class="ok-text">✓</span>';
    if (event.isError) row.classList.add('failed');
    if (event.text?.trim()) {
      row.querySelector('.tool-details').insertAdjacentHTML('beforeend', `<pre class="result${event.isError ? ' error' : ''}">${WB.esc(event.text)}</pre>`);
    }
  }

  // Permission prompts, questions and plans

  const SKIPPED = 'The user skipped these questions. Carry on with your best judgement, and say what you assumed.';

  function renderPermission(event) {
    chat.cards.set(event.requestId, event);
    const input = event.input || {};
    let body;
    let actions;
    if (event.tool === 'AskUserQuestion') {
      body = WB.questions.form(input);
      actions = `<button class="button primary" data-q-send data-answer-questions disabled>Send ${input.questions?.length > 1 ? 'answers' : 'answer'}</button>
        <button class="button" data-skip-questions title="Claude carries on with its best judgement">Skip</button>`;
    } else if (event.tool === 'ExitPlanMode') {
      body = `<div class="markdown plan">${WB.markdown(input.plan || '')}</div>`;
      actions = `<button class="button primary" data-allow>Approve plan</button>
        <input class="deny-note" placeholder="Or say what to change in the plan">
        <button class="button" data-deny-note>Keep planning</button>`;
    } else {
      const path = input.file_path ? `<div class="small"><code>${WB.esc(relative(input.file_path))}</code></div>` : '';
      const showDescription = event.description && event.tool !== 'Bash' && !input.file_path;
      body = `${showDescription ? `<p class="small">${WB.esc(event.description)}</p>` : ''}${path}${toolInput(event.tool, input) || `<pre class="code">${WB.esc(JSON.stringify(input, null, 2))}</pre>`}
        ${event.tool === 'Bash' && input.description ? `<p class="muted small">${WB.esc(input.description)}</p>` : ''}`;
      actions = `<button class="button primary" data-allow>Allow</button>
        ${event.canAlways ? '<button class="button" data-always title="Allow this and similar calls from now on">Always allow</button>' : ''}
        <button class="button" data-deny>Deny</button>
        <input class="deny-note" placeholder="Or tell Claude what to do instead">
        <button class="button" data-deny-note>Send</button>`;
    }
    const asking = event.tool === 'AskUserQuestion';
    const title = asking ? 'Claude asks' : event.tool === 'ExitPlanMode' ? 'Claude has a plan' : `Allow ${WB.esc(event.tool)}?`;
    const kind = asking ? ' ask' : event.tool === 'ExitPlanMode' ? ' plan-card' : '';
    return `<div class="permission${kind}" data-request="${WB.esc(event.requestId)}"${asking ? ' data-ask-card' : ''}>
      <div class="permission-title">${title}${asking ? `<span class="q-progress" data-q-progress>${WB.questions.progress(input)}</span>` : ''}</div>
      ${body}
      <div class="permission-actions">${actions}</div>
    </div>`;
  }

  function markAnswered(event) {
    const card = log().querySelector(`[data-request="${CSS.escape(event.requestId)}"]`);
    if (!card) return;
    const tool = chat.cards.get(event.requestId)?.tool;
    const allowed = tool === 'AskUserQuestion' ? 'Answered' : tool === 'ExitPlanMode' ? 'Plan approved' : event.always ? 'Always allowed' : 'Allowed';
    const denied = tool === 'AskUserQuestion' ? 'Skipped' : event.message ? `Answered: ${event.message}` : 'Denied';
    const label = { allow: allowed, deny: denied, cancelled: 'No longer needed: the chat stopped' }[event.behavior] || event.behavior;
    card.classList.add('answered');
    if (tool === 'AskUserQuestion' && event.behavior === 'allow' && event.answers) {
      card.querySelector('.permission-title').textContent = 'You answered';
      card.querySelector('.q-form').outerHTML = WB.questions.summary(chat.cards.get(event.requestId).input, event.answers);
      card.querySelector('.permission-actions').remove();
      return;
    }
    const isPlainAllow = event.behavior === 'allow' && !['AskUserQuestion', 'ExitPlanMode'].includes(chat.cards.get(event.requestId)?.tool);
    if (isPlainAllow) {
      card.remove();
      return;
    }
    if (event.behavior !== 'allow') {
      card.outerHTML = `<div class="notice">${WB.esc(card.querySelector('.permission-title').textContent.replace('?', ''))}: ${WB.esc(label)}</div>`;
      return;
    }
    card.querySelector('.permission-actions').innerHTML = `<span class="muted small">${WB.esc(label)}</span>`;
    card.querySelectorAll('.q-option, input, textarea').forEach((input) => { input.disabled = true; });
  }

  async function answer(requestId, payload) {
    try {
      await WB.api('/api/chat/answer', { chatId: chat.id, requestId, ...payload });
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
  }

  function onLogClick(event) {
    const again = event.target.closest('[data-rerun]');
    if (again) {
      event.preventDefault();
      return rerun(Number(again.dataset.rerun));
    }
    const card = event.target.closest('.permission');
    if (!card || card.classList.contains('answered')) return;
    const requestId = card.dataset.request;
    const request = chat.cards.get(requestId);
    const target = event.target.closest('button');
    if (!target) return;

    if (target.hasAttribute('data-allow')) return answer(requestId, { behavior: 'allow' });
    if (target.hasAttribute('data-always')) return answer(requestId, { behavior: 'allow', always: true });
    if (target.hasAttribute('data-deny')) return answer(requestId, { behavior: 'deny' });
    if (target.hasAttribute('data-deny-note')) {
      const note = card.querySelector('.deny-note').value.trim();
      if (!note) return card.querySelector('.deny-note').focus();
      return answer(requestId, { behavior: 'deny', message: note });
    }
    if (target.hasAttribute('data-answer-questions')) {
      const answers = WB.questions.answers(card, request.input);
      if (!answers) return WB.toast('Answer every question first.', 'error');
      return answer(requestId, { behavior: 'allow', answers });
    }
    if (target.hasAttribute('data-skip-questions')) return answer(requestId, { behavior: 'deny', message: SKIPPED });
  }

  // Sending

  // A message sent while the first one is still starting a new chat waits for it and goes to that chat.
  let starting = null;
  async function startChat(ticket, text, images, refs) {
    if (place()) {
      const scope = WB.chatScope;
      const { chatId } = await WB.api(`/api/${scope}/chat`, { text, images, refs, mode: chat.newChatMode });
      connect(chatId);
      WB.emit('place-chat-started', scope);
    } else {
      const { chatId } = await WB.api('/api/chat/new', WB.ticketBody(ticket, { text, images, refs, mode: chat.newChatMode }));
      connect(chatId);
      WB.reloadWorkspace();
    }
  }

  // `images` are ids of pasted images (images.js) to send with the text; `refs` its @ mentions (mentions.js).
  WB.sendToChat = async (text, images = [], refs = []) => {
    const ticket = WB.selectedTicket();
    if ((!text.trim() && !images.length) || (!place() && !ticket)) return;
    try {
      if (!chat.id && starting) await starting.catch(() => {});
      if (chat.id) {
        await WB.api('/api/chat/send', { chatId: chat.id, text, images, refs });
      } else {
        starting = startChat(ticket, text, images, refs);
        try {
          await starting;
        } finally {
          starting = null;
        }
      }
      if (!place()) WB.togglePanel('chat', false);
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      throw error;
    }
  };

  async function onSubmit(event) {
    event.preventDefault();
    const input = WB.$('chat-input');
    const text = input.value.trim();
    if (!text && !WB.images.count(input)) return;
    const refs = WB.mentions.refs(input);
    input.value = '';
    WB.fitHeight(input);
    followFromBottom();
    try {
      const images = await WB.images.ready(input);
      if (!text && !images.length) return;
      await WB.sendToChat(text, images, refs);
      WB.images.clear(input);
    } catch {
      input.value = text;
      WB.fitHeight(input);
    }
  }

  WB.on('ready', () => {
    reappears.observe(log());
    watchScrolling();
    WB.$('chat-form').addEventListener('submit', onSubmit);
    WB.$('chat-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        WB.$('chat-form').requestSubmit();
      }
    });
    WB.$('chat-stop').addEventListener('click', () => WB.api('/api/chat/stop', { chatId: chat.id }).catch(() => undefined));
    WB.$('chat-new').addEventListener('click', () => {
      connect(null);
      chat.chosenByTicket.set(context().key, NEW_CHAT);
      WB.$('chat-input').focus();
    });
    WB.$('chat-picker').addEventListener('change', (event) => {
      const value = event.target.value;
      connect(value || null);
    });
    // The mode you pick last is what new chats start in, here and from Start work.
    WB.$('chat-mode').addEventListener('change', async (event) => {
      chat.newChatMode = event.target.value;
      localStorage.setItem('workbench.chatMode', chat.newChatMode);
      if (chat.id) {
        await WB.api('/api/chat/mode', { chatId: chat.id, mode: event.target.value }).catch((error) => WB.toast(WB.esc(error.message), 'error'));
      }
    });
    log().addEventListener('click', onLogClick);
    WB.$('chat-blocker').addEventListener('click', (event) => {
      const action = event.target.dataset.blocker;
      if (action === 'new-chat') WB.$('chat-new').click();
      else if (action) WB.runWorkspaceAction(action);
    });
    log().addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target.classList.contains('deny-note')) {
        event.preventDefault();
        event.target.closest('.permission').querySelector('[data-deny-note]').click();
      }
    });
  });

  // Another view (the agent map) opens one chat: its ticket (or place) first, then that chat once its list is in.
  // target: { key: '<projectId>-<iid>' or a place's scope, chatId }
  WB.newChatMode = () => chat.newChatMode;
  WB.setNewChatMode = (mode) => {
    chat.newChatMode = mode;
    localStorage.setItem('workbench.chatMode', mode);
    if (!chat.id) WB.$('chat-mode').value = mode;
  };

  WB.openChat = (target) => {
    chat.pending = target;
    WB.togglePanel('chat', false);
    const at = WB.CHAT_PLACES[target.key];
    if (at) {
      if (location.hash !== `#${at.view}`) location.hash = `#${at.view}`;
      else applyPending();
      return;
    }
    const [projectId, iid] = target.key.split('-');
    const hash = `#t/${projectId}/${iid}`;
    if (location.hash !== hash) location.hash = hash;
    if (WB.state.workspace?.key === target.key) applyPending();
  };

  function applyPending() {
    const wanted = chat.pending;
    const { key, chats } = context();
    if (!wanted || wanted.key !== key) return false;
    // A chat asked for from another view may not be in the list yet: keep asking until it is.
    if (wanted.chatId && !chats.some((c) => c.id === wanted.chatId)) return false;
    chat.pending = null;
    if (wanted.chatId) {
      if (chat.id !== wanted.chatId) connect(wanted.chatId);
      return true;
    }
    return false;
  }

  WB.on('ticket-selected', () => {
    if (place()) return;
    chat.source?.close();
    chat.id = null;
    log().innerHTML = '';
    setState(null);
  });

  // The panel moved between the Tickets view and a place: show that place's chosen (or latest) chat.
  WB.on('chat-scope-changed', () => {
    if (applyPending()) return;
    const { key, chats } = context();
    const wanted = chat.chosenByTicket.get(key);
    const next = wanted === NEW_CHAT ? null : chats.find((c) => c.id === wanted) || chats[0];
    connect(next ? next.id : null);
  });

  // The panel lives in the Tickets view; a place's view borrows it while open.
  let home = null;
  WB.borrowChat = (slot, scope) => {
    const panel = WB.$('chat');
    home = { parent: panel.parentNode, next: panel.nextSibling };
    slot.append(panel);
    WB.chatScope = scope;
    WB.emit('chat-scope-changed');
  };

  WB.returnChat = () => {
    const panel = WB.$('chat');
    if (home) home.parent.insertBefore(panel, home.next);
    home = null;
    WB.chatScope = 'ticket';
    WB.emit('chat-scope-changed');
  };

  // A place's chat list came in (its view polls it): { scope, info }.
  WB.on('place-loaded', ({ scope, info }) => {
    if (WB.chatScope !== scope) return;
    if (applyPending()) return;
    if (chat.id && info.chats.some((c) => c.id === chat.id)) return renderPicker();
    if (!chat.id && info.chats.length && chat.chosenByTicket.get(scope) !== NEW_CHAT) return connect(info.chats[0].id);
    renderPicker();
  });

  WB.on('workspace-loaded', (ws) => {
    if (place()) return;
    if (applyPending()) return;
    const chats = ws.chats || [];
    const wanted = chat.chosenByTicket.get(ws.key);
    if (!chat.id && wanted === NEW_CHAT) return renderPicker();
    if (chat.id && (chats.some((c) => c.id === chat.id) || wanted === chat.id)) return renderPicker();
    const next = chats.find((c) => c.id === wanted) || chats[0];
    if (next) connect(next.id);
    else if (!chat.id) connect(null);
    else renderPicker();
  });

  WB.on('chat-started', (id) => {
    if (place()) return;
    WB.togglePanel('chat', false);
    if (id !== chat.id) connect(id);
    WB.reloadWorkspace();
  });
})();
