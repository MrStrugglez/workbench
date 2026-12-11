// The merge request's text, and making one, on each sheet (mr-store.js):
//   form                 while you write: { mr (0: a new one), title, description, was (GitLab's when you started), claude, clash, before }, kept until it's saved
//   edit, write(name, text), saveText, cancelText (Undo), useTheirs, useMine
//   drafting, draft(), stopDraft()   Claude's title and description, in the same boxes: nothing is saved by it
//   make(), made         pushes, makes the merge request and moves the card; what of that went wrong

(() => {
  const { signal, computed, batch } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const same = (a, b) => a.title === b.title && a.description === b.description;
  const textOf = ({ title, description }) => ({ title, description });

  M.parts.push((sheet) => {
    const kept = T.keptWords(sheet.key, 'mr text', null);
    const here = (page) => (page?.kind === 'mr' ? page.iid : 0);
    sheet.form = computed(() => (kept.value && kept.value.mr === here(sheet.page.state.value.data) ? kept.value : null));
    sheet.drafting = signal(null);
    sheet.made = signal(null);
    const say = (text, undo) => WB.toast(WB.esc(text), 'info', undo ? { undo } : {});
    const start = () => ({ mr: here(sheet.now()), ...textOf(sheet.now()), was: textOf(sheet.now()) });

    sheet.edit = () => { if (!sheet.form.peek() && !sheet.drafting.peek()) kept.value = start(); };
    sheet.write = (name, text) => { kept.value = { ...(sheet.form.peek() || start()), [name]: text }; };
    const back = (form) => () => {
      if (kept.peek()) say('You’ve started on the text again, so it stays as it is');
      else kept.value = form;
    };
    // Closes the boxes; a draft gives back what you had written before it.
    sheet.cancelText = () => {
      const form = sheet.form.peek();
      if (!form) return;
      kept.value = form.before || null;
      if (form.claude) say('The draft is gone', () => { if (!kept.peek() || kept.peek() === form.before) kept.value = form; });
      else if (!same(form, form.was)) say('Your edit is gone', back(form));
    };

    // Someone else changed it too: both are shown, and you choose.
    sheet.useMine = () => { const { clash, ...form } = sheet.form.peek(); kept.value = { ...form, was: clash }; };
    sheet.useTheirs = () => {
      const form = sheet.form.peek();
      kept.value = null;
      say('GitLab’s text stays', back(form));
    };

    async function put(mr, was, now) {
      const found = await sheet.post('text', { mr, was, now });
      await sheet.after();
      return found;
    }
    sheet.saveText = sheet.trying('text', async () => {
      const form = sheet.form.peek();
      const now = textOf(form);
      const found = await put(form.mr, form.was, now);
      const still = kept.peek() && kept.peek().mr === form.mr ? kept.peek() : null;
      if (found.clash) {
        if (still) kept.value = { ...still, clash: found.clash };
        return false;
      }
      if (!found.whole) {
        kept.value = { mr: form.mr, ...now, was: found.text };
        throw new Error('GitLab didn’t save the whole description. All of it is still here.');
      }
      if (still && same(still, now)) kept.value = null;
      else if (still) kept.value = { ...still, was: found.text, claude: false, before: null };
      if (!same(form.was, found.text)) say(`Saved !${form.mr} on GitLab`, () => undo(form, found.text));
      return true;
    });
    const undo = (form, saved) => put(form.mr, saved, form.was).then(
      (found) => say(found.clash ? `!${form.mr} was changed on GitLab since, so it stays as it is` : `!${form.mr} has its old text again`),
      (error) => WB.toast(WB.esc(`!${form.mr}: ${error.message}`), 'error'));

    // Claude's draft
    sheet.draft = async () => {
      if (sheet.drafting.peek()) return;
      const run = { before: sheet.form.peek(), from: sheet.form.peek() || start() };
      sheet.drafting.value = run;
      try {
        const found = await WB.api('/api/mr/write', { ...sheet.ids, ...textOf(run.from) });
        if (sheet.drafting.peek() !== run) return;
        // Written in another window meanwhile: that's what throwing the draft away gives back.
        const before = kept.peek() && kept.peek().mr === run.from.mr ? kept.peek() : null;
        kept.value = { mr: run.from.mr, ...found, was: run.from.was, claude: true, before: before?.claude ? before.before : before };
      } catch (error) {
        if (sheet.drafting.peek() === run) WB.toast(WB.esc(`#${sheet.ids.iid}: No draft this time. ${error.message}`), 'error');
      } finally {
        if (sheet.drafting.peek() === run) sheet.drafting.value = null;
      }
    };
    sheet.stopDraft = () => {
      sheet.drafting.value = null;
      say('No draft this time');
    };

    // Making one
    sheet.make = sheet.trying('make', async () => {
      const page = sheet.now();
      const form = sheet.form.peek() || start();
      const words = textOf(form);
      sheet.made.value = null;
      const found = await WB.api('/api/mr/make', { ...sheet.ids, branch: page.branch, ...words });
      if (!found.iid) {
        const { push, mr } = found.failed;
        if (mr) sheet.made.value = { pushed: true, said: mr.said };
        await sheet.after({ big: true });
        throw new Error(push ? push.said : `Pushed. GitLab didn’t make the merge request: ${mr.said}`);
      }
      batch(() => {
        kept.value = found.whole ? null : { mr: found.iid, ...words, was: null };
        if (found.failed.card) sheet.cardLeft.value = { step: 'progress', column: found.column, text: `Created !${found.iid}. The card didn’t move` };
      });
      await sheet.after({ big: true });
      if (!found.whole) {
        kept.value = { ...kept.peek(), was: textOf(sheet.now()) };
        sheet.say('warn', `Created !${found.iid}. GitLab didn’t save the whole description. All of it is in the box.`, `#${sheet.ids.iid}`);
      } else say(found.made ? `Created !${found.iid} on GitLab` : `There was one already: !${found.iid}`);
    });
  });
})();
