// The form for a new comment on the lines you picked in the diff: private, for Claude (it goes with your next review,
// screenshots welcome), or on the On GitLab view of a ticket with an MR, on the MR as you. Adding is busy until it's
// done, so a double click or a second ⌘Enter never adds it twice.

(() => {
  const { html, useRef, useEffect, useAction, Icon } = WB.ui;

  // The code on the picked lines, kept with a private comment so it can find its place again as the code moves.
  const snippetFor = (file, side, start, end) => WB.diffView.linesOf(file)
    .filter((l) => {
      const n = WB.diffView.lineNumber(l, side);
      return n != null && n >= start && n <= end;
    })
    .sort((a, b) => WB.diffView.lineNumber(a, side) - WB.diffView.lineNumber(b, side))
    .map((l) => l.text);

  function CommentForm({ file }) {
    const C = WB.changes;
    const { RunButton, ActError, ChannelTag, onSubmitKey } = WB.threads;
    const s = C.ui.value.selection;
    const input = useRef(null);
    const { key, ws } = C.ticket.value;
    const mr = ws?.mr;
    const canPublic = C.canCommentOnGitlab();
    const isPublic = canPublic && s.channel === 'gitlab';
    const lines = s.start === s.end ? `line ${s.start}` : `lines ${s.start}–${s.end}`;

    const add = useAction(async () => {
      const body = input.current.value.trim();
      const picked = C.ui.value.selection;
      if (isPublic) {
        if (!body) return input.current.focus();
        const line = file.hunks.flatMap((h) => h.lines).find((l) => WB.diffView.lineNumber(l, picked.side) === picked.end);
        await WB.api('/api/gitlab/comment', C.bodyFor(key, { body, position: { path: file.path, oldPath: file.oldPath, old: line?.old ?? null, new: line?.new ?? null, head: C.shown.value.endCommit } }));
        WB.toast(`Posted on !${mr.iid}.`);
        return true;
      }
      const images = await WB.images.ready(input.current);
      if (!body && !images.length) return input.current.focus();
      await C.change('create', { path: file.path, side: picked.side, line: picked.start, endLine: picked.end, snippet: snippetFor(file, picked.side, picked.start, picked.end), body, images }, key);
      return true;
    }, { then: isPublic ? [C.threads.value] : [] });
    const submit = async () => {
      if (await add.run()) C.edit((st) => { st.selection = null; });
    };

    useEffect(() => input.current.focus(), [s.file, s.side, s.start, s.end]);

    const setChannel = (channel) => {
      C.edit((st) => { st.selection = { ...st.selection, channel }; });
      input.current.focus();
    };
    function suggest() {
      const box = input.current;
      const code = snippetFor(file, s.side, s.start, s.end).join('\n');
      box.value = `${box.value ? `${box.value}\n\n` : ''}\`\`\`suggestion\n${code}\n\`\`\``;
      box.focus();
      box.setSelectionRange(box.value.length - 4, box.value.length - 4);
    }

    return html`<div class=${`comment-form ch-${isPublic ? 'gitlab' : 'local'}`}>
      <div class="comment-form-head">
        ${canPublic ? html`<div class="seg small-seg channel-seg" role="group" aria-label="Where the comment goes">
            <button type="button" data-channel="local" class=${isPublic ? '' : 'on'} onClick=${() => setChannel('local')}><${Icon} name="lock" /> Private, for Claude</button>
            <button type="button" data-channel="gitlab" class=${isPublic ? 'on' : ''} onClick=${() => setChannel('gitlab')}><${Icon} name="globe" /> On GitLab</button>
          </div>` : html`<${ChannelTag} channel="local" />`}
        <span class="muted small">on ${lines}${s.side === 'old' ? ' (removed)' : ''}</span>
      </div>
      <div><textarea ref=${input} class="comment-input" data-new-comment data-images=${isPublic ? null : ''} rows="4" onKeyDown=${onSubmitKey(submit)}
        placeholder=${`${isPublic ? `Comment on !${mr?.iid} as you: your colleagues will see it` : 'What should Claude change? Paste or drop screenshots.'} (⌘Enter)`}></textarea></div>
      <div class="form-actions">
        ${s.side === 'new' ? html`<button type="button" class="button small" data-suggest title="Start from the current code" onClick=${suggest}>Suggest change</button>` : null}
        ${isPublic ? null : html`<button type="button" class="button small" data-images-pick title="Add a screenshot (or paste or drop one in)"><${Icon} name="image" /> Image</button>`}
        ${!canPublic && mr ? html`<span class="muted small form-hint">To comment on GitLab, compare On GitLab</span>` : null}
        <div class="spacer"></div>
        <button type="button" class="button small" data-cancel onClick=${() => C.edit((st) => { st.selection = null; })}>Cancel</button>
        <${RunButton} action=${{ ...add, run: submit }} class=${`button small primary${isPublic ? ' post-gitlab' : ''}`} data-add
          busy=${isPublic ? 'Posting…' : 'Adding…'}>${isPublic ? 'Post to GitLab' : 'Add to my review'}<//>
      </div>
      <${ActError} action=${add} />
    </div>`;
  }

  WB.diffView.CommentForm = CommentForm;
})();
