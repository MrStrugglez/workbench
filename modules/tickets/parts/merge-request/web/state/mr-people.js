// The merge request's people, labels, milestone and talk, on each sheet (mr-store.js):
//   picked, pick(person), assign()      the first reviewers; the card goes with them
//   detail, openDetail(what), toggle(one), saveDetail, closeDetail      one detail being changed: { what, was, now }; choices(what) is a resource
//   cardLeft, moveCard()                the card that didn't go along: { step, column, text }
//   askAgain(person)                    a reviewer who wanted changes
//   words, say(id, text), reply(id), settle(thread, resolved)      comments: id is the thread's, or 'new'

(() => {
  const { signal, batch } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const CHOICES_FRESH_MS = 300000;
  const idOf = { assignees: (one) => one.id, reviewers: (one) => one.id, labels: (one) => one.name, milestone: (one) => one.id };
  const valuesOf = (page, what) => (what === 'milestone' ? [page.milestone].filter(Boolean) : page[what]);
  M.idOf = idOf;
  M.valuesOf = valuesOf;

  M.parts.push((sheet) => {
    sheet.picked = signal([]);
    sheet.detail = signal(null);
    sheet.cardLeft = signal(null);
    sheet.choices = (what) => {
      const kind = { assignees: 'people', reviewers: 'people' }[what] || what;
      const { projectId } = sheet.now();
      return WB.resource(`mr choices ${projectId} ${kind}`, { url: `/api/mr/choices?what=${kind}&mrProject=${projectId}`, fresh: CHOICES_FRESH_MS });
    };
    // Where the card goes; null when it's there already, or the board has no such column.
    const columnFor = (step) => {
      const { board } = sheet.now();
      const column = step && board?.columns[step];
      return column && column !== board.card ? column : null;
    };
    sheet.columnFor = columnFor;

    // Saves one detail. Only what you changed of it goes: `was` is what you started from.
    async function save(what, was, now) {
      const page = sheet.now();
      const all = [...was, ...now];
      const ids = (list) => list.map(idOf[what]);
      const step = what === 'reviewers' ? M.words.cardStep(was, now) : null;
      const column = columnFor(step);
      const body = what === 'milestone' ? { was: ids(was)[0] ?? null, now: ids(now)[0] ?? null } : { was: ids(was), now: ids(now) };
      const found = await sheet.post('details', { what, column, ...body });
      const added = now.filter((one) => !ids(was).includes(idOf[what](one)) && !found.missing.includes(idOf[what](one)));
      const names = M.words.shorts(added, all);
      const is = added.length > 1 ? 'are' : 'is';
      const lost = now.filter((one) => found.missing.includes(idOf[what](one)));
      if (found.card?.why) sheet.cardLeft.value = { step, column, text: `${names ? `${names} ${is} asked` : 'Saved'}. The card didn’t move` };
      else if (step) sheet.cardLeft.value = null;
      const moved = found.card && !found.card.why ? `, and the card of #${sheet.ids.iid} is in ${found.card.column}` : '';
      const words = what === 'reviewers' && added.length ? `${names} ${is} asked${moved}` : `Saved !${page.iid} on GitLab${moved}`;
      if (!found.card?.why) WB.toast(WB.esc(words));
      if (lost.length) WB.toast(WB.esc(`GitLab didn’t keep ${M.words.shorts(lost, all)}. The free edition takes one at a time.`), 'error');
      return step;
    }

    sheet.pick = (person) => {
      const others = sheet.picked.peek().filter((one) => one.id !== person.id);
      sheet.picked.value = others.length === sheet.picked.peek().length ? [...others, person] : others;
    };
    sheet.assign = sheet.trying('assign', async () => {
      const picked = sheet.picked.peek();
      if (!picked.length) return;
      await save('reviewers', sheet.now().reviewers, [...sheet.now().reviewers, ...picked]);
      sheet.picked.value = [];
      await sheet.after({ big: true });
    });

    sheet.openDetail = (what) => batch(() => {
      const was = valuesOf(sheet.now(), what);
      sheet.trouble.value = { ...sheet.trouble.peek(), detail: null };
      sheet.detail.value = { what, was, now: was, mr: sheet.now().iid };
    });
    sheet.closeDetail = () => {
      if (!sheet.detail.peek() || sheet.doing.peek().detail) return false;
      sheet.detail.value = null;
      return true;
    };
    sheet.toggle = (one) => {
      const { what, now } = sheet.detail.peek();
      const id = idOf[what];
      const others = now.filter((each) => id(each) !== id(one));
      const isOn = others.length !== now.length;
      sheet.detail.value = { ...sheet.detail.peek(), now: isOn ? others : what === 'milestone' || what === 'assignees' ? [one] : [...others, one] };
    };
    sheet.saveDetail = sheet.trying('detail', async () => {
      const { what, was, now } = sheet.detail.peek();
      const step = await save(what, was, now);
      sheet.detail.value = null;
      await sheet.after({ big: Boolean(step) });
    });

    sheet.moveCard = async () => {
      const { step, column } = sheet.cardLeft.peek();
      const found = await WB.api('/api/mr/card', { ...sheet.ids, step, column });
      if (found.why) throw new Error(`The card didn’t move: ${found.why}`);
      sheet.cardLeft.value = null;
      WB.toast(WB.esc(`The card of #${sheet.ids.iid} is in ${found.column}`));
      await sheet.after({ big: true });
    };

    // A merged ticket that isn't among yours (My tickets hands over the others).
    sheet.handOver = async () => {
      const column = sheet.now().board?.columns.testing;
      const found = await WB.api('/api/mr/card', { ...sheet.ids, step: 'testing', column });
      if (found.why) throw new Error(`The card didn’t move: ${found.why}`);
      WB.toast(WB.esc(`#${sheet.ids.iid} handed to testing`));
      await sheet.after({ big: true });
    };

    sheet.askAgain = async (person) => {
      await sheet.post('again', { username: person.username });
      WB.toast(WB.esc(`${person.short} is asked again`));
      await sheet.after({ big: true });
    };

    // Talk. What's typed goes only when it was sent.
    sheet.words = T.keptWords(sheet.key, 'mr says', {});
    sheet.put = (id, text) => {
      const { [id]: _, ...rest } = sheet.words.peek();
      sheet.words.value = text ? { ...rest, [id]: text } : rest;
    };
    const told = async () => {
      const diff = WB.reviewPage?.desk(sheet.key);
      if (diff?.threads.state.peek().data) M.quietly(diff.threads.reload(), "reading the diff's comments");
      await sheet.after();
    };
    sheet.reply = (id) => sheet.trying(`say ${id}`, async () => {
      const body = sheet.words.peek()[id];
      await sheet.post('say', { body, thread: id === 'new' ? null : id });
      if (sheet.words.peek()[id] === body) sheet.put(id, '');
      await told();
    })();
    sheet.settle = async (thread, resolved, about = sheet.about()) => {
      await WB.api('/api/mr/settle', { ...about, thread, resolved });
      const undo = () => sheet.settle(thread, !resolved, about).catch((error) => WB.toast(WB.esc(`!${about.mr}: ${error.message}`), 'error'));
      WB.toast(resolved ? 'Resolved on GitLab' : 'Opened again on GitLab', 'info', { undo });
      await told();
    };

    // To Claude, through the diff's comments: nothing goes to GitLab.
    sheet.hand = async (entry) => {
      const desk = WB.reviewPage?.desk(sheet.key);
      if (!desk.comments.find(`gl:${entry.id}`)) await desk.threads.reload();
      const thread = desk.comments.find(`gl:${entry.id}`);
      if (!thread) throw new Error('The comment isn’t there any more.');
      await desk.talk.hand(thread);
    };
  });
})();
