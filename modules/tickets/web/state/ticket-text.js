// The ticket screen's state, one sheet per ticket: what GitLab has, and beside it what you changed, which stays on this page until you press
// Save to GitLab. WB.tickets.sheet(ticket):
//   page, activity        resources: the ticket as GitLab has it; its comments and what happened
//   kept per ticket, also over a reload: text ({ base, parts, count }, while you change the description), fields ({ name: { was, now, theirs } }), boxes
//   (the sections you're editing), drafts, version (a description from an email), words (a half-written comment)
//   parts(), value(name)  what the page shows       names (computed), unsaved   what isn't on GitLab yet
//   hold(), letGo()       the text you started from stays the one you change, whatever GitLab has by then, until nothing is left to save
//   edit, write, done, cancel, writeTesting, set(name, now), choose, chooseField, undoAll, save, saveFirst, comment
// A write to GitLab only comes from a button.

(() => {
  const { signal, computed, batch } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const W = T.words;
  const POLL_MS = 60000;
  const FRESH_MS = 15000;
  const sheets = new Map();
  const quietly = (promise, what) => promise.catch((error) => WB.quiet(error, what));
  const say = (words, undo) => WB.toast(WB.esc(words), 'info', undo ? { undo } : {});

  // Asked again only while it's in sight.
  function data(key, query) {
    let inSight = false;
    const options = { every: () => (inSight && WB.state.view === 'tickets' ? POLL_MS : 0), fresh: FRESH_MS };
    const page = WB.resource(`tickets page ${key}`, { url: `/api/ticket/page?${query}`, ...options });
    const activity = WB.resource(`tickets activity ${key}`, { url: `/api/ticket/activity?${query}`, ...options });
    const resume = () => { page.resume(); activity.resume(); };
    return { page, activity, resume, watch: (seen) => { inSight = seen; resume(); } };
  }
  WB.on('view-shown', () => sheets.forEach((sheet) => sheet.resume()));

  function kept(key) {
    const keep = (name, initial) => T.keptWords(key, `ticket ${name}`, initial);
    return { text: keep('text', null), fields: keep('fields', {}), boxes: keep('boxes', {}), drafts: keep('drafts', {}), version: keep('version', null), words: keep('comment', '') };
  }

  // What's shown, and what of it isn't on GitLab
  function reading(sheet) {
    const now = () => sheet.page.state.value.data;
    sheet.parts = () => sheet.text.value?.parts || W.partsOf(now()?.sections || []);
    sheet.part = (partKey) => sheet.parts().find((part) => part.key === partKey);
    sheet.value = (name) => (sheet.fields.value[name] ? sheet.fields.value[name].now : now()?.[name]);
    sheet.names = computed(() => W.changedNames(sheet.text.value, sheet.fields.value));
    const boxChanged = (partKey) => {
      const part = sheet.text.value?.parts.find((each) => each.key === partKey);
      return Boolean(part) && W.tidied(part, sheet.boxes.value[partKey]) !== part.body;
    };
    sheet.clashes = computed(() => Boolean(sheet.text.value?.parts.some((part) => part.clash) || Object.values(sheet.fields.value).some((field) => field.theirs)));
    sheet.unsaved = computed(() => sheet.names.value.length > 0 || sheet.clashes.value || Object.keys(sheet.boxes.value).some(boxChanged));
    sheet.movedOn = computed(() => Boolean(sheet.text.value && now()) && W.plain(now().description) !== W.plain(sheet.text.value.base));
    sheet.isDrafting = () => Boolean(sheet.version.value) || Object.keys(sheet.drafts.value).length > 0 || Object.keys(sheet.going.value).some((each) => each !== 'comment');
    sheet.isWriting = () => Boolean(sheet.text.peek() || Object.keys(sheet.fields.peek()).length || sheet.words.peek());
    // Why Save is off, or null.
    sheet.notYet = () => {
      if (sheet.clashes.value) return 'First choose which text stays';
      if (sheet.fields.value.title && !sheet.fields.value.title.now.trim()) return 'The ticket needs a title';
      if (Object.keys(sheet.boxes.value).length) return 'Finish the part you are editing first';
      return sheet.isDrafting() ? 'Keep the draft or throw it away first' : null;
    };
  }

  function changing(sheet) {
    const { text, fields, boxes } = sheet;
    sheet.hold = () => {
      const { data: page } = sheet.page.state.peek();
      if (!text.peek() && page) text.value = { base: page.description, parts: W.partsOf(page.sections), count: page.sections.length };
      return Boolean(text.peek());
    };
    const inUse = (part) => part.key in boxes.peek() || part.key in sheet.drafts.peek() || part.key in sheet.going.peek() || Boolean(part.clash);
    sheet.letGo = () => {
      if (!text.peek()) return;
      const parts = text.peek().parts.filter((part) => part.was !== null || part.body.trim() || inUse(part));
      const next = parts.length === text.peek().parts.length ? text.peek() : { ...text.peek(), parts };
      text.value = W.textChanged(next) || sheet.version.peek() || 'version' in sheet.going.peek() || parts.some(inUse) ? next : null;
    };
    sheet.put = (partKey, body) => { if (sheet.hold()) text.value = { ...text.peek(), parts: text.peek().parts.map((part) => (part.key === partKey ? { ...part, body } : part)) }; };

    sheet.write = (partKey, words) => { boxes.value = { ...boxes.peek(), [partKey]: words }; };
    sheet.edit = (partKey) => {
      if (sheet.saving.peek() || !sheet.hold()) return;
      const part = text.peek().parts.find((each) => each.key === partKey);
      if (part && !inUse(part)) sheet.write(partKey, W.plain(part.body));
    };
    sheet.done = (partKey) => batch(() => {
      if (!sheet.hold()) return;
      const part = sheet.part(partKey);
      if (part) sheet.put(partKey, W.tidied(part, boxes.peek()[partKey]));
      boxes.value = W.without(boxes.peek(), partKey);
      sheet.letGo();
    });
    sheet.cancel = (partKey) => {
      const words = boxes.peek()[partKey];
      const part = sheet.part(partKey);
      const lost = part && W.tidied(part, words) !== part.body;
      batch(() => { boxes.value = W.without(boxes.peek(), partKey); sheet.letGo(); });
      if (lost) say('Your edit is gone', () => sheet.back(part, () => sheet.write(partKey, words)));
    };
    // Puts something back on a part, unless you've started on that part again.
    sheet.back = (part, restore) => batch(() => {
      if (sheet.saving.peek() || !sheet.hold()) return;
      const isSaved = part.key === W.TESTING && text.peek().parts.some((each) => each.kind === 'testing' && each.key !== part.key);
      if (part.was === null && !sheet.part(part.key) && !isSaved) text.value = { ...text.peek(), parts: part.key === W.TESTING ? W.withTesting(text.peek().parts) : [...text.peek().parts, part] };
      const there = text.peek().parts.find((each) => each.key === part.key);
      if (there && !inUse(there)) restore();
      else say('You’ve changed that part since, so it stays as it is');
    });

    sheet.addTesting = () => {
      const has = sheet.parts().find((part) => part.kind === 'testing');
      if (has) return has.key;
      if (sheet.saving.peek() || !sheet.hold()) return null;
      text.value = { ...text.peek(), parts: W.withTesting(text.peek().parts) };
      return W.TESTING;
    };
    sheet.writeTesting = () => batch(() => {
      const partKey = sheet.addTesting();
      if (partKey) sheet.edit(partKey);
    });

    sheet.set = (name, now) => {
      if (sheet.saving.peek()) return;
      const before = fields.peek()[name];
      const was = before ? before.was : sheet.page.state.peek().data?.[name] ?? null;
      fields.value = W.isSame(was, now) ? W.without(fields.peek(), name) : { ...fields.peek(), [name]: { was, now } };
    };
    sheet.choose = (partKey, side) => batch(() => {
      text.value = { ...text.peek(), parts: W.settled(text.peek().parts, partKey, side) };
      sheet.letGo();
    });
    sheet.chooseField = (name, side) => {
      const { now, theirs } = fields.peek()[name];
      fields.value = side === 'theirs' || W.isSame(now, theirs.value) ? W.without(fields.peek(), name) : { ...fields.peek(), [name]: { was: theirs.value, now } };
    };

    sheet.undoAll = () => {
      const all = [text, fields, boxes, sheet.drafts, sheet.version];
      const before = all.map((each) => each.peek());
      batch(() => {
        sheet.stopAll();
        text.value = null;
        fields.value = {};
        boxes.value = {};
        sheet.drafts.value = {};
        sheet.version.value = null;
        sheet.left.value = [];
        sheet.trouble.value = null;
      });
      say('Back to what GitLab has', () => {
        if (text.peek() || Object.keys(fields.peek()).length) say('You’ve changed the ticket since, so it stays as it is');
        else batch(() => all.forEach((each, n) => { each.value = before[n]; }));
      });
    };
  }

  function writing(sheet) {
    const post = (path, body) => WB.api(path, { ...sheet.ids, ...body });

    function heard(answer) {
      const { page, hasClash } = answer;
      const isLeft = (name) => answer.left.some((each) => each.name === name);
      batch(() => {
        // The resource holds only what GitLab has: a section someone took out there isn't in it.
        sheet.page.set({ ...page, sections: page.sections.filter((section) => !section.added).map(({ clash, ...section }) => section) });
        if (!isLeft('description')) sheet.text.value = hasClash ? { base: page.description, parts: W.partsOf(page.sections), count: page.sections.filter((section) => !section.added).length } : null;
        const still = Object.entries(sheet.fields.peek()).filter(([name]) => !answer.saved.includes(name));
        sheet.fields.value = Object.fromEntries(still.map(([name, field]) => [name, name in answer.clashes ? { ...field, theirs: { value: answer.clashes[name] } } : field]));
        sheet.left.value = answer.left;
      });
    }

    // Everything you changed, in one press. Nothing on the page can be changed meanwhile.
    sheet.save = async () => {
      if (sheet.saving.peek() || sheet.notYet()) throw new Error(sheet.notYet() || 'It’s being saved already.');
      const text = W.textChanged(sheet.text.peek()) ? sheet.text.peek() : null;
      const fields = Object.fromEntries(Object.entries(sheet.fields.peek()).map(([name, { was, now }]) => [name, name === 'labels' ? { was: was.map((each) => each.name), now: now.map((each) => each.name) } : { was, now }]));
      sheet.saving.value = true;
      sheet.trouble.value = null;
      let answer;
      try {
        answer = await post('/api/ticket/save', { description: text && { base: text.base, sections: text.parts }, fields });
        heard(answer);
      } catch (error) {
        sheet.trouble.value = error.message;
        if (T.selectedKey.peek() !== sheet.key) WB.toast(WB.esc(`#${sheet.ids.iid} isn’t saved. ${error.message}`), 'error');
        throw error;
      } finally {
        sheet.saving.value = false;
      }
      if (answer.saved.length) {
        quietly(sheet.activity.reload(), "reading the ticket's comments");
        quietly(WB.reloadTickets(), 'asking for your tickets again');
      }
      return answer;
    };
    // Before a press that moves or closes the ticket: whether there was something to save. It goes on only when nothing is left.
    sheet.saveFirst = async () => {
      if (!sheet.unsaved.peek()) return false;
      await sheet.save();
      if (sheet.unsaved.peek()) throw new Error(`Not everything could be saved, so #${sheet.ids.iid} stays where it is.`);
      return true;
    };

    sheet.comment = async () => {
      const body = sheet.words.peek();
      sheet.posting.value = true;
      try {
        await post('/api/ticket/comment', { body });
        if (sheet.words.peek() === body) sheet.words.value = '';
      } catch (error) {
        WB.toast(WB.esc(`The comment on #${sheet.ids.iid} isn’t posted. ${error.message}`), 'error');
        throw error;
      } finally {
        sheet.posting.value = false;
      }
      await quietly(sheet.activity.reload(), "reading the ticket's comments");
    };
  }

  // Text as GitLab draws it: known from its answer, else asked for by itself.
  function drawing(sheet) {
    sheet.htmlOf = (body) => sheet.page.state.value.data?.sections.find((section) => section.body === body && section.html !== null)?.html;
    sheet.drawing = (body) => WB.resource(`tickets html ${sheet.key} ${body}`, {
      load: (abort) => WB.api('/api/ticket/html', { ...sheet.ids, project: sheet.page.state.peek().data?.project, text: body }, { signal: abort }).then((answer) => answer.html), fresh: Infinity,
    });
    sheet.choices = (name) => WB.resource(`tickets choices ${name} ${sheet.ids.projectId}`, { url: `/api/ticket/choices?what=${name}&${WB.ticketQuery(sheet.ids)}`, fresh: POLL_MS });
  }

  T.sheet = (ticket) => {
    const key = WB.ticketKey(ticket);
    if (sheets.has(key)) return sheets.get(key);
    const ids = { projectId: ticket.projectId, iid: ticket.iid };
    const sheet = { key, ids, ...data(key, WB.ticketQuery(ids)), ...kept(key), going: signal({}), saving: signal(false), posting: signal(false), trouble: signal(null), left: signal([]) };
    sheets.set(key, sheet);
    for (const part of [reading, changing, writing, drawing, T.drafting, T.finishing]) part(sheet);
    sheet.letGo(); // What was being written when the page went is gone.
    return sheet;
  };
})();
