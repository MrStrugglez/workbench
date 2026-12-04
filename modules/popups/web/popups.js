// Pop-ups when an agent needs you: wherever you are in Workbench, each permission prompt or question a chat is waiting
// on shows as a card in the corner, with Allow and Deny for a permission, the question itself to answer there, and
// Open to go to the chat. A card goes when it's answered (here or anywhere else) or you close it. Not for the chat
// you're already looking at. They can be turned off in Settings → Notifications (its row is this file's) or with
// "Turn off" on a card. (The app's badge, counting everything waiting, is core's: chats.js.)

(() => {
  const STORE = 'workbench.popups';
  const dismissed = new Set();
  const notified = new Set();
  let shown = [];
  let loading = false;

  const enabled = () => localStorage.getItem(STORE) !== 'off';

  function setEnabled(on) {
    localStorage.setItem(STORE, on ? 'on' : 'off');
    if (!on) render([]);
  }

  const host = () => {
    let element = WB.$('popups');
    if (!element) {
      element = document.createElement('div');
      element.id = 'popups';
      element.className = 'popups';
      element.setAttribute('aria-live', 'polite');
      element.addEventListener('click', onClick);
      document.body.append(element);
    }
    return element;
  };

  // The chat you're already looking at doesn't need a pop-up: its prompt is right there.
  function inView(item) {
    return WB.activeChatId?.() === item.chat && WB.chatVisible();
  }

  function where(item) {
    if (WB.CHAT_PLACES[item.scope]) return WB.CHAT_PLACES[item.scope].label;
    const ticket = WB.state.tickets?.find((t) => WB.ticketKey(t) === item.ticket);
    return ticket ? `#${ticket.iid} ${ticket.title}` : item.title;
  }

  function card(item) {
    const what = item.kind === 'ask'
      ? (item.tool === 'ExitPlanMode' ? 'Has a plan for you to approve' : 'Is asking you a question')
      : `Wants to use ${WB.esc(item.tool)}`;
    const asking = Boolean(item.input?.questions?.length);
    const many = item.input?.questions?.length > 1;
    const actions = item.kind === 'permission'
      ? `<button class="button small primary" data-pop-answer="allow">Allow</button><button class="button small" data-pop-answer="deny">Deny</button>
         <button class="button small" data-pop-open>Open</button>`
      : asking
        ? `<button class="button small primary" data-q-send data-pop-send disabled>Send ${many ? 'answers' : 'answer'}</button>
           <button class="button small" data-pop-open>Open chat</button><span class="q-progress" data-q-progress>${WB.questions.progress(item.input)}</span>`
        : '<button class="button small primary" data-pop-open>Answer</button>';
    return `<div class="popup${item.kind === 'ask' ? ' ask' : ''}" data-request="${WB.esc(item.requestId)}" data-chat="${WB.esc(item.chat)}"${asking ? ' data-ask-card' : ''}>
      <div class="popup-gloop">${WB.gloop.html('waiting', { size: 34, seed: WB.gloop.seedOf(item.chat) })}</div>
      <div class="popup-body">
        <div class="popup-where" title="${WB.esc(where(item))}">${WB.esc(where(item))}</div>
        <div class="popup-what">${what}</div>
        ${item.kind === 'permission' && item.label ? `<div class="popup-detail" title="${WB.esc(item.label)}">${WB.esc(item.label)}</div>` : ''}
        ${asking ? `<div class="popup-form">${WB.questions.form(item.input)}</div>` : ''}
        <div class="popup-actions">${actions}<button class="link-button small popup-off" data-pop-off>Turn off pop-ups</button></div>
      </div>
      <button class="icon-button popup-close" data-pop-close title="Close (it stays waiting in its chat)"><svg class="icon"><use href="#i-x"/></svg></button>
    </div>`;
  }

  // Keeps the cards that are still waiting (so their Gloops keep moving), adds new ones, and lets answered ones go.
  function render(items) {
    shown = items;
    const element = host();
    const wanted = new Set(items.map((item) => item.requestId));
    for (const existing of element.querySelectorAll('.popup')) {
      if (!wanted.has(existing.dataset.request)) leave(existing);
    }
    for (const item of items) {
      if (element.querySelector(`.popup[data-request="${CSS.escape(item.requestId)}"]`)) continue;
      element.insertAdjacentHTML('beforeend', card(item));
    }
  }

  function leave(element) {
    if (element.classList.contains('popup-leaving')) return;
    element.classList.add('popup-leaving');
    setTimeout(() => element.remove(), 220);
  }

  async function refresh(chats) {
    if (!enabled() || loading) return;
    if (!chats.some((chat) => chat.waiting > 0)) return render([]);
    loading = true;
    try {
      const items = (await WB.api('/api/waiting')).filter((item) => !dismissed.has(item.requestId) && !inView(item));
      for (const item of items) {
        if (notified.has(item.requestId)) continue;
        notified.add(item.requestId);
        if (document.hidden) WB.notify('Claude needs you', `${where(item)}: ${item.kind === 'ask' ? (item.input?.questions?.[0]?.question || 'a question') : `allow ${item.tool}?`}`);
      }
      render(items);
    } catch {
    } finally {
      loading = false;
    }
  }

  async function onClick(event) {
    const popup = event.target.closest('.popup');
    if (!popup) return;
    const item = shown.find((i) => i.requestId === popup.dataset.request);
    if (!item) return;
    const answer = event.target.closest('[data-pop-answer], [data-pop-send]');
    if (answer) {
      const payload = answer.dataset.popAnswer ? { behavior: answer.dataset.popAnswer } : { behavior: 'allow', answers: WB.questions.answers(popup, item.input) };
      if (payload.answers === null) return;
      popup.classList.add('sending');
      popup.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      try {
        await WB.api('/api/chat/answer', { chatId: item.chat, requestId: item.requestId, ...payload });
        dismissed.add(item.requestId);
        leave(popup);
        WB.emit('chats-changed');
      } catch (error) {
        WB.toast(WB.esc(error.message), 'error');
        popup.classList.remove('sending');
        popup.querySelectorAll('button').forEach((button) => { button.disabled = false; });
      }
      return;
    }
    if (event.target.closest('[data-pop-open]')) {
      dismissed.add(item.requestId);
      leave(popup);
      WB.openChat({ key: WB.CHAT_PLACES[item.scope] ? item.scope : item.ticket, chatId: item.chat });
      return;
    }
    if (event.target.closest('[data-pop-close]')) {
      dismissed.add(item.requestId);
      leave(popup);
      return;
    }
    if (event.target.closest('[data-pop-off]')) {
      setEnabled(false);
      WB.toast('Pop-ups are off. Turn them back on in Settings.');
    }
  }

  WB.fill('settings.rows.notifications', {
    id: 'popups',
    order: 10,
    html: ({ toggle }) => toggle('popups', enabled(), 'Pop up when an agent needs you',
      "A card in the corner with Allow and Deny, wherever you are. Not for the chat you're looking at."),
    change(target) {
      if (target.dataset.toggle === 'popups') setEnabled(target.checked);
    },
  });
  WB.on('chats-loaded', refresh);
})();
