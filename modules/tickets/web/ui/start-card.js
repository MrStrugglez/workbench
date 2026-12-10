// The start, over the ticket's messages (docs/ticket-revamp/specs/starting.md): its steps as chips while it runs, what went wrong with the ways
// on, "Nothing is on GitLab" after your own words, and one line once it's all there.

(() => {
  const { html, useEffect, useResource, Chips, ActButton, PublicButton, Icon } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const S = T.starting;
  const W = T.startWords;
  const STARTING = new Set(['assigned', 'progress']);

  // One that's done stays over the first chat since, until the ticket is in review.
  function shows(start, ws, row, chatId) {
    if (start.phase !== 'ready' && start.phase !== 'own') return true;
    if (row && !STARTING.has(row.state)) return false;
    const since = (ws?.chats || []).filter((chat) => chat.createdAt >= start.at).sort((a, b) => a.createdAt - b.createdAt);
    return start.phase === 'own' || !chatId || chatId === start.chatId || chatId === since[0]?.id;
  }

  function Buttons({ ticket, start, words }) {
    const offers = (name) => start.offers.includes(name);
    return html`<div class="st-acts">
      ${offers('again') ? html`<${ActButton} class="button primary" icon=${start.phase !== 'failed' && W.reachesGitLab(start) ? 'globe' : null} task=${() => S.again(ticket)} data-start="again">${words.button}<//>` : null}
      ${offers('leave') ? html`<${ActButton} class="button" task=${() => S.leave(ticket)} data-start="leave">Leave it for now<//>` : null}
      ${offers('undo') ? html`<${ActButton} class="button st-quiet" task=${() => S.undo(ticket)} data-start="undo"
        data-line=${`Removes the branch${start.where === 'clone' ? ', and your clone goes back to where it was' : ' and its worktree'}, if nothing was changed in them.`}>Undo it all<//>` : null}</div>`;
  }

  const Done = ({ children }) => html`<div class="st-line"><${Icon} name="check" /><span>${children}</span></div>`;

  function Card({ ticket, start }) {
    const columns = T.mineRow(WB.ticketKey(ticket))?.columns;
    const words = W.card(start, ticket.iid, start.column || (columns ? columns.progress : undefined));
    if (words.share) {
      return html`<section class="st-card" data-phase="own"><${Done}>${words.line}<//>
        <div class="st-acts"><${PublicButton} class="st-share" task=${() => S.again(ticket, { share: true })} data-start="share">${words.share}<//></div></section>`;
    }
    if (words.line) return html`<section class="st-card is-done" data-phase="ready"><${Done}>${words.line}<//></section>`;
    return html`<section class="st-card" data-phase=${start.phase} aria-live="polite"><b>${words.title}</b>
      <${Chips} items=${words.chips} label="Steps" />
      <div class="st-now"><span>${words.now}</span><span class="muted">${words.count}</span></div>
      ${words.said ? html`<p>${words.said}</p>` : null}
      ${start.offers.length ? html`<${Buttons} ticket=${ticket} start=${start} words=${words} />` : null}</section>`;
  }

  // Your own words, until Claude has them.
  const Words = ({ words }) => html`<div class="msg user"><${WB.images.Shots} ids=${words.images} /><span class="msg-text st-words">${words.text}</span></div>`;

  function Above({ chatId }) {
    T.selectedKey.value;
    const ticket = WB.selectedTicket();
    const answer = useResource(ticket ? S.of(ticket) : null).data;
    const ws = useResource(ticket ? T.workspace(ticket) : null).data;
    useEffect(() => {
      if (answer) S.hear(ticket, answer);
    }, [answer]);
    const start = answer?.start;
    if (!start || !shows(start, ws, T.mineRow(answer.key), chatId)) return null;
    return html`<${Card} ticket=${ticket} start=${start} />${start.words?.text && !chatId ? html`<${Words} words=${start.words} />` : null}`;
  }

  T.StartAbove = Above;
})();
