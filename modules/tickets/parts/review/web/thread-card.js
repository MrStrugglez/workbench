// One review thread (threads.js has its shape), on the diff and on the Review tab: who and where, its state, its
// actions (each busy while it runs, so a double click does nothing twice), its body and replies, and the box you
// reply in. Private replies and edits go to your review; GitLab replies are posted on the MR, as you, and ⌘Enter in a
// GitLab box only moves you to its Post button: going public takes a deliberate press.

(() => {
  const { html, useRef, useState, useEffect, useAction, Html, Icon, Ago } = WB.ui;
  const C = () => WB.changes;
  const T = () => WB.threads;

  const lineLabel = (t) => (t.endLine && t.endLine !== t.line ? `${t.line}–${t.endLine}` : `${t.line}`);
  const When = ({ at }) => (at ? html`<span class="muted small"><${Ago} at=${at} /></span>` : null);
  const setUi = (change) => () => C().edit(change);

  function Where({ thread }) {
    if (!thread.path) return null;
    return html`<button type="button" class="link-button thread-where" data-jump title="Show it in the diff"
      onClick=${() => C().jumpTo(thread)}>${thread.path.split('/').pop()}:${lineLabel(thread)}</button>`;
  }

  // `where`: say which file and line (off the diff); `context`: the code it's on, shown above it.
  function Thread({ thread, where = false, context = null }) {
    const key = thread.key;
    const focusCard = (event) => {
      if (!event.target.closest('button, a, input, textarea, label')) event.currentTarget.focus({ preventScroll: true });
    };
    if (thread.resolved && !C().ui.value.expandedResolved.has(key)) {
      const first = thread.channel === 'gitlab' ? `${thread.raw.notes[0].author}: ${thread.raw.notes[0].body}` : thread.raw.body;
      return html`<div class=${`thread ch-${thread.channel} st-resolved collapsed`} data-thread-key=${key} tabindex="-1">
        <button type="button" class="thread-fold" data-expand onClick=${() => C().flip('expandedResolved', key, true)}>
          <${Icon} name="check" /><span class="fold-text">Resolved${thread.channel === 'gitlab' ? ' on GitLab' : ''} · ${first.split('\n')[0].slice(0, 100)}</span></button>
        ${where ? html`<${Where} thread=${thread} />` : null}
      </div>`;
    }
    return html`<div class=${`thread ch-${thread.channel} st-${thread.state}${thread.needsYou ? ' needs-you' : ''}`} data-thread-key=${key}
        tabindex="-1" onClick=${focusCard}>
      <${Head} thread=${thread} where=${where} />
      ${context}
      ${thread.channel === 'gitlab' ? html`<${GitlabBody} thread=${thread} />` : html`<${LocalBody} thread=${thread} />`}
    </div>`;
  }

  // Who a GitLab thread waits on: the last colleague in it.
  const colleague = (t) => [...t.notes].reverse().find((n) => !n.mine)?.author || 'your colleagues';

  function Head({ thread, where }) {
    const t = thread.raw;
    const isGitlab = thread.channel === 'gitlab';
    const author = isGitlab ? (t.notes[0].mine ? 'You' : t.notes[0].author) : t.status === 'suggested' ? 'Claude' : 'You';
    const chips = [];
    if (thread.needsYou) chips.push(html`<span class="chip small warn" key="needs">${t.status === 'suggested' ? 'Suggestion' : isGitlab ? 'Waiting on you' : 'Claude answered'}</span>`);
    else if (thread.waitingOn) chips.push(html`<span class="chip small" key="waiting">${isGitlab ? `Waiting on ${colleague(t)}` : t.round ? `Sent in review ${t.round}` : 'Sent'}</span>`);
    if (thread.state === 'draft') chips.push(html`<span class="chip small" key="draft">Draft · goes with your next review</span>`);
    if (thread.resolved) chips.push(html`<span class="chip small ok" key="resolved">Resolved</span>`);
    if (isGitlab) {
      const round = T().sentIn(t.short);
      if (C().ui.value.gitlabPicked.has(t.id)) chips.push(html`<span class="chip small info" key="handed">Handed to Claude</span>`);
      else if (round) chips.push(html`<span class="thread-seen" key="seen" title=${`Claude has seen it (review round ${round.number})`}><${Icon} name="check" />Claude</span>`);
    }
    return html`<div class="thread-head">
      <${T().ChannelTag} channel=${thread.channel} />
      <strong class=${`author${author === 'Claude' ? ' claude' : ''}`}>${author}</strong>
      <${When} at=${isGitlab ? t.notes[0].at : t.createdAt} />
      ${chips}
      ${where ? html`<${Where} thread=${thread} />` : null}
      <div class="thread-actions">${isGitlab ? html`<${GitlabActions} thread=${thread} />` : html`<${LocalActions} thread=${thread} />`}</div>
    </div>`;
  }

  function LocalActions({ thread }) {
    const { ActLink } = T();
    const t = thread.raw;
    const key = thread.key;
    const ui = C().ui.value;
    const ticketKey = C().ticket.value.key;
    const change = (action) => () => C().change(action, { id: key }, ticketKey);
    if (ui.editing === key) return null;
    const editButton = html`<button type="button" class="link-button" data-edit onClick=${setUi((s) => { s.editing = key; })}>Edit</button>`;
    if (t.status === 'suggested') {
      return html`${editButton}
        <${ActLink} data-keep title="Make it your comment: it goes with your next review" task=${change('keep')}>Keep<//>
        <${ActLink} class="link-button danger" data-delete task=${change('delete')}>Dismiss<//>`;
    }
    if (t.status === 'draft') return html`${editButton}<${ActLink} class="link-button danger" data-delete task=${change('delete')}>Delete<//>`;
    const reply = ui.replying === key ? null : html`<button type="button" class="link-button" data-reply onClick=${setUi((s) => { s.replying = key; })}>Reply</button>`;
    if (t.status === 'open') return html`${reply}<${ActLink} data-resolve task=${change('resolve')}>Resolve<//>`;
    return html`${reply}<${ActLink} data-reopen task=${change('reopen')}>Reopen<//>
      <button type="button" class="link-button" data-expand onClick=${() => C().flip('expandedResolved', key, false)}>Hide</button>`;
  }

  function GitlabActions({ thread }) {
    const t = thread.raw;
    const ui = C().ui.value;
    const handed = ui.gitlabPicked.has(t.id);
    const key = C().ticket.value.key;
    const resolve = () => WB.api('/api/gitlab/resolve', C().bodyFor(key, { thread: t.id, resolved: !t.resolved }));
    return html`${ui.replying === thread.key ? null : html`<button type="button" class="link-button" data-reply onClick=${setUi((s) => { s.replying = thread.key; })}>Reply</button>`}
      ${t.resolvable ? html`<${T().ActLink} data-gitlab-resolve=${t.resolved ? 'false' : 'true'} task=${resolve} then=${[C().threads.value]}
          busy=${t.resolved ? 'Reopening…' : 'Resolving…'} title=${t.resolved ? 'Reopen the thread on GitLab' : 'Resolve the thread on GitLab'}>${t.resolved ? 'Reopen' : 'Resolve'}<//>` : null}
      <button type="button" class="link-button" data-hand onClick=${() => C().flip('gitlabPicked', t.id)}
        title=${handed ? 'Don\'t send it to Claude' : 'Send it to Claude with your next GitLab feedback, to fix the code or explain: Claude never answers on GitLab'}>${handed ? 'Take back from Claude' : 'Hand to Claude'}</button>
      ${thread.resolved ? html`<button type="button" class="link-button" data-expand onClick=${() => C().flip('expandedResolved', thread.key, false)}>Hide</button>` : null}
      <a class="link-button" href=${t.webUrl} target="_blank" rel="noopener" title="Open on GitLab"><${Icon} name="external" /></a>`;
  }

  const Shots = ({ images }) => (images?.length ? html`<${Html} class="shots-wrap" html=${WB.images.html(images)} />` : null);

  function LocalBody({ thread }) {
    const t = thread.raw;
    const ui = C().ui.value;
    return html`
      ${ui.editing === thread.key ? html`<${EditBox} thread=${thread} />` : html`<${Html} class="thread-body markdown" html=${WB.markdown(t.body)} /><${Shots} images=${t.images} />`}
      ${t.replies.map((reply, index) => html`<${Reply} key=${`${reply.at}|${reply.who}`} reply=${reply} index=${index} thread=${thread} />`)}
      ${ui.replying === thread.key ? html`<${ReplyBox} thread=${thread} />` : null}`;
  }

  function Reply({ reply, index, thread }) {
    const { RESOLVING, ActLink } = T();
    const key = C().ticket.value.key;
    return html`<div class=${`reply ${reply.who}`}>
      <div class="reply-head">
        <strong class=${`author${reply.who === 'claude' ? ' claude' : ''}`}>${reply.who === 'claude' ? 'Claude' : 'You'}</strong>
        ${reply.verdict ? html`<span class=${`chip small ${RESOLVING.includes(reply.verdict) ? 'ok' : 'warn'}`}>${reply.verdict}</span>` : null}
        ${reply.draft ? html`<span class="chip small">Draft</span>` : html`<${When} at=${reply.at} />`}
        ${reply.draft ? html`<${ActLink} class="link-button danger" data-delete-reply=${index}
            task=${() => C().change('delete-reply', { id: thread.key, index }, key)}>Delete<//>` : null}
      </div>
      <${Html} class="markdown" html=${WB.markdown(reply.body)} /><${Shots} images=${reply.images} />
    </div>`;
  }

  // Editing a private comment (or Claude's suggestion, which keeping makes yours).
  function EditBox({ thread }) {
    const { RunButton, ActError, onSubmitKey } = T();
    const input = useRef(null);
    const key = C().ticket.value.key;
    const suggested = thread.state === 'suggested';
    const save = useAction(async () => {
      await C().change(suggested ? 'keep' : 'edit', { id: thread.key, body: input.current.value }, key);
      C().edit((s) => { s.editing = null; });
    });
    useEffect(() => {
      input.current.value = thread.raw.body;
      input.current.focus();
    }, []);
    return html`<textarea ref=${input} class="comment-input" data-edit-input rows="4" onKeyDown=${onSubmitKey(save.run)}></textarea>
      <div class="form-actions">
        <button type="button" class="button small" data-cancel-thread onClick=${setUi((s) => { s.editing = null; })}>Cancel</button>
        <${RunButton} action=${save} class="button small primary" data-save busy="Saving…">${suggested ? 'Keep as my comment' : 'Save'}<//>
      </div>
      <${ActError} action=${save} />`;
  }

  // A private reply to Claude: it goes with your next review.
  function ReplyBox({ thread }) {
    const { RunButton, ActError, onSubmitKey } = T();
    const input = useRef(null);
    const key = C().ticket.value.key;
    const send = useAction(async () => {
      const body = input.current.value.trim();
      const images = await WB.images.ready(input.current);
      if (!body && !images.length) return input.current.focus();
      await C().change('reply', { id: thread.key, body, images }, key);
      C().edit((s) => { s.replying = null; });
      return true;
    });
    useEffect(() => input.current.focus(), []);
    return html`<div class="composer-box composer-local">
      <div><textarea ref=${input} class="comment-input" data-reply-input data-images rows="3" onKeyDown=${onSubmitKey(send.run)}
        placeholder="Reply to Claude (it goes with your next review). Paste or drop screenshots."></textarea></div>
      <div class="form-actions">
        <button type="button" class="button small" data-images-pick title="Add a screenshot (or paste or drop one in)"><${Icon} name="image" /> Image</button>
        <span class="muted small"><${Icon} name="lock" /> Private: only Claude reads it</span>
        <div class="spacer"></div>
        <button type="button" class="button small" data-cancel-thread onClick=${setUi((s) => { s.replying = null; })}>Cancel</button>
        <${RunButton} action=${send} class="button small primary" data-send-reply busy="Adding…">Add to my review<//>
      </div>
      <${ActError} action=${send} />
    </div>`;
  }

  function GitlabBody({ thread }) {
    const { RESOLVING } = T();
    const t = thread.raw;
    const [first, ...rest] = t.notes;
    const answers = C().reviewData().gitlab?.[t.short] || [];
    const useAnswer = (answer) => C().edit((s) => {
      s.replying = thread.key;
      s.prefill = { key: thread.key, body: answer.body, at: Date.now() };
    });
    return html`<${Html} class="thread-body markdown" html=${WB.markdown(first.body)} />
      ${rest.map((note) => html`<div class=${`reply${note.mine ? ' you' : ''}`} key=${note.id || note.at}>
          <div class="reply-head"><strong class="author">${note.mine ? 'You' : note.author}</strong><${When} at=${note.at} /></div>
          <${Html} class="markdown" html=${WB.markdown(note.body)} /></div>`)}
      ${answers.map((a, index) => html`<div class="private-note" key=${a.at || index} title="Claude's answer when you handed it this thread. Only you see it: it isn't on GitLab.">
          <div class="reply-head"><${Icon} name="lock" /><strong class="author claude">Claude</strong><span class="muted small">only you see this</span>
            ${a.verdict ? html`<span class=${`chip small ${RESOLVING.includes(a.verdict) ? 'ok' : 'warn'}`}>${a.verdict}</span>` : null}<${When} at=${a.at} />
            <button type="button" class="link-button use-answer" data-use-answer=${index} onClick=${() => useAnswer(a)}
              title="Start your GitLab reply from this; you edit it and post it yourself">Use in my reply</button></div>
          <${Html} class="markdown" html=${WB.markdown(a.body)} /></div>`)}
      ${C().ui.value.replying === thread.key ? html`<${GitlabReply} thread=${thread} />` : null}`;
  }

  // A reply on GitLab, as you: typed, or drafted by Claude for you to edit.
  function GitlabReply({ thread }) {
    const { RunButton, ActError } = T();
    const t = thread.raw;
    const input = useRef(null);
    const resolveBox = useRef(null);
    const key = C().ticket.value.key;
    const mr = C().ticket.value.ws?.mr;
    const [hint, setHint] = useState(`Posts on !${mr?.iid ?? ''} as you`);
    const prefill = C().ui.value.prefill;

    const post = useAction(async () => {
      const body = input.current.value.trim();
      if (!body) return input.current.focus();
      await WB.api('/api/gitlab/reply', C().bodyFor(key, { thread: t.id, body, resolve: !!resolveBox.current?.checked }));
      WB.toast(`Posted on !${mr?.iid}.`);
      C().edit((s) => { s.replying = null; });
      return true;
    }, { then: [C().threads.value] });
    const draft = useAction(async () => {
      const typed = input.current.value.trim();
      const { body } = await WB.api('/api/gitlab/draft-reply', C().bodyFor(key, { thread: t.id, hint: typed.length < 160 ? typed : '', draft: typed.length >= 160 ? typed : '' }));
      input.current.value = body;
      WB.fitHeight?.(input.current);
      setHint('Drafted by Claude: read it before you post, as you');
      input.current.focus();
    });
    useEffect(() => input.current.focus(), []);
    useEffect(() => {
      if (prefill?.key !== thread.key) return;
      input.current.value = prefill.body;
      setHint('From Claude\'s answer: make it yours before you post');
      input.current.focus();
    }, [prefill?.at]);
    const toPost = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return;
      event.preventDefault();
      input.current.closest('.composer-box').querySelector('[data-post-reply]')?.focus();
    };

    return html`<div class="composer-box composer-gitlab">
      <textarea ref=${input} class="comment-input" data-gitlab-input rows="3" onKeyDown=${toPost}
        placeholder=${`Reply to ${t.notes[0].mine ? 'the thread' : t.notes[0].author} on GitLab`}></textarea>
      <div class="form-actions">
        <${RunButton} action=${draft} class="button small" data-draft-reply busy="Drafting…"
          title="Claude writes a reply for you to edit (one small request). Anything you've typed guides it. Nothing is posted until you press Post.">
          ${draft.busy ? null : html`<${Icon} name="sparkle" />`} Draft with Claude<//>
        <span class="muted small"><${Icon} name="globe" /> <span data-post-hint>${hint}</span></span>
        <div class="spacer"></div>
        ${t.resolvable && !t.resolved ? html`<label class="small check-label"><input type="checkbox" data-and-resolve ref=${resolveBox} /> and resolve</label>` : null}
        <button type="button" class="button small" data-cancel-thread onClick=${setUi((s) => { s.replying = null; })}>Cancel</button>
        <${RunButton} action=${post} class="button small primary post-gitlab" data-post-reply busy="Posting…">Post to GitLab<//>
      </div>
      <${ActError} action=${draft} /><${ActError} action=${post} />
    </div>`;
  }

  WB.threads.Thread = Thread;
})();
