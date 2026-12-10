// The review bar, at the foot of both the Changes and the Review tab: your own review on one side (send your private
// comments and replies to Claude as one review round, with an overall comment), and on the other the GitLab threads
// you handed to Claude. Both bars share the overall comment, and one send at a time.

(() => {
  const { html, ActButton, Icon } = WB.ui;

  function ReviewBar() {
    const C = WB.changes;
    const T = WB.threads;
    const { key, ws } = C.ticket.value;
    const mine = T.drafts();
    const handed = T.picked().length;
    const checkedOut = ws?.checkedOut;
    const blocked = checkedOut ? '' : 'Open the ticket\'s worktree to send to Claude';
    const summary = C.summary.value;

    const submit = (track) => async () => {
      const body = track === 'gitlab' ? { track, gitlab: T.picked() } : { track, summary: C.summary.value };
      const { chatId } = await WB.api('/api/review/submit', C.bodyFor(key, { ...body, chatId: WB.activeChatId?.() }));
      if (track === 'gitlab') C.edit((s) => { s.gitlabPicked = new Set(); });
      else C.summary.value = '';
      WB.emit('chat-started', { id: chatId, key });
      WB.toast(track === 'gitlab' ? 'GitLab feedback sent to Claude. Its answers show under each thread, to you only.' : 'Review sent to Claude.');
    };

    return html`<div class="bar-track local">
        <${T.ChannelTag} channel="local" />
        <span class="small bar-count">${mine ? html`<strong>${mine}</strong> to send` : html`<span class="muted">Nothing to send</span>`}</span>
        <input data-summary class="review-summary" placeholder=${checkedOut ? 'Overall comment (optional)' : blocked} value=${summary}
          onInput=${(event) => { C.summary.value = event.currentTarget.value; }} />
        <${ActButton} class="button primary" act=${`review-submit-mine ${key}`} task=${submit('mine')} then=${[C.review.value]} busy="Sending…"
          title=${blocked || 'Send your comments and replies to Claude, as one review round'}
          disabled=${!checkedOut || (!mine && !summary.trim())}>Send review to Claude${mine ? ` (${mine})` : ''}<//>
      </div>
      ${C.gitlabThreads().length && handed ? html`<div class="bar-track bar-handed">
        <span class="small bar-count"><${Icon} name="globe" /> <strong>${handed}</strong> GitLab thread${handed === 1 ? '' : 's'} → Claude</span>
        <${ActButton} class="button" act=${`review-submit-gitlab ${key}`} task=${submit('gitlab')} then=${[C.review.value]} busy="Sending…"
          title=${blocked || 'Send the GitLab threads you handed to Claude, apart from your own review. Claude fixes or explains, to you only; it never answers on GitLab.'}
          disabled=${!checkedOut}>Send threads to Claude (${handed})<//>
      </div>` : null}`;
  }

  WB.threads.ReviewBar = ReviewBar;
})();
