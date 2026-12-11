// One of Claude's replies as a level of the diff (specs/review.md, "One reply"): "See what changed" at a reply's end in the chat opens it,
// with what's compared in words and All changes, which goes back to the line you were on before.
//   R.OneReply({ desk }) (the bar's part), R.showReply(key, id)

(() => {
  const { html, Icon } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const TICKET = /^\d+-\d+$/;

  const timeOf = (id) => new Date(Number(id)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  R.showReply = (key, id) => {
    const desk = R.desk(key);
    if (!R.replyOf(desk.level.peek())) desk.beforeReply = desk.place.peek();
    if (T.frame.at.peek()?.key === key) T.frame.go(`reply-${id}`);
    else location.hash = T.address.write(key, `reply-${id}`);
  };

  function back(desk) {
    if (desk.beforeReply) desk.place.value = desk.beforeReply;
    desk.beforeReply = null;
    desk.setLevel('all');
  }

  R.OneReply = ({ desk }) => html`<button type="button" class="button cr-back" data-level="all" title="All changes (1)" onClick=${() => back(desk)}><${Icon} name="back" />All changes</button>
    <span class="cr-compared"><b>What Claude changed</b> in its reply of ${timeOf(R.replyOf(desk.level.value))}</span>`;

  function SeeWhatChanged({ event, place }) {
    if (!TICKET.test(place?.key || '')) return null;
    return html` · <button type="button" class="link-button cr-see-reply" title=${`${event.changes.files} file${event.changes.files === 1 ? '' : 's'}`}
      onClick=${() => R.showReply(place.key, event.changes.id)}>See what changed</button>`;
  }

  WB.fill('chat.turnEnd', { id: 'review-reply', order: 10, component: SeeWhatChanged });
})();
