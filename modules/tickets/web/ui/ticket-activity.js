// What happened on the ticket and what was said, oldest first, and the box for a comment of yours. It's posted only by its button.

(() => {
  const { html, useRef, Ago, Arm, Html, Loaded, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const { Face, useFull } = T.text;

  const Event = ({ entry }) => html`<div class="tt-event"><i></i><span><b>${entry.who}</b> <${Html} tag="span" class="tt-event-says" html=${WB.markdown(entry.text)} /> <span class="muted"><${Ago} at=${entry.at} /></span></span></div>`;
  const Comment = ({ entry }) => html`<div class="tt-comment"><${Face} name=${entry.who} /><div><b>${entry.who}</b> <span class="muted"><${Ago} at=${entry.at} />${entry.internal ? ', internal' : ''}</span>
    <${Html} class="markdown tt-md" html=${WB.markdown(entry.text)} /></div></div>`;

  function Box({ sheet, me }) {
    const input = useRef(null);
    const words = sheet.words.value;
    const writing = 'comment' in sheet.going.value;
    const posting = sheet.posting.value;
    useFull(input, words);
    return html`<div class="tt-comment is-new"><${Face} name=${me || 'You'} /><div>
      <textarea class="form-control" rows="2" data-comment ref=${input} placeholder="Comment on GitLab as you" aria-label="Comment on GitLab as you" readonly=${posting} value=${words}
        onInput=${(event) => { sheet.words.value = event.currentTarget.value; }}></textarea>
      <div class="tt-acts"><${PublicButton} task=${sheet.comment} act=${`comment ${sheet.key}`} busy="Posting…" error="said" disabled=${posting || !words.trim()} data-post>Comment on GitLab<//>
        <${Arm} job="draft" about="a comment" line="Writes a comment in the box. Nobody sees it until you press Comment on GitLab." disabled=${posting || writing} task=${() => { sheet.draftComment(); }} data-draft-comment />
        ${writing ? html`<span class="muted small" role="status">Claude is writing…</span><button type="button" class="tt-quiet" data-stop onClick=${() => { sheet.stop('comment'); input.current.focus(); }}>Stop</button>` : null}</div></div></div>`;
  }

  function Activity({ sheet }) {
    const me = sheet.activity.state.value.data?.me;
    return html`<section class="tt-activity" aria-label="Activity"><h2>Activity</h2>
      <${Loaded} resource=${sheet.activity} skeleton="text" failed="Couldn’t read the comments">
        ${(data) => html`${data.entries.map((entry) => (entry.kind === 'comment' ? html`<${Comment} key=${entry.id} entry=${entry} />` : html`<${Event} key=${entry.id} entry=${entry} />`))}`}<//>
      <${Box} sheet=${sheet} me=${me} /></section>`;
  }

  T.text.Activity = Activity;
})();
