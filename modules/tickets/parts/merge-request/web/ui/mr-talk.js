// What was said and done on the merge request, oldest first, with a reply box in each thread and one for a comment of yours at the end.
// Each is posted only by its own button.

(() => {
  const { html, useRef, ActButton, Ago, Html, Icon, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const { Face, useFull } = T.text;

  function Says({ sheet, id, label, button, off, children }) {
    const input = useRef(null);
    const words = sheet.words.value[id] || '';
    const posting = Boolean(sheet.doing.value[`say ${id}`]);
    const trouble = sheet.trouble.value[`say ${id}`];
    useFull(input, words);
    const post = async () => {
      input.current.focus({ preventScroll: true });
      await sheet.reply(id);
      if (M.isAdrift()) input.current?.focus({ preventScroll: true });
    };
    return html`<div class="mq-reply"><textarea class="form-control" rows="1" ref=${input} data-say=${id} placeholder=${label} aria-label=${label} readonly=${posting} value=${words} onInput=${(event) => sheet.put(id, event.currentTarget.value)}></textarea>
      <div class="mq-do"><${PublicButton} class="is-outlined" task=${post} act=${`mr say ${sheet.key} ${id}`} busy="Posting…" disabled=${off || posting || !words.trim()} data-post=${id}>${button}<//>${children}</div>
      ${trouble ? html`<div class="error-text small" role="alert">${trouble}</div>` : null}</div>`;
  }

  const Event = ({ entry }) => html`<div class="tt-event"><i></i><span><b>${entry.who}</b> <${Html} tag="span" class="tt-event-says" html=${WB.markdown(entry.text)} /> <span class="muted"><${Ago} at=${entry.at} /></span></span></div>`;
  const Note = ({ note }) => html`<div class="mq-said"><${Face} name=${note.who} /><div><b>${note.who}</b> <span class="muted"><${Ago} at=${note.at} /></span><${Html} class="markdown tt-md" html=${WB.markdown(note.text)} /></div></div>`;

  function Code({ sheet, entry }) {
    if (!entry.path) return null;
    const toLine = WB.reviewPage?.going && entry.line ? () => WB.reviewPage?.going.toLine(WB.reviewPage?.desk(sheet.key), `gl:${entry.id}`) : null;
    return html`<div class="mq-code"><div class="mq-file"><span title=${entry.path}>${entry.path.split('/').pop()}</span>${toLine ? html`<button type="button" class="tt-quiet" onClick=${toLine}>Go to line</button>` : null}</div>
      ${entry.code.map(([number, text]) => html`<div class="mq-code-line" key=${number}><i>${number}</i><span>${text}</span></div>`)}</div>`;
  }

  function Thread({ sheet, entry, off, opened, open }) {
    const [first] = entry.notes;
    if (entry.resolved && !opened) {
      return html`<div class="mq-talk is-done" data-talk=${entry.id}><${Icon} name="check" /><span class="mq-line"><b>${first.who}</b>: ${first.text}</span><span class="muted">Resolved</span><button type="button" class="link-button" onClick=${open}>Show</button></div>`;
    }
    const settle = entry.resolvable ? html`<${ActButton} class="button" busy=${entry.resolved ? 'Opening…' : 'Resolving…'} disabled=${off} task=${() => sheet.settle(entry.id, !entry.resolved)} data-settle=${entry.id}>${entry.resolved ? 'Reopen' : 'Resolve'}<//>` : null;
    return html`<div class="mq-talk" data-talk=${entry.id}><${Code} sheet=${sheet} entry=${entry} />${entry.notes.map((note) => html`<${Note} key=${note.id} note=${note} />`)}
      ${entry.resolvable ? html`<${Says} sheet=${sheet} id=${entry.id} label="Reply on GitLab as you" button="Reply" off=${off}>${settle}<//>` : null}</div>`;
  }

  function Talk({ sheet, page, shown, show }) {
    const only = T.kept(sheet.key, 'mr talk', 'all');
    const off = sheet.unreached.value;
    const made = { id: 'made', kind: 'event', who: page.author, at: page.createdAt, text: 'created this merge request' };
    const merged = page.mergedAt ? [{ id: 'merged', kind: 'event', who: page.mergedBy || 'Someone', at: page.mergedAt, text: `merged it into ${page.targetBranch}` }] : [];
    const entries = [made, ...page.talk, ...merged].filter((entry) => only.value === 'all' || entry.kind !== 'event');
    const pick = (name, words) => html`<button type="button" class=${only.value === name ? 'on' : ''} aria-pressed=${only.value === name ? 'true' : 'false'} onClick=${() => { only.value = name; }}>${words}</button>`;
    return html`<section class="mq-activity" aria-label="Activity"><div class="mq-h"><h2>Activity</h2><span class="spacer"></span><div class="seg" role="group" aria-label="Show">${pick('all', 'All')}${pick('comments', 'Comments')}</div></div>
      ${entries.map((entry) => (entry.kind === 'event' ? html`<${Event} key=${entry.id} entry=${entry} />` : html`<${Thread} key=${entry.id} sheet=${sheet} entry=${entry} off=${off} opened=${shown.includes(entry.id)} open=${() => show(entry.id)} />`))}
      <${Says} sheet=${sheet} id="new" label="Comment on GitLab as you" button="Comment" off=${off} /></section>`;
  }

  M.Talk = Talk;
})();
