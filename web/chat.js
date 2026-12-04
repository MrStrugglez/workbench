// The chat panel: a Claude chat, live. Messages, tool calls with their results, permission prompts, Claude's
// questions (AskUserQuestion) and plans to approve, all answered here. It serves one place at a time (a chat.places
// fill: the Workbench view, the general Chat view, the selected ticket): the view that shows it borrows the panel from
// its home in the frame (WB.borrowChat) and gives it back when it closes.
//
// A place is { id (its chats' scope), view, label, about, icon, placeholder (text, or (context) → text) } and, for
// one that isn't simply its view's list of chats (`many`: the ticket place), its own context(chatId) → { key, chats,
// folder, label }, owns(key), open(key), start(message) → chat id, and optional blocker(chatId), blockerAction(action),
// empty(), canSend(), sent() and doneTitle(); keyOf(chat) → its key, or null when the chat isn't this place's, and
// where(chat) → which of its keys, in words. Any place may give newLabel, what starting a chat there is called. Its
// view tells the panel when its chats came in ('place-loaded', { scope }) or its key changed ('chat-place-cleared', scope).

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
    chosenByKey: new Map(),
    newChatMode: localStorage.getItem('workbench.chatMode') || 'default',
  };

  const log = () => WB.$('chat-log');
  const NEW_CHAT = 'new';  // chosenByKey's value when you pressed New chat and haven't sent yet
  WB.activeChatId = () => chat.id;

  // Places: a place that's one view's chats gets these, so it only has to say what it is.
  function withDefaults(item) {
    return {
      context: () => {
        const info = WB.state[item.id] || {};
        return { key: item.id, chats: info.chats || [], folder: info.root, label: item.label };
      },
      owns: (key) => key === item.id,
      open: () => {
        if (location.hash === `#${item.view}`) return true;
        location.hash = `#${item.view}`;
        return false;
      },
      start: async (message) => (await WB.api(`/api/${item.id}/chat`, message)).chatId,
      ...item,
    };
  }

  const places = () => WB.slotItems('chat.places').map(withDefaults);
  WB.chatPlace = (scope) => places().find((p) => p.id === scope) || null;
  // The places that are one view's chats, by scope (the ticket place has a key per ticket, so it isn't here).
  Object.defineProperty(WB, 'CHAT_PLACES', {
    get: () => Object.fromEntries(places().filter((p) => !p.many).map((p) => [p.id, p])),
  });

  // Where the panel is: the place of the view holding it, or none while it's at home.
  WB.chatScope = null;
  const place = () => WB.chatPlace(WB.chatScope);
  const ask = (name, ...args) => (place() ? WB.callFill('chat.places', place(), name, ...args) : undefined);

  function context() {
    const found = ask('context', chat.id) || { key: null, chats: [], folder: null, label: '' };
    return { ...found, repo: found.folder };
  }

  // Where the chat runs, for its scope chip (scope.js).
  WB.chatWhere = () => ({ scope: WB.chatScope, folder: context().repo, chatId: chat.id });
  // Whether the panel is on screen (not at home, in a hidden view, or folded away).
  WB.chatVisible = () => !!place() && !document.hidden && WB.$('chat').getClientRects().length > 0;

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

  // A place can keep its chat from taking messages for now, saying why and offering a way out.
  function renderBlocker() {
    const blocker = ask('blocker', chat.id) || null;
    const input = WB.$('chat-input');
    const placeholder = place()?.placeholder;
    input.disabled = !!blocker;
    input.placeholder = blocker ? blocker.text : typeof placeholder === 'function' ? ask('placeholder', context()) : placeholder || 'Message Claude';
    WB.$('chat-blocker').innerHTML = blocker
      ? `<span>${WB.esc(blocker.text)}</span><button type="button" class="button small primary" data-blocker="${blocker.action}">${blocker.label}</button>`
      : '';
    WB.$('chat-blocker').hidden = !blocker;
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

    chat.chosenByKey.set(context().key, id);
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
    return ask('empty') || '<div class="chat-empty"><p><strong>No chat yet.</strong></p></div>';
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
          WB.notify('Claude is done', ask('doneTitle') || place()?.label || '');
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

  // What you sent, drawn by the first chat.userText fill that draws it (one that links what the message carried, say).
  function userTextHtml(text, refs) {
    for (const item of WB.slotItems('chat.userText')) {
      const html = WB.callFill('chat.userText', item, 'html', text || '', refs || []);
      if (typeof html === 'string') return html;
    }
    return WB.esc(text || '').replaceAll('\n', '<br>');
  }

  function renderUser(event) {
    const rerun = rerunButton(event);
    if (event.source === 'review' || event.source === 'start') {
      const first = event.text.split('\n')[0];
      return `<details class="msg user collapsible latest"><summary>${rerun}<span class="bubble-tag">${event.source === 'review' ? reviewKind(event.text) : 'Start'}</span>${WB.esc(first)}</summary>
        <div class="markdown">${WB.markdown(event.text)}</div>${WB.images.html(event.images)}</details>`;
    }
    return `<div class="msg user latest">${rerun}${WB.images.html(event.images)}${userTextHtml(event.text, event.refs)}</div>`;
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
  async function startChat(text, images, refs) {
    const scope = WB.chatScope;
    const chatId = await place().start({ text, images, refs, mode: chat.newChatMode });
    connect(chatId);
    WB.emit('place-chat-started', scope);
  }

  // What a message typed in `textarea` carries besides its text and images: each chat.sending fill's refs(textarea).
  WB.sendingRefs = (textarea) => WB.slotItems('chat.sending')
    .flatMap((item) => WB.callFill('chat.sending', item, 'refs', textarea) || []);

  // `images` are ids of pasted images (images.js) to send with the text; `refs` what it carries besides
  // (WB.sendingRefs), which the server's chat.incoming fills check and keep with the message.
  WB.sendToChat = async (text, images = [], refs = []) => {
    if ((!text.trim() && !images.length) || !place() || ask('canSend') === false) return;
    try {
      if (!chat.id && starting) await starting.catch(() => {});
      if (chat.id) {
        await WB.api('/api/chat/send', { chatId: chat.id, text, images, refs });
      } else {
        starting = startChat(text, images, refs);
        try {
          await starting;
        } finally {
          starting = null;
        }
      }
      ask('sent');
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
    const refs = WB.sendingRefs(input);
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
    WB.$('chat-new').addEventListener('click', WB.newChat);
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
      if (action === 'new-chat') WB.newChat();
      else if (action) ask('blockerAction', action);
    });
    log().addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target.classList.contains('deny-note')) {
        event.preventDefault();
        event.target.closest('.permission').querySelector('[data-deny-note]').click();
      }
    });
  });

  // A new chat in the panel's place, started by the first message (the + button, and New chat actions elsewhere).
  WB.newChat = () => {
    if (!place()) return;
    connect(null);
    chat.chosenByKey.set(context().key, NEW_CHAT);
    WB.$('chat-input').focus();
  };

  // Shows a chat of the panel's place that was just started elsewhere (Start work).
  WB.connectChat = (id) => {
    if (id !== chat.id) connect(id);
  };

  // Another view (the agent map) opens one chat: its place (and ticket) first, then that chat once its list is in.
  // target: { key: a place's scope or a key it owns ('<projectId>-<iid>'), chatId }
  WB.newChatMode = () => chat.newChatMode;
  WB.setNewChatMode = (mode) => {
    chat.newChatMode = mode;
    localStorage.setItem('workbench.chatMode', mode);
    if (!chat.id) WB.$('chat-mode').value = mode;
  };

  WB.openChat = (target) => {
    chat.pending = target;
    WB.togglePanel('chat', false);
    const at = places().find((p) => WB.callFill('chat.places', p, 'owns', target.key));
    if (at && WB.callFill('chat.places', at, 'open', target.key)) applyPending();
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

  function disconnect() {
    chat.source?.close();
    chat.source = null;
    chat.id = null;
    log().innerHTML = '';
    setState(null);
  }

  // The place's key changed (another ticket): its chats come with its next 'place-loaded'.
  WB.on('chat-place-cleared', (scope) => {
    if (scope === WB.chatScope) disconnect();
  });

  // The panel moved to another place: show that place's chosen (or latest) chat.
  WB.on('chat-scope-changed', () => {
    if (!place()) return disconnect();
    if (applyPending()) return;
    const { key, chats } = context();
    const wanted = chat.chosenByKey.get(key);
    const next = wanted === NEW_CHAT ? null : chats.find((c) => c.id === wanted) || chats[0];
    connect(next ? next.id : null);
  });

  // The panel's home is in the frame; a view borrows it while open, and gives it back when it closes. Something
  // else may take it then ('chat-returned'); if nothing does, it rests at home with no place.
  WB.borrowChat = (slot, scope) => {
    slot.append(WB.$('chat'));
    WB.chatScope = scope;
    WB.emit('chat-scope-changed');
  };

  WB.returnChat = () => {
    WB.$('chat-home').append(WB.$('chat'));
    WB.chatScope = null;
    WB.emit('chat-returned');
    if (!WB.chatScope) WB.emit('chat-scope-changed');
  };

  // The place's chat list came in: keep the chat you chose, or show its latest.
  WB.on('place-loaded', ({ scope }) => {
    if (WB.chatScope !== scope) return;
    if (applyPending()) return;
    const { key, chats } = context();
    const wanted = chat.chosenByKey.get(key);
    if (!chat.id && wanted === NEW_CHAT) return renderPicker();
    if (chat.id && (chats.some((c) => c.id === chat.id) || wanted === chat.id)) return renderPicker();
    const next = chats.find((c) => c.id === wanted) || chats[0];
    if (next) return connect(next.id);
    if (!chat.id && !log().children.length) return connect(null);
    return renderPicker();
  });
})();
