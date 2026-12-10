// Review threads, on the diff and on the Review tab, in one form whichever channel they're on:
//   Private: you and Claude, kept in Workbench and never sent to GitLab (your comments, Claude's answers and
//   suggestions);
//   GitLab: you and your colleagues on the MR. You reply and resolve there from here, posted as you; Claude only ever
//   drafts text into your reply box when you ask, and its answers to a thread you hand it show under it, to you only.
// This is the one shape both are read into (WB.threads); thread-card.js draws a thread, review-bar.js the review bar.

(() => {
  const { html, computed, effect, untracked, useAction, useEffect, Icon } = WB.ui;
  const RESOLVING = ['fixed', 'done'];
  const C = () => WB.changes;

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

  // Read once each time the review or GitLab's threads change, so every part shares the same objects.
  const everyThread = computed(() => [...C().reviewData().threads.map(fromLocal), ...C().gitlabThreads().map(fromGitlab)]);
  const all = () => everyThread.value;
  const find = (key) => all().find((t) => t.key === key);
  const needsYou = () => all().filter((t) => t.needsYou);

  const drafts = () => C().reviewData().threads.filter((t) => t.status === 'draft').length
    + C().reviewData().threads.reduce((sum, t) => sum + (t.status === 'suggested' ? 0 : t.replies.filter((r) => r.draft).length), 0);
  const picked = () => [...C().ui.value.gitlabPicked].filter((id) => C().gitlabThreads().some((t) => t.id === id));
  const sentIn = (short) => C().reviewData().rounds.find((r) => (r.comments || []).includes(short));

  // The old event, for whoever still listens.
  let before = null;
  effect(() => {
    const now = everyThread.value;
    if (before && now !== before) untracked(() => WB.emit('threads-changed', {}));
    before = now;
  });

  function ChannelTag({ channel }) {
    return channel === 'gitlab'
      ? html`<span class="channel channel-gitlab" title="On the MR on GitLab: your colleagues see it"><${Icon} name="globe" />GitLab</span>`
      : html`<span class="channel channel-local" title="Only between you and Claude: never sent to GitLab"><${Icon} name="lock" />Private</span>`;
  }

  // A link-like button that writes: busy at once, never twice, its error as a toast (there's nowhere else beside a
  // link in a thread's header). Extra props (data-resolve…) go on the button, for the Review tab's keys.
  function ActLink({ task, then, class: className = 'link-button', busy, children, ...rest }) {
    const action = useAction(task, { then });
    useEffect(() => {
      if (action.error) WB.toast(WB.esc(action.error.message), 'error');
    }, [action.error]);
    return html`<button type="button" class=${className} aria-busy=${action.busy ? 'true' : null} disabled=${action.busy}
      onClick=${() => action.run()} ...${rest}>${action.busy ? html`<span class="spinner"></span>` : null}${action.busy && busy ? busy : children}</button>`;
  }

  // The button for an action made with useAction, so a click and ⌘Enter run the same one (and never twice).
  function RunButton({ action, class: className = 'button small', busy, disabled, children, ...rest }) {
    return html`<button type="button" class=${className} aria-busy=${action.busy ? 'true' : null} disabled=${action.busy || disabled}
      onClick=${() => action.run()} ...${rest}>${action.busy ? html`<span class="spinner"></span>` : null}${action.busy && busy ? busy : children}</button>`;
  }

  // An action's error, under the form it came from.
  const ActError = ({ action }) => (action.error ? html`<div class="act-error error-text small">${action.error.message}</div>` : null);

  // ⌘/Ctrl+Enter in a text box runs `run`.
  const onSubmitKey = (run) => (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    run();
  };

  WB.threads = { all, find, needsYou, drafts, picked, sentIn, fromLocal, fromGitlab, RESOLVING, ChannelTag, ActLink, RunButton, ActError, onSubmitKey };
})();
