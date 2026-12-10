// One thread, alike in the diff and in the list: what was said, whose move it is, and what you can do (WB.reviewPage.Thread).
//   Thread({ desk, thread, gone, listed })   gone: its line isn't in the diff any more; listed: in the list, where a resolved one is open
// Only a press on a button here posts on GitLab or asks Claude. [data-resolve] is what E presses on a private one; on GitLab's the
// same key only moves to [data-settle]. [data-answer] is where A goes.

(() => {
  const { html, useMemo, Html, Icon, Ago, Arm, ActButton, PublicButton } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const G = R.going;
  const { Words, Trouble } = R;
  const NO_REPLY = { body: '', images: [] };
  const SAYS = { answer: null, back: 'Claude answered', next: 'goes with your next review', out: 'with Claude now', last: 'you answered last' };
  const DRAFTS = 'Writes a reply in the box, for you to change. Nobody sees it until you press Reply on GitLab.';
  const FIXES = 'Changes the code, or tells you why not. Only you see the answer: nothing goes to GitLab.';

  const initials = (name) => name.split(/\s+/).map((word) => word[0]).slice(0, 2).join('');
  const cardOf = (element) => element?.closest('[data-thread]');
  const toWords = (id) => G.whenDrawn(() => document.querySelector(`[data-thread="${CSS.escape(id)}"] textarea`), G.focus);

  const Message = ({ message }) => html`<div class="cr-msg">
    ${message.who === 'Claude' ? html`<span class="cr-face cr-claude"></span>` : html`<span class="cr-face">${initials(message.who)}</span>`}
    <div><b>${message.who}</b>${message.at ? html` <span class="muted small"><${Ago} at=${message.at} /></span>` : null}${message.draft ? html` <span class="muted small">goes with your next review</span>` : null}
      <${Html} class="markdown" html=${WB.markdown(message.body)} />
      ${message.images?.length ? html`<${Html} class="shots-wrap" html=${WB.images.html(message.images)} />` : null}</div>
  </div>`;

  function Working() {
    const drawn = useMemo(() => WB.gloop.html('working', { size: 18 }), []);
    return html`<${Html} tag="span" class="cr-working" html=${drawn} />`;
  }

  function says(desk, thread) {
    if (thread.state === 'done') return thread.by ? `resolved by ${thread.by}` : thread.kind === 'gitlab' && !thread.resolved ? 'answered' : 'resolved';
    if (thread.kind === 'gitlab') return thread.state === 'last' ? SAYS.last : `everyone on !${desk.mr.value} reads this`;
    return thread.suggested ? 'Claude suggests' : SAYS[thread.state];
  }

  // Private


  function Resolve({ desk, thread }) {
    const resolve = () => {
      if (R.hasWords(desk.replies.peek()[thread.id])) {
        WB.toast('Your reply isn’t added yet. Add or delete it first.');
        toWords(thread.id);
        return undefined;
      }
      return G.dealt(desk, thread, () => desk.talk.change('resolve', { id: thread.id }), { says: 'Resolved', undo: () => desk.talk.change('reopen', { id: thread.id }) });
    };
    return html`<${ActButton} class="button" icon="check" act=${`review resolve ${desk.key} ${thread.id}`} task=${desk.talk.trying(thread.id, resolve)} error="beside" data-resolve title="E">Resolve<//>`;
  }

  function Remove({ desk, thread }) {
    const remove = async () => {
      const undo = await desk.talk.remove(thread);
      WB.toast(thread.messages.some((message) => message.draft) ? 'Reply deleted' : 'Comment deleted', 'info', { undo: () => undo().catch((error) => WB.toast(WB.esc(error.message), 'error')) });
      G.focus(document.querySelector(`[data-thread="${CSS.escape(thread.id)}"]`) || document.querySelector(desk.listing.peek() ? '.cr-cards' : '.cr-paper'));
    };
    return html`<${ActButton} class="cr-quiet-button" act=${`review remove ${desk.key} ${thread.id}`} task=${desk.talk.trying(thread.id, remove)} error="beside" data-remove>Delete<//>`;
  }

  function PrivateActs({ desk, thread }) {
    const trying = (action) => desk.talk.trying(thread.id, () => desk.talk.change(action, { id: thread.id }));
    if (thread.state === 'done') return desk.merged.value ? null : html`<${ActButton} class="button" task=${trying('reopen')} error="beside">Open again<//>`;
    if (thread.state === 'next') return desk.merged.value ? null : html`<${Remove} desk=${desk} thread=${thread} />`;
    const resolve = html`<${Resolve} desk=${desk} thread=${thread} />`;
    if (desk.merged.value) return resolve;
    if (thread.state === 'out' && T.chatLook(desk.key) === 'working') return html`<${Working} />`;
    return html`${thread.suggested ? html`<${ActButton} class="button" task=${trying('keep')} error="beside">Add to review<//>` : null}
      <button type="button" class="button" data-answer title="A" onClick=${() => { desk.writeReply(thread.id, {}); toWords(thread.id); }}>Reply</button>${resolve}`;
  }

  function PrivateReply({ desk, thread, reply }) {
    const busy = desk.talk.doing.value[thread.id];
    const add = async () => {
      await R.imagesIn(`[data-thread="${CSS.escape(thread.id)}"] [data-box="reply"]`);
      if (!R.hasWords(desk.replies.peek()[thread.id])) return toWords(thread.id);
      return G.dealt(desk, thread, () => desk.talk.addReply(thread), {});
    };
    const drop = (event) => {
      const card = cardOf(event.currentTarget);
      desk.dropReply(thread.id);
      G.focus(card);
      if (R.hasWords(reply)) {
        WB.toast('Reply deleted', 'info', { undo: () => {
          if (R.hasWords(desk.replies.peek()[thread.id])) WB.toast('You have started another reply');
          else desk.writeReply(thread.id, reply);
        } });
      }
    };
    return html`<div data-box="reply"><${Words} words=${reply} write=${(change) => desk.writeReply(thread.id, change)} images busy=${busy} rows="2" placeholder="Reply to Claude" aria-label="Reply to Claude" />
      <div class="cr-acts"><${ActButton} class="button primary" act=${`review answer ${desk.key} ${thread.id}`} task=${desk.talk.trying(thread.id, add)} error="beside" busy="Adding…" data-add title="⌘ Return">Add to review<//>
        <button type="button" class="cr-quiet-button" data-drop disabled=${busy} onClick=${drop}>Delete</button></div></div>`;
  }

  // GitLab

  const offline = (desk) => (desk.unreached.value ? "GitLab can't be reached" : null);

  function Settle({ desk, thread }) {
    const on = thread.state !== 'done';
    const settle = () => {
      if (on && R.hasWords(desk.replies.peek()[thread.id])) {
        WB.toast('Your reply isn’t posted yet. Post or clear it first.');
        toWords(thread.id);
        return undefined;
      }
      if (!on) return desk.talk.settle(thread, false);
      return G.dealt(desk, thread, () => desk.talk.settle(thread, true), { says: 'Resolved on GitLab', undo: () => desk.talk.settle(thread, false) });
    };
    return html`<${ActButton} key=${on} class="button cr-outline" act=${`review settle ${desk.key} ${thread.id}`} task=${desk.talk.trying(thread.id, settle)} error="beside" data-settle data-public
      disabled=${Boolean(offline(desk))} title=${offline(desk)}>${on ? 'Resolve on GitLab' : 'Open again on GitLab'}<//>`;
  }

  function Post({ desk, thread }) {
    const post = () => {
      if (!desk.replies.peek()[thread.id]?.body.trim()) return toWords(thread.id);
      return G.dealt(desk, thread, () => desk.talk.reply(thread), { says: 'Posted on GitLab as you' });
    };
    return html`<${PublicButton} act=${`review answer ${desk.key} ${thread.id}`} task=${desk.talk.trying(thread.id, post)} error="beside" busy="Posting…" data-public
      disabled=${Boolean(offline(desk))} title=${offline(desk)}>Reply on GitLab<//>`;
  }

  // Asking for both at once, or twice, would only cross their answers.
  async function asking(desk, thread, job, task) {
    desk.drafting.value = { ...desk.drafting.peek(), [thread.id]: job };
    try {
      return await task();
    } finally {
      desk.drafting.value = { ...desk.drafting.peek(), [thread.id]: null };
    }
  }

  function Hands({ desk, thread, checkedOut }) {
    const off = Boolean(offline(desk) || desk.drafting.value[thread.id] || desk.talk.doing.value[thread.id]);
    const from = thread.from || 'a colleague';
    const draft = async () => {
      if (R.hasWords(desk.replies.peek()[thread.id])) {
        WB.toast('Your own words are still there. Clear them first.');
        toWords(thread.id);
        return;
      }
      const put = await asking(desk, thread, 'draft', () => desk.talk.draft(thread));
      if (!put) WB.toast('You wrote something meanwhile, so the draft was left out.');
      G.keepClear();
    };
    const fix = async () => {
      await asking(desk, thread, 'fix', () => desk.talk.hand(thread));
      G.keepClear();
    };
    return html`<${Arm} job="draft" about=${`a reply to ${from}`} line=${DRAFTS} task=${draft} disabled=${off} data-hand-job="draft" />
      ${thread.canHand ? html`<${Arm} job="fix" about=${`${from}’s comment`} line=${checkedOut ? FIXES : 'Check the branch out first: Claude needs its files.'} task=${fix} disabled=${off || !checkedOut} data-hand-job="fix" />` : null}
      ${desk.drafting.value[thread.id] === 'draft' ? html`<span class="muted small">Claude is writing a reply…</span>` : null}`;
  }

  // Claude's answers to you about it, which nobody else sees.
  function Aside({ thread }) {
    const isOut = thread.state === 'out';
    if (!isOut && !thread.answers.length) return null;
    return html`<div class="cr-thread cr-private cr-inner"><header><${Icon} name="lock" />Private <span class="cr-says">${isOut ? 'Claude is on it and answers here, not on GitLab' : 'Claude answered you, not GitLab'}</span>
      ${isOut ? html`<span class="spacer"></span><${Working} />` : null}</header>${thread.answers.map((message, index) => html`<${Message} key=${index} message=${message} />`)}</div>`;
  }

  function GitLabReply({ desk, thread }) {
    const reply = desk.replyTo(thread.id);
    const settle = thread.resolvable ? html`<span class="spacer"></span><${Settle} desk=${desk} thread=${thread} />` : null;
    if (desk.merged.value) return null;
    if (thread.state === 'done') return settle && html`<div class="cr-acts">${settle}</div>`;
    if (thread.state === 'last' && !reply) {
      return html`<div class="cr-acts"><button type="button" class="button" data-answer title="A" onClick=${() => { desk.writeReply(thread.id, {}); toWords(thread.id); }}>Reply again</button>${settle}</div>`;
    }
    return html`<div data-box="reply" data-public-box><${Words} words=${reply || NO_REPLY} write=${(change) => desk.writeReply(thread.id, change)} busy=${desk.talk.doing.value[thread.id]} rows="1" data-answer
        placeholder="Reply on GitLab as you" aria-label="Reply on GitLab as you" />
      <div class="cr-acts"><${Post} desk=${desk} thread=${thread} />
        ${thread.state === 'last' ? null : html`<${Hands} desk=${desk} thread=${thread} checkedOut=${desk.data.value?.checkedOut} />`}${settle}</div></div>`;
  }

  function Thread({ desk, thread, gone = false, listed = false }) {
    const isPrivate = thread.kind === 'private';
    const done = thread.state === 'done';
    const folded = done && !listed;
    const reply = isPrivate && !done ? desk.replyTo(thread.id) : null;
    const on = { 'data-thread': thread.id, 'data-state': thread.state, 'data-of': thread.kind, tabindex: -1, onFocusIn: () => { desk.at.value = thread.id; } };
    const acts = isPrivate && !reply ? html`<${PrivateActs} desk=${desk} thread=${thread} />` : null;
    const title = html`<${Icon} name=${isPrivate ? 'lock' : 'globe'} />${isPrivate ? 'Private' : 'GitLab'}
      <span class="cr-says">${says(desk, thread)}${gone ? ' · this line has changed since' : ''}</span>`;
    const body = html`<div class="cr-msgs">${thread.messages.map((message, index) => html`<${Message} key=${index} message=${message} />`)}
      ${isPrivate ? null : html`<${Aside} thread=${thread} /><${GitLabReply} desk=${desk} thread=${thread} />`}
      ${reply ? html`<${PrivateReply} desk=${desk} thread=${thread} reply=${reply} />` : null}
      ${folded && acts ? html`<div class="cr-acts">${acts}</div>` : null}<${Trouble} desk=${desk} id=${thread.id} /></div>`;
    const name = `cr-thread cr-${thread.kind}${done ? ' cr-done' : ''}`;
    if (folded) return html`<details class=${name} open=${desk.at.value === thread.id} ...${on}><summary>${title}</summary>${body}</details>`;
    return html`<div class=${name} ...${on}><header>${title}${acts ? html`<span class="spacer"></span>${acts}` : null}</header>${body}</div>`;
  }

  R.Thread = Thread;
})();
