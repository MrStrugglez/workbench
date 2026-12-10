// Pop-ups when an agent needs you: wherever you are in Workbench, each permission prompt or question a chat is waiting
// on shows as a card in the corner, with Allow and Deny for a permission, the question itself to answer there, and
// Open to go to the chat. A card goes when it's answered (here or anywhere else) or you close it. Not for the chat
// you're already looking at. They can be turned off in Settings → Notifications (its row is this file's) or with
// "Turn off" on a card. (The app's badge, counting everything waiting, is core's: chats.js.)

(() => {
  const { html, signal, useState, useEffect, useLayoutEffect, useRef, useMemo, useAction, Html, Icon, mount } = WB.ui;
  const STORE = 'workbench.popups';
  const LEAVE_MS = 220;

  // What's waiting, asked again each time the chats say something is (a newer ask overtakes one still out, so an
  // answer from before can't bring back a card answered since). Only the chats ask for it: nothing here watches it
  // (watching would ask on its own), the cards just read its state.
  const waiting = WB.resource('popups waiting', { url: '/api/waiting' });
  const enabled = signal(localStorage.getItem(STORE) !== 'off');
  const dismissed = signal(new Set());
  const notified = new Set();

  function setEnabled(on) {
    localStorage.setItem(STORE, on ? 'on' : 'off');
    enabled.value = on;
  }

  const dismiss = (requestId) => { dismissed.value = new Set([...dismissed.value, requestId]); };

  // The chat you're already looking at doesn't need a pop-up: its prompt is right there.
  const inView = (item) => WB.activeChatId?.() === item.chat && WB.chatVisible();

  function where(item) {
    if (WB.CHAT_PLACES[item.scope]) return WB.CHAT_PLACES[item.scope].label;
    const ticket = WB.state.tickets?.find((t) => WB.ticketKey(t) === item.ticket);
    return ticket ? `#${ticket.iid} ${ticket.title}` : item.title;
  }

  function refresh(chats) {
    if (!enabled.value) return;
    if (!chats.some((chat) => chat.waiting > 0)) {
      if (waiting.get().data?.length !== 0) waiting.set([]);
      return;
    }
    waiting.reload().catch((error) => WB.quiet(error, 'the pop-ups'));
  }

  // A Mac notification for each new one while Workbench isn't in front.
  function notifyNew({ data }) {
    for (const item of data || []) {
      if (notified.has(item.requestId) || dismissed.peek().has(item.requestId) || inView(item)) continue;
      notified.add(item.requestId);
      if (document.hidden && enabled.peek()) {
        WB.notify('Claude needs you', `${where(item)}: ${item.kind === 'ask' ? (item.input?.questions?.[0]?.question || 'a question') : `allow ${item.tool}?`}`);
      }
    }
  }

  function Actions({ item, asking, many, send, card, sending }) {
    const go = () => {
      dismiss(item.requestId);
      WB.openChat({ key: WB.CHAT_PLACES[item.scope] ? item.scope : item.ticket, chatId: item.chat });
    };
    const answer = (payload) => () => send.run(payload);
    const sendAnswers = () => {
      const answers = WB.questions.answers(card.current, item.input);
      if (answers !== null) send.run({ behavior: 'allow', answers });
    };
    const off = () => {
      setEnabled(false);
      WB.toast('Pop-ups are off. Turn them back on in Settings.');
    };
    let actions;
    if (item.kind === 'permission') {
      actions = html`<button class="button small primary" disabled=${sending} onClick=${answer({ behavior: 'allow' })}>Allow</button>
        <button class="button small" disabled=${sending} onClick=${answer({ behavior: 'deny' })}>Deny</button>
        <button class="button small" disabled=${sending} onClick=${go}>Open</button>`;
    } else if (asking) {
      // Send starts disabled; questions.js wakes it once every question is answered.
      actions = html`<button class="button small primary" data-q-send data-pop-send disabled=${sending} aria-busy=${sending ? 'true' : null}
          onClick=${sendAnswers}>Send ${many ? 'answers' : 'answer'}</button>
        <button class="button small" disabled=${sending} onClick=${go}>Open chat</button>
        <${Html} tag="span" class="q-progress" data-q-progress html=${WB.esc(WB.questions.progress(item.input))} />`;
    } else {
      actions = html`<button class="button small primary" disabled=${sending} onClick=${go}>Answer</button>`;
    }
    return html`<div class="popup-actions">${actions}<button class="link-button small popup-off" onClick=${off}>Turn off pop-ups</button></div>`;
  }

  function Card({ item, leaving }) {
    const card = useRef(null);
    const asking = Boolean(item.input?.questions?.length);
    const many = item.input?.questions?.length > 1;
    const send = useAction(async (payload) => {
      await WB.api('/api/chat/answer', { chatId: item.chat, requestId: item.requestId, ...payload });
      dismiss(item.requestId);
      WB.emit('chats-changed');
    });
    useEffect(() => {
      if (send.error) WB.toast(WB.esc(send.error.message), 'error');
    }, [send.error]);
    useLayoutEffect(() => {
      const button = card.current.querySelector('[data-q-send]');
      if (button) button.disabled = true;
    }, []);
    // Made once, so the Gloop keeps moving and the form keeps what you picked across updates.
    const gloop = useMemo(() => WB.gloop.html('waiting', { size: 34, seed: WB.gloop.seedOf(item.chat) }), [item.chat]);
    const form = useMemo(() => (asking ? WB.questions.form(item.input) : ''), [item.requestId]);
    const what = item.kind === 'ask'
      ? (item.tool === 'ExitPlanMode' ? 'Has a plan for you to approve' : 'Is asking you a question')
      : `Wants to use ${item.tool}`;
    const place = where(item);
    const className = `popup${item.kind === 'ask' ? ' ask' : ''}${send.busy ? ' sending' : ''}${leaving ? ' popup-leaving' : ''}`;
    return html`<div class=${className} ref=${card} data-request=${item.requestId} data-chat=${item.chat} data-ask-card=${asking ? '' : null}>
      <${Html} class="popup-gloop" html=${gloop} />
      <div class="popup-body">
        <div class="popup-where" title=${place}>${place}</div>
        <div class="popup-what">${what}</div>
        ${item.kind === 'permission' && item.label ? html`<div class="popup-detail" title=${item.label}>${item.label}</div>` : null}
        ${asking ? html`<${Html} class="popup-form" html=${form} />` : null}
        <${Actions} item=${item} asking=${asking} many=${many} send=${send} card=${card} sending=${send.busy} />
      </div>
      <button class="icon-button popup-close" data-pop-close data-not-an-answer title="Close (it stays waiting in its chat)"
        disabled=${send.busy} onClick=${() => dismiss(item.requestId)}><${Icon} name="x" /></button>
    </div>`;
  }

  // Keeps the cards that are still waiting (so their Gloops keep moving and their forms what you picked), adds new
  // ones, and lets the others go with a moment's slide.
  function Popups() {
    const { data } = waiting.state.value;
    const items = enabled.value ? (data || []).filter((item) => !dismissed.value.has(item.requestId) && !inView(item)) : [];
    const [, setTick] = useState(0);
    const leaving = useRef(new Map());
    const drawn = useRef([]);
    // Worked out while drawing, so a card that goes never vanishes for a frame before it slides out.
    const current = new Map(items.map((item) => [item.requestId, item]));
    for (const item of drawn.current) {
      const id = item.requestId;
      if (current.has(id) || leaving.current.has(id)) continue;
      const entry = { item };
      leaving.current.set(id, entry);
      setTimeout(() => {
        if (leaving.current.get(id) !== entry) return;
        leaving.current.delete(id);
        drawn.current = drawn.current.filter((other) => other.requestId !== id);
        setTick((n) => n + 1);
      }, LEAVE_MS);
    }
    current.forEach((_, id) => leaving.current.delete(id));
    // Cards keep their places: the ones on show (or leaving) in their order, then the new ones.
    const kept = drawn.current.map((item) => current.get(item.requestId) || leaving.current.get(item.requestId)?.item).filter(Boolean);
    const keptIds = new Set(kept.map((item) => item.requestId));
    drawn.current = [...kept, ...items.filter((item) => !keptIds.has(item.requestId))];
    return drawn.current.map((item) => html`<${Card} key=${item.requestId} item=${item} leaving=${!current.has(item.requestId)} />`);
  }

  WB.fill('settings.rows.notifications', {
    id: 'popups',
    order: 10,
    html: ({ toggle }) => toggle('popups', enabled.value, 'Pop up when an agent needs you',
      "A card in the corner with Allow and Deny, wherever you are. Not for the chat you're looking at."),
    change(target) {
      if (target.dataset.toggle === 'popups') setEnabled(target.checked);
    },
  });

  WB.on('ready', () => {
    const host = document.createElement('div');
    host.id = 'popups';
    host.className = 'popups';
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
    mount(host, Popups, {}, 'the pop-ups');
    WB.ui.effect(() => notifyNew(waiting.state.value));
  });
  WB.on('chats-loaded', refresh);
})();
