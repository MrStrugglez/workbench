// Comments where the diff shows them (WB.reviewPage.comments):
//   LineThreads({ desk, threads, gone })   the threads under a line, or above a file's diff (`gone`: their line has changed)
//   General({ desk })      above the first file: the one you went to that has no place in the diff
//   Count({ desk })        "6 comments, 5 for you", with an arrow either side; the words open the list
//   Bar({ desk })          under the diff: what goes with your next review, the overall note, and where an unfinished comment is
//   Dots({ desk, file })   one for each kind with an open comment
// A thread: ui/review-thread.js; the box: ui/review-box.js. What's drawn for a line sits in a .cr-under after its row; focus in one is
// what your place is kept by.

(() => {
  const { html, Icon, ActButton } = WB.ui;
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const O = R.order;
  const G = R.going;

  const LineThreads = ({ desk, threads, gone = false }) => threads.map((thread) => html`<${R.Thread} key=${thread.id} desk=${desk} thread=${thread} gone=${gone} />`);

  function General({ desk }) {
    const thread = desk.aside.value;
    const box = desk.box.value;
    const lost = box && !O.fileOf(box, desk.files.value) ? box : null;
    if (desk.listing.value || (!thread && !lost)) return null;
    return html`<div class="cr-general">${thread ? html`<div class="cr-where"><${Icon} name="speech" /><b>${thread.path ? `${R.acts.nameOf(thread.path)}:${thread.endLine}` : 'On the merge request'}</b>
        ${thread.path ? html`<span class="muted small">this file isn’t in the changes any more</span>` : null}</div><${R.Thread} key=${thread.id} desk=${desk} thread=${thread} />` : null}
      ${lost ? html`<div class="cr-where"><b>${R.acts.nameOf(lost.path)}:${lost.endLine}</b></div><${R.LineBox} desk=${desk} box=${lost} gone />` : null}</div>`;
  }

  function Count({ desk }) {
    const list = desk.comments.list.value;
    if (!list.length) return null;
    const { text, stuck } = O.counter(list, desk.at.value);
    const none = !list.some(O.isOpen);
    return html`<span class=${`cr-count${stuck ? ' is-stuck' : ''}`} role="group" aria-label="Comments">
      ${none ? null : html`<button type="button" class="cr-arrow" aria-label="Previous comment" title="⇧N" onClick=${() => G.step(desk, -1)}><${Icon} name="back" /></button>`}
      <button type="button" class="cr-counted" title="All comments (V)" onClick=${() => G.toggleList(desk)}>${text}</button>
      ${none ? null : html`<button type="button" class="cr-arrow cr-next" aria-label="Next comment" title="N" onClick=${() => G.step(desk, 1)}><${Icon} name="back" /></button>`}</span>`;
  }

  function Send({ desk }) {
    const off = !desk.data.value?.checkedOut;
    const send = async () => {
      await desk.talk.send();
      if (R.openDesk() === desk && document.activeElement === document.body) G.focus(document.querySelector(desk.listing.peek() ? '.cr-cards' : '.cr-paper'));
    };
    return html`<${ActButton} class="button primary" act=${`review send ${desk.key}`} task=${desk.talk.trying('send', send)} done="Review sent to Claude" error="beside" busy="Sending…" data-send
      disabled=${off} title=${off ? 'Check the branch out first: Claude needs its files' : '⌘ Return'}>Send review to Claude<//>`;
  }

  function Bar({ desk }) {
    const waiting = desk.merged.value ? 0 : desk.waiting.value;
    const note = desk.note.value;
    const lost = desk.isWritten() && (!desk.boxSeen.value || desk.listing.value);
    const sends = !desk.merged.value && (waiting > 0 || Boolean(note.trim()) || desk.talk.doing.value.send);
    if (!sends && !lost) return null;
    return html`<div class="cr-send">
      ${lost ? html`<span class="cr-lost">Unfinished comment in ${R.acts.nameOf(desk.box.value.path)}</span><button type="button" class="button" data-go-box onClick=${() => G.goToBox(desk)}>Go to it</button>` : null}
      ${sends ? html`<${Icon} name="lock" /><b>${O.comments(waiting)}</b>
        <input type="text" value=${note} placeholder="Anything overall? (optional)" aria-label="Anything overall?" onInput=${(event) => { desk.note.value = event.currentTarget.value; }} />
        <${Send} desk=${desk} />` : null}<${R.Trouble} desk=${desk} id="send" /></div>`;
  }

  function Dots({ desk, file }) {
    const open = desk.comments.on(file).filter(O.isOpen);
    const kinds = ['private', 'gitlab'].filter((kind) => open.some((thread) => thread.kind === kind));
    if (!kinds.length) return null;
    return html`<span class="cr-dots" role="img" aria-label=${kinds.map((kind) => (kind === 'private' ? 'private comments' : 'GitLab comments')).join(', ')}>
      ${kinds.map((kind) => html`<i key=${kind} class=${`cr-dot-${kind}`}></i>`)}</span>`;
  }

  R.comments = { LineThreads, General, Bar, Count, Dots };
})();
