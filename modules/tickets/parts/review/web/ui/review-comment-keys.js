// The comments' keys. None of them can post on GitLab: E and A only move to its controls, and ⌘↩ presses nothing but "Add to review"
// and "Send review to Claude". A key held down does its work once.

(() => {
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const F = T.frame;
  const G = R.going;

  const withDesk = (act) => (event) => {
    const desk = R.openDesk();
    if (desk?.review.state.peek().data && !event.repeat) act(desk, event);
  };
  const inCentre = (act) => withDesk((desk, event) => { if (!F.panel.peek() && document.querySelector('.cr')) act(desk, event); });
  const onDiff = (act) => (event) => {
    const desk = R.openDesk();
    if (desk?.shown.peek() && !F.panel.peek() && !desk.listing.peek() && document.querySelector('.cr-paper')) act(desk, event);
  };

  // The card of the comment you're on. One that's out of sight comes into view first: nothing happens to what you can't see.
  function onCard(act) {
    return inCentre((desk) => {
      const id = document.activeElement?.closest('[data-thread]')?.dataset.thread || desk.at.peek();
      if (!id || !desk.comments.find(id)) {
        WB.toast('Choose a comment first, with N');
        return;
      }
      const room = document.querySelector(desk.listing.peek() ? '.cr-cards' : '.cr-paper').getBoundingClientRect();
      const card = document.querySelector(`${desk.listing.peek() ? '.cr-cards' : '.cr-paper'} [data-thread="${CSS.escape(id)}"]`);
      const at = card?.getBoundingClientRect();
      if (!card || at.bottom < room.top + 60 || at.top > room.bottom - 30) G.show(desk, id);
      else act(card, desk.comments.find(id));
    });
  }

  const WHY_NOT = { next: 'It goes with your next review', out: 'Claude is on it' };
  const resolve = onCard((card, thread) => {
    const button = card.querySelector(thread.kind === 'private' ? '[data-resolve]' : '[data-settle]');
    if (thread.state === 'done') return;
    if (button && thread.kind === 'private') button.click();
    else if (button) button.focus();
    else if (WHY_NOT[thread.state] && thread.kind === 'private') WB.toast(WHY_NOT[thread.state]);
  });

  const answer = onCard((card) => {
    const to = card.querySelector('textarea') || card.querySelector('[data-answer]');
    if (to?.matches('button')) to.click();
    else to?.focus();
  });

  const halfAnswered = (desk) => desk.comments.every.peek().find((thread) => thread.kind === 'private' && R.hasWords(desk.replies.peek()[thread.id]));

  const addOrSend = inCentre((desk, event) => {
    const { target } = event;
    if (target !== document.body && !target.closest('.tf-centre')) return;
    const box = target.closest('[data-box]');
    if (box) {
      if (box.matches('[data-public-box]')) WB.toast('Everyone reads this one, so it’s only posted with its button');
      else box.querySelector('[data-add]').click();
      return;
    }
    const half = halfAnswered(desk);
    if (desk.isWritten()) {
      WB.toast('You have an unfinished comment');
      G.goToBox(desk);
    } else if (half) {
      WB.toast('You have an unfinished reply');
      G.show(desk, half.id);
    } else document.querySelector('.cr [data-send]')?.click();
  });

  WB.fill('ticket.keys', { id: 'review-comments', order: 20, keys: [
    { press: 'ArrowDown', show: '↑ ↓', label: 'Choose a line', run: onDiff((desk) => R.pick.step(desk, 1)) },
    { press: 'ArrowUp', run: onDiff((desk) => R.pick.step(desk, -1)) },
    { press: 'c', label: 'Comment on it', run: onDiff((desk, event) => { if (!event.repeat && !desk.merged.peek()) R.pick.comment(desk); }) },
    { press: 'n', show: 'N ⇧N', label: 'Next or previous comment', run: withDesk((desk) => G.step(desk, 1)) },
    { press: 'N', run: withDesk((desk) => G.step(desk, -1)) },
    { press: 'v', label: 'All comments', run: withDesk((desk) => G.toggleList(desk)) },
    { press: 'a', label: 'Answer', run: answer },
    { press: 'e', label: 'Resolve a private comment', run: resolve },
    { press: 'Enter', command: true, show: '⌘↩', label: 'Add the comment; with none open, send the review', run: addOrSend },
  ] });
})();
