// Prompts in the chat log: a tool waiting for your permission, Claude's questions (AskUserQuestion, drawn by
// questions.js) and plans to approve. Each answer is sent once: the card is busy (and its questions locked) until the
// server has it, and says so beside its buttons if it failed. Answered, a card says how; a plain Allow just goes.
// Answering from the keyboard, like VS Code's prompts: a card waiting on you takes the keys when nothing else does
// (nothing is focused, or the message box is empty). Enter presses its default button (Allow, Approve plan, or Send
// once every question is answered); the arrows move through its buttons (a question's options, in questions.js).

(() => {
  const { html, Html, useAction, useEffect, useMemo, useRef, useState } = WB.ui;
  const panel = WB.chatPanel;
  const SKIPPED = 'The user skipped these questions. Carry on with your best judgement, and say what you assumed.';
  const log = () => WB.$('chat-log');

  function Body({ event }) {
    const input = event.input || {};
    const { ToolInput, showsInput } = panel.parts;
    if (event.tool === 'ExitPlanMode') return html`<${Html} class="markdown plan" html=${WB.markdown(input.plan || '')} />`;
    const showDescription = event.description && event.tool !== 'Bash' && !input.file_path;
    return html`
      ${showDescription ? html`<p class="small">${event.description}</p>` : null}
      ${input.file_path ? html`<div class="small"><code>${panel.relative(input.file_path)}</code></div>` : null}
      ${showsInput(event.tool) ? html`<${ToolInput} name=${event.tool} input=${input} />` : html`<pre class="code">${JSON.stringify(input, null, 2)}</pre>`}
      ${event.tool === 'Bash' && input.description ? html`<p class="muted small">${input.description}</p>` : null}`;
  }

  function answeredLabel(event, answered) {
    const allowed = event.tool === 'AskUserQuestion' ? 'Answered' : event.tool === 'ExitPlanMode' ? 'Plan approved' : answered.always ? 'Always allowed' : 'Allowed';
    const denied = event.tool === 'AskUserQuestion' ? 'Skipped' : answered.message ? `Answered: ${answered.message}` : 'Denied';
    return { allow: allowed, deny: denied, cancelled: 'No longer needed: the chat stopped' }[answered.behavior] || answered.behavior;
  }

  const titleOf = (event) => (event.tool === 'AskUserQuestion' ? 'Claude asks' : event.tool === 'ExitPlanMode' ? 'Claude has a plan' : `Allow ${event.tool}?`);

  // The buttons a waiting card offers, sending through `send` (busy while one is out).
  function Actions({ event, card, ready, send, busy }) {
    const note = useRef(null);
    const input = event.input || {};
    const withNote = () => {
      const text = note.current.value.trim();
      if (!text) return note.current.focus();
      return send({ behavior: 'deny', message: text });
    };
    const noteKeys = (keyEvent) => {
      if (keyEvent.key !== 'Enter') return;
      keyEvent.preventDefault();
      withNote();
    };
    const sendAnswers = () => {
      const answers = WB.questions.answers(card.current, input);
      if (!answers) return WB.toast('Answer every question first.', 'error');
      return send({ behavior: 'allow', answers });
    };
    if (event.tool === 'AskUserQuestion') {
      return html`<button class="button primary" data-q-send data-answer-questions disabled=${busy || !ready} onClick=${sendAnswers}>
          ${busy ? html`<span class="spinner"></span>` : null}Send ${input.questions?.length > 1 ? 'answers' : 'answer'}</button>
        <button class="button" data-skip-questions disabled=${busy} title="Claude carries on with its best judgement"
          onClick=${() => send({ behavior: 'deny', message: SKIPPED })}>Skip</button>`;
    }
    const plan = event.tool === 'ExitPlanMode';
    return html`<button class="button primary" data-allow disabled=${busy} onClick=${() => send({ behavior: 'allow' })}>
        ${busy ? html`<span class="spinner"></span>` : null}${plan ? 'Approve plan' : 'Allow'}</button>
      ${!plan && event.canAlways ? html`<button class="button" data-always disabled=${busy} title="Allow this and similar calls from now on"
        onClick=${() => send({ behavior: 'allow', always: true })}>Always allow</button>` : null}
      ${!plan ? html`<button class="button" data-deny disabled=${busy} onClick=${() => send({ behavior: 'deny' })}>Deny</button>` : null}
      <input class="deny-note" ref=${note} disabled=${busy} onKeyDown=${noteKeys}
        placeholder=${plan ? 'Or say what to change in the plan' : 'Or tell Claude what to do instead'} />
      <button class="button" data-deny-note disabled=${busy} onClick=${withNote}>${plan ? 'Keep planning' : 'Send'}</button>`;
  }

  function Card({ event, answered }) {
    const element = useRef(null);
    const [ready, setReady] = useState(false);
    const asking = event.tool === 'AskUserQuestion';
    const input = event.input || {};
    const form = useMemo(() => (asking ? WB.questions.form(input) : ''), [event]);
    // Sent, it stays locked until the chat says it's answered.
    const [sent, setSent] = useState(false);
    const answer = useAction(async (payload) => {
      await WB.api('/api/chat/answer', { chatId: panel.id.peek(), requestId: event.requestId, ...payload });
      setSent(true);
    });
    const busy = answer.busy || (sent && !answered);
    useEffect(() => {
      const card = element.current;
      if (!card || !asking) return undefined;
      const heard = (changed) => setReady(changed.detail.ready);
      card.addEventListener('questions-changed', heard);
      return () => card.removeEventListener('questions-changed', heard);
    }, [answered]);

    if (answered && answered.behavior === 'allow' && !asking && event.tool !== 'ExitPlanMode') return null;
    const label = answered && answeredLabel(event, answered);
    if (answered && answered.behavior !== 'allow') return html`<div class="notice">${titleOf(event).replace('?', '')}: ${label}</div>`;

    const kind = asking ? ' ask' : event.tool === 'ExitPlanMode' ? ' plan-card' : '';
    const state = `${answered ? ' answered' : ''}${busy ? ' sending' : ''}`;
    const summary = asking && answered?.answers;
    return html`<div class=${`permission${kind}${state}`} ref=${element} data-request=${event.requestId} data-ask-card=${asking ? '' : null}>
      <div class="permission-title">${summary ? 'You answered' : titleOf(event)}${asking && !summary
        ? html`<span class="q-progress" data-q-progress>${WB.questions.progress(input)}</span>` : null}</div>
      ${asking ? html`<${Html} class="chat-part" html=${summary ? WB.questions.summary(input, answered.answers) : form} />` : html`<${Body} event=${event} />`}
      ${summary ? null : html`<div class="permission-actions">${answered
        ? html`<span class="muted small">${label}</span>`
        : html`<${Actions} event=${event} card=${element} ready=${ready} send=${answer.run} busy=${busy} />`}</div>`}
      ${answer.error ? html`<div class="act-error error-text small">${answer.error.message}</div>` : null}
    </div>`;
  }

  // Keys

  function waitingCard() {
    if (!log()?.offsetParent || document.querySelector('.backdrop')) return null;
    const cards = log().querySelectorAll('.permission:not(.answered)');
    return cards[cards.length - 1] || null;
  }

  const keysAreFree = (target) => target === document.body || target === log()
    || (target === WB.$('chat-input') && !target.value.trim());

  function keyToPermission(card, event) {
    const primary = card.querySelector('.permission-actions .primary');
    if (!primary) return false;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      primary.click();
      return true;
    }
    if (!/^Arrow(Up|Down|Left|Right)$/.test(event.key)) return false;
    event.preventDefault();
    primary.focus();
    return true;
  }

  function keyInPermission(card, event) {
    if (!/^Arrow(Up|Down|Left|Right)$/.test(event.key) || event.target.matches('input, textarea')) return;
    const buttons = [...card.querySelectorAll('.permission-actions button')];
    const at = buttons.indexOf(event.target);
    if (at < 0) return;
    event.preventDefault();
    const by = /Right|Down/.test(event.key) ? 1 : -1;
    buttons[(at + by + buttons.length) % buttons.length].focus();
  }

  function answerKeys(event) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
    const card = waitingCard();
    if (!card) return;
    const inCard = card.contains(event.target);
    if (inCard && !card.hasAttribute('data-ask-card')) return keyInPermission(card, event);
    if (inCard || !keysAreFree(event.target)) return;
    const taken = card.hasAttribute('data-ask-card') ? WB.questions.keyFromOutside(card, event) : keyToPermission(card, event);
    if (taken) event.stopPropagation();
  }

  panel.parts = { ...panel.parts, Card, wireCards: () => document.addEventListener('keydown', answerKeys, true) };
})();
