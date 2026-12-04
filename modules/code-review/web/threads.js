// Review threads, on the diff and on the Review tab, in one form whichever channel they're on:
//   Private: you and Claude, kept in Workbench and never sent to GitLab (your comments, Claude's answers and
//   suggestions);
//   GitLab: you and your colleagues on the MR. You reply and resolve there from here, posted as you; Claude only ever
//   drafts text into your reply box when you ask, and its answers to a thread you hand it show under it, to you only.
// Also the review bar: sending your own review to Claude, and separately the GitLab threads you handed it.

(() => {
  const RESOLVING = ['fixed', 'done'];
  const view = () => WB.changes.view;
  const ticketBody = (extra) => WB.ticketBody(WB.selectedTicket(), extra);

  // One shape for both channels

  function fromLocal(t) {
    const sent = t.replies.filter((r) => !r.draft);
    const last = sent[sent.length - 1];
    const claudeAsks = t.status === 'open' && last?.who === 'claude' && !RESOLVING.includes(last.verdict);
    return {
      key: t.id, channel: 'local', path: t.path, side: t.side, line: t.line, endLine: t.endLine,
      anchorText: t.snippet?.length ? t.snippet[t.snippet.length - 1] : null, snippet: t.snippet || [],
      state: t.status, resolved: t.status === 'resolved', needsYou: t.status === 'suggested' || claudeAsks,
      waitingOn: t.status === 'open' && !claudeAsks ? 'Claude' : null, at: t.createdAt, raw: t,
    };
  }

  function fromGitlab(t) {
    const last = t.notes[t.notes.length - 1];
    const open = t.resolvable && !t.resolved;
    return {
      key: `gl:${t.id}`, channel: 'gitlab', path: t.path, side: t.side, line: t.line, endLine: t.line,
      anchorText: t.lineText, snippet: t.lineText != null ? [t.lineText] : [], state: t.resolved ? 'resolved' : 'open',
      resolved: t.resolved, needsYou: open && !last.mine, waitingOn: open && last.mine ? 'your colleagues' : null,
      at: t.notes[0].at, raw: t,
    };
  }

  const all = () => [...view().review.threads.map(fromLocal), ...view().gitlab.map(fromGitlab)];
  const find = (key) => all().find((t) => t.key === key);
  const needsYou = () => all().filter((t) => t.needsYou);

  const drafts = () => view().review.threads.filter((t) => t.status === 'draft').length
    + view().review.threads.reduce((sum, t) => sum + (t.status === 'suggested' ? 0 : t.replies.filter((r) => r.draft).length), 0);
  const picked = () => [...view().gitlabPicked].filter((id) => view().gitlab.some((t) => t.id === id));
  const sentIn = (short) => view().review.rounds.find((r) => (r.comments || []).includes(short));

  // Rendering

  const channelTag = (channel) => (channel === 'gitlab'
    ? `<span class="channel channel-gitlab" title="On the MR on GitLab: your colleagues see it">${WB.icon('globe')}GitLab</span>`
    : `<span class="channel channel-local" title="Only between you and Claude: never sent to GitLab">${WB.icon('lock')}Private</span>`);

  const lineLabel = (t) => (t.endLine && t.endLine !== t.line ? `${t.line}–${t.endLine}` : `${t.line}`);
  const whereButton = (t) => (t.path ? `<button type="button" class="link-button thread-where" data-jump title="Show it in the diff">${WB.esc(t.path.split('/').pop())}:${lineLabel(t)}</button>` : '');
  const when = (at) => (at ? `<span class="muted small" title="${WB.esc(new Date(at).toLocaleString())}">${WB.esc(WB.timeAgo(at))}</span>` : '');

  // `where`: say which file and line (off the diff); `context`: the code it's on, shown above it.
  function render(thread, { where = false, context = '' } = {}) {
    if (thread.resolved && !view().expandedResolved.has(thread.key)) return collapsed(thread, where);
    const body = thread.channel === 'gitlab' ? gitlabBody(thread) : localBody(thread);
    return `<div class="thread ch-${thread.channel} st-${thread.state}${thread.needsYou ? ' needs-you' : ''}" data-thread-key="${WB.esc(thread.key)}" tabindex="-1">
      ${head(thread, where)}
      ${context}
      ${body}
    </div>`;
  }

  function collapsed(thread, where) {
    const first = thread.channel === 'gitlab' ? `${thread.raw.notes[0].author}: ${thread.raw.notes[0].body}` : thread.raw.body;
    return `<div class="thread ch-${thread.channel} st-resolved collapsed" data-thread-key="${WB.esc(thread.key)}" tabindex="-1">
      <button type="button" class="thread-fold" data-expand>${WB.icon('check')}<span class="fold-text">Resolved${thread.channel === 'gitlab' ? ' on GitLab' : ''} · ${WB.esc(first.split('\n')[0].slice(0, 100))}</span></button>
      ${where ? whereButton(thread) : ''}
    </div>`;
  }

  function head(thread, where) {
    const t = thread.raw;
    const isGitlab = thread.channel === 'gitlab';
    const author = isGitlab ? (t.notes[0].mine ? 'You' : t.notes[0].author) : t.status === 'suggested' ? 'Claude' : 'You';
    const chips = [];
    if (thread.needsYou) chips.push(`<span class="chip small warn">${t.status === 'suggested' ? 'Suggestion' : isGitlab ? 'Waiting on you' : 'Claude answered'}</span>`);
    else if (thread.waitingOn) chips.push(`<span class="chip small">${isGitlab ? `Waiting on ${WB.esc(colleague(t))}` : t.round ? `Sent in review ${t.round}` : 'Sent'}</span>`);
    if (thread.state === 'draft') chips.push('<span class="chip small">Draft · goes with your next review</span>');
    if (thread.resolved) chips.push(`<span class="chip small ok">Resolved</span>`);
    if (isGitlab) {
      const round = sentIn(t.short);
      if (view().gitlabPicked.has(t.id)) chips.push('<span class="chip small info">Handed to Claude</span>');
      else if (round) chips.push(`<span class="thread-seen" title="Claude has seen it (review round ${round.number})">${WB.icon('check')}Claude</span>`);
    }
    return `<div class="thread-head">
        ${channelTag(thread.channel)}
        <strong class="author${author === 'Claude' ? ' claude' : ''}">${WB.esc(author)}</strong>
        ${when(isGitlab ? t.notes[0].at : t.createdAt)}
        ${chips.join('')}
        ${where ? whereButton(thread) : ''}
        <div class="thread-actions">${isGitlab ? gitlabActions(thread) : localActions(thread)}</div>
      </div>`;
  }

  // Who a GitLab thread waits on: the last colleague in it.
  const colleague = (t) => [...t.notes].reverse().find((n) => !n.mine)?.author || 'your colleagues';

  function localActions(thread) {
    const t = thread.raw;
    if (view().editing === thread.key) return '';
    if (t.status === 'suggested') return '<button class="link-button" data-edit>Edit</button><button class="link-button" data-keep title="Make it your comment: it goes with your next review">Keep</button><button class="link-button danger" data-delete>Dismiss</button>';
    if (t.status === 'draft') return '<button class="link-button" data-edit>Edit</button><button class="link-button danger" data-delete>Delete</button>';
    const reply = view().replying === thread.key ? '' : '<button class="link-button" data-reply>Reply</button>';
    if (t.status === 'open') return `${reply}<button class="link-button" data-resolve>Resolve</button>`;
    return `${reply}<button class="link-button" data-reopen>Reopen</button><button class="link-button" data-expand>Hide</button>`;
  }

  function gitlabActions(thread) {
    const t = thread.raw;
    const handed = view().gitlabPicked.has(t.id);
    return `${view().replying === thread.key ? '' : `<button class="link-button" data-reply>Reply</button>`}
      ${t.resolvable ? `<button class="link-button" data-gitlab-resolve="${t.resolved ? 'false' : 'true'}" title="${t.resolved ? 'Reopen the thread on GitLab' : 'Resolve the thread on GitLab'}">${t.resolved ? 'Reopen' : 'Resolve'}</button>` : ''}
      <button class="link-button" data-hand title="${handed ? 'Don\'t send it to Claude' : 'Send it to Claude with your next GitLab feedback, to fix the code or explain: Claude never answers on GitLab'}">${handed ? 'Take back from Claude' : 'Hand to Claude'}</button>
      ${thread.resolved ? '<button class="link-button" data-expand>Hide</button>' : ''}
      <a class="link-button" href="${WB.esc(t.webUrl)}" target="_blank" rel="noopener" title="Open on GitLab">${WB.icon('external')}</a>`;
  }

  function localBody(thread) {
    const t = thread.raw;
    const editing = view().editing === thread.key;
    return `${editing
      ? `<textarea class="comment-input" data-edit-input rows="4">${WB.esc(t.body)}</textarea>
         <div class="form-actions"><button class="button small" data-cancel-thread>Cancel</button><button class="button small primary" data-save>${t.status === 'suggested' ? 'Keep as my comment' : 'Save'}</button></div>`
      : `<div class="thread-body markdown">${WB.markdown(t.body)}</div>${WB.images.html(t.images)}`}
      ${t.replies.map((reply, index) => renderReply(reply, index)).join('')}
      ${view().replying === thread.key ? `<div class="composer-box composer-local">
          <textarea class="comment-input" data-reply-input data-images rows="3" placeholder="Reply to Claude (it goes with your next review). Paste or drop screenshots."></textarea>
          <div class="form-actions">
            <button class="button small" data-images-pick title="Add a screenshot (or paste or drop one in)">${WB.icon('image')} Image</button>
            <span class="muted small">${WB.icon('lock')} Private: only Claude reads it</span>
            <div class="spacer"></div>
            <button class="button small" data-cancel-thread>Cancel</button>
            <button class="button small primary" data-send-reply>Add to my review</button>
          </div>
        </div>` : ''}`;
  }

  function renderReply(reply, index) {
    return `<div class="reply ${reply.who}">
      <div class="reply-head">
        <strong class="author${reply.who === 'claude' ? ' claude' : ''}">${reply.who === 'claude' ? 'Claude' : 'You'}</strong>
        ${reply.verdict ? `<span class="chip small ${RESOLVING.includes(reply.verdict) ? 'ok' : 'warn'}">${WB.esc(reply.verdict)}</span>` : ''}
        ${reply.draft ? '<span class="chip small">Draft</span>' : when(reply.at)}
        ${reply.draft ? `<button class="link-button danger" data-delete-reply="${index}">Delete</button>` : ''}
      </div>
      <div class="markdown">${WB.markdown(reply.body)}</div>${WB.images.html(reply.images)}
    </div>`;
  }

  function gitlabBody(thread) {
    const t = thread.raw;
    const [first, ...rest] = t.notes;
    const answers = view().review.gitlab?.[t.short] || [];
    const mr = WB.state.workspace?.mr;
    return `<div class="thread-body markdown">${WB.markdown(first.body)}</div>
      ${rest.map((note) => `<div class="reply${note.mine ? ' you' : ''}">
          <div class="reply-head"><strong class="author">${note.mine ? 'You' : WB.esc(note.author)}</strong>${when(note.at)}</div>
          <div class="markdown">${WB.markdown(note.body)}</div></div>`).join('')}
      ${answers.map((a) => `<div class="private-note" title="Claude's answer when you handed it this thread. Only you see it: it isn't on GitLab.">
          <div class="reply-head">${WB.icon('lock')}<strong class="author claude">Claude</strong><span class="muted small">only you see this</span>
            ${a.verdict ? `<span class="chip small ${RESOLVING.includes(a.verdict) ? 'ok' : 'warn'}">${WB.esc(a.verdict)}</span>` : ''}${when(a.at)}
            <button class="link-button use-answer" data-use-answer="${answers.indexOf(a)}" title="Start your GitLab reply from this; you edit it and post it yourself">Use in my reply</button></div>
          <div class="markdown">${WB.markdown(a.body)}</div></div>`).join('')}
      ${view().replying === thread.key ? `<div class="composer-box composer-gitlab">
          <textarea class="comment-input" data-gitlab-input rows="3" placeholder="Reply to ${WB.esc(first.mine ? 'the thread' : first.author)} on GitLab"></textarea>
          <div class="form-actions">
            <button class="button small" data-draft-reply title="Claude writes a reply for you to edit (one small request). Anything you've typed guides it. Nothing is posted until you press Post.">${WB.icon('sparkle')} Draft with Claude</button>
            <span class="muted small">${WB.icon('globe')} <span data-post-hint>Posts on !${mr?.iid ?? ''} as you</span></span>
            <div class="spacer"></div>
            ${t.resolvable && !t.resolved ? '<label class="small check-label"><input type="checkbox" data-and-resolve> and resolve</label>' : ''}
            <button class="button small" data-cancel-thread>Cancel</button>
            <button class="button small primary post-gitlab" data-post-reply>Post to GitLab</button>
          </div>
        </div>` : ''}`;
  }

  // The review bar: your own review on one side, the GitLab threads handed to Claude on the other.
  function bar() {
    const mine = drafts();
    const handed = picked().length;
    const checkedOut = WB.state.workspace?.checkedOut;
    const hasGitlab = view().gitlab.length > 0;
    const blocked = checkedOut ? '' : 'Open the ticket\'s worktree to send to Claude';
    return `<div class="bar-track local">
        ${channelTag('local')}
        <span class="small bar-count">${mine ? `<strong>${mine}</strong> to send` : '<span class="muted">Nothing to send</span>'}</span>
        <input data-summary class="review-summary" placeholder="${checkedOut ? 'Overall comment (optional)' : blocked}" value="${WB.esc(view().summary || '')}">
        <button class="button primary" data-submit="mine" title="${WB.esc(blocked || 'Send your comments and replies to Claude, as one review round')}" ${checkedOut && (mine || (view().summary || '').trim()) ? '' : 'disabled'}>Send review to Claude${mine ? ` (${mine})` : ''}</button>
      </div>
      ${hasGitlab && handed ? `<div class="bar-track bar-handed">
        <span class="small bar-count">${WB.icon('globe')} <strong>${handed}</strong> GitLab thread${handed === 1 ? '' : 's'} → Claude</span>
        <button class="button" data-submit="gitlab" title="${WB.esc(blocked || 'Send the GitLab threads you handed to Claude, apart from your own review. Claude fixes or explains, to you only; it never answers on GitLab.')}" ${checkedOut ? '' : 'disabled'}>Send threads to Claude (${handed})</button>
      </div>` : ''}`;
  }

  // Actions

  async function change(action, payload) {
    await WB.changes.change(action, payload);
  }

  async function submit(track, button) {
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      const body = track === 'gitlab' ? { track, gitlab: picked() } : { track, summary: view().summary || '' };
      const { chatId } = await WB.api('/api/review/submit', ticketBody({ ...body, chatId: WB.activeChatId?.() }));
      if (track === 'gitlab') view().gitlabPicked = new Set();
      else view().summary = '';
      WB.emit('chat-started', chatId);
      WB.toast(track === 'gitlab' ? 'GitLab feedback sent to Claude. Its answers show under each thread, to you only.' : 'Review sent to Claude.');
      await WB.changes.reloadReview();
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      WB.changes.renderBars();
    }
  }

  async function postReply(thread, element, button) {
    const input = element.querySelector('[data-gitlab-input]');
    const body = input.value.trim();
    if (!body) return input.focus();
    button.disabled = true;
    button.textContent = 'Posting…';
    try {
      await WB.api('/api/gitlab/reply', ticketBody({ thread: thread.raw.id, body, resolve: !!element.querySelector('[data-and-resolve]')?.checked }));
      view().replying = null;
      WB.toast(`Posted on !${WB.state.workspace?.mr?.iid}.`);
      await WB.changes.refreshGitlab();
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      button.disabled = false;
      button.textContent = 'Post to GitLab';
    }
  }

  async function draftReply(thread, element, button) {
    const input = element.querySelector('[data-gitlab-input]');
    const typed = input.value.trim();
    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> Drafting…';
    try {
      const { body } = await WB.api('/api/gitlab/draft-reply', ticketBody({ thread: thread.raw.id, hint: typed.length < 160 ? typed : '', draft: typed.length >= 160 ? typed : '' }));
      input.value = body;
      WB.fitHeight?.(input);
      element.querySelector('[data-post-hint]').textContent = 'Drafted by Claude: read it before you post, as you';
      input.focus();
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
    button.disabled = false;
    button.innerHTML = `${WB.icon('sparkle')} Draft with Claude`;
  }

  // Handles a click on a thread or a review bar, wherever it is; true when it was one.
  async function onClick(event) {
    const target = event.target;
    const submitButton = target.closest('[data-submit]');
    if (submitButton) {
      await submit(submitButton.dataset.submit, submitButton);
      return true;
    }
    const element = target.closest('[data-thread-key]');
    if (!element) return false;
    const thread = find(element.dataset.threadKey);
    if (!thread) return false;
    const key = thread.key;
    const is = (name) => !!target.closest(`[data-${name}]`);
    const v = view();
    try {
      if (is('jump')) {
        WB.changes.jumpTo(thread);
        return true;
      }
      if (is('expand')) {
        if (!v.expandedResolved.delete(key)) v.expandedResolved.add(key);
      } else if (is('reply')) {
        v.replying = key;
      } else if (is('use-answer')) {
        const answer = (v.review.gitlab?.[thread.raw.short] || [])[Number(target.closest('[data-use-answer]').dataset.useAnswer)];
        v.replying = key;
        WB.emit('threads-changed', { path: thread.path });
        const input = document.querySelector(`#workspace .ws-pane:not([hidden]) [data-thread-key="${CSS.escape(key)}"] [data-gitlab-input]`);
        if (input && answer) {
          input.value = answer.body;
          input.closest('[data-thread-key]').querySelector('[data-post-hint]').textContent = 'From Claude\'s answer: make it yours before you post';
          input.focus();
        }
        return true;
      } else if (is('cancel-thread')) {
        v.replying = v.editing === key ? v.replying : null;
        v.editing = null;
      } else if (is('hand')) {
        if (!v.gitlabPicked.delete(thread.raw.id)) v.gitlabPicked.add(thread.raw.id);
      } else if (is('gitlab-resolve')) {
        await WB.api('/api/gitlab/resolve', ticketBody({ thread: thread.raw.id, resolved: target.closest('[data-gitlab-resolve]').dataset.gitlabResolve === 'true' }));
        await WB.changes.refreshGitlab();
        return true;
      } else if (is('post-reply')) {
        await postReply(thread, element, target.closest('[data-post-reply]'));
        return true;
      } else if (is('draft-reply')) {
        await draftReply(thread, element, target.closest('[data-draft-reply]'));
        return true;
      } else if (is('edit')) {
        v.editing = key;
      } else if (is('save')) {
        const body = element.querySelector('[data-edit-input]').value;
        await change(thread.state === 'suggested' ? 'keep' : 'edit', { id: key, body });
        v.editing = null;
      } else if (is('keep')) {
        await change('keep', { id: key });
      } else if (is('delete')) {
        await change('delete', { id: key });
      } else if (is('resolve')) {
        await change('resolve', { id: key });
      } else if (is('reopen')) {
        await change('reopen', { id: key });
      } else if (is('send-reply')) {
        const input = element.querySelector('[data-reply-input]');
        const body = input.value.trim();
        const images = await WB.images.ready(input);
        if (!body && !images.length) return true;
        await change('reply', { id: key, body, images });
        v.replying = null;
      } else if (target.closest('[data-delete-reply]')) {
        await change('delete-reply', { id: key, index: Number(target.closest('[data-delete-reply]').dataset.deleteReply) });
      } else {
        return false;
      }
      WB.emit('threads-changed', { path: thread.path });
      document.querySelector(`#workspace .ws-pane:not([hidden]) [data-thread-key="${CSS.escape(key)}"] :is([data-edit-input], [data-reply-input], [data-gitlab-input])`)?.focus();
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
    return true;
  }

  // ⌘/Ctrl+Enter sends whatever private box you're writing in.
  function onKeyDown(event) {
    if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return false;
    const element = event.target.closest('[data-thread-key]');
    if (!element) return false;
    event.preventDefault();
    // Going public takes a deliberate press: ⌘Enter in a GitLab box only moves you to its Post button.
    if (event.target.matches('[data-gitlab-input]')) {
      element.querySelector('[data-post-reply]')?.focus();
      return true;
    }
    const button = event.target.matches('[data-edit-input]') ? element.querySelector('[data-save]')
      : event.target.matches('[data-reply-input]') ? element.querySelector('[data-send-reply]') : null;
    button?.click();
    return !!button;
  }

  function onInput(event) {
    if (!event.target.matches('[data-summary]')) return;
    view().summary = event.target.value;
    document.querySelectorAll('#workspace [data-submit="mine"]').forEach((button) => {
      button.disabled = !WB.state.workspace?.checkedOut || (!drafts() && !view().summary.trim());
    });
    document.querySelectorAll('#workspace [data-summary]').forEach((input) => {
      if (input !== event.target) input.value = view().summary;
    });
  }

  WB.threads = { all, needsYou, drafts, render, bar, onClick, onKeyDown, onInput, channelTag };
})();
