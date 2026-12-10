// Drafts on the ticket's screen: ✍️ asks Claude once, and the answer goes beside your text until you keep it or throw it away. Added to each
// sheet (ticket-text.js):
//   going                 what's being written now: { part key | 'version' | 'comment': a number }, stopped by taking it out
//   draft(key), draftAll(), draftTesting(), draftVersion() (from an email), draftComment(), change(key)
//   keep(key), drop(key), keepVersion(), dropVersion(), stop(key), stopAll()
// An answer that comes after you stopped it, or after its part is gone, changes nothing.

(() => {
  const { batch } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const W = T.words;
  const KEPT = 'Kept. Not on GitLab until you save.';
  const say = (words, undo) => WB.toast(WB.esc(words), 'info', undo ? { undo } : {});
  let asks = 0;

  T.drafting = (sheet) => {
    const { text, boxes, drafts, version, going } = sheet;
    const isFree = (part) => !(part.key in boxes.peek() || part.key in drafts.peek() || part.key in going.peek() || part.clash);
    const canWrite = (part) => part.kind === 'section' && !(part.level === 1 && !part.body);

    sheet.stop = (...keys) => batch(() => {
      going.value = W.without(going.peek(), ...keys);
      sheet.letGo();
    });
    sheet.stopAll = () => { going.value = 'comment' in going.peek() ? { comment: going.peek().comment } : {}; };

    // Asks for these keys; `take(answer, still)` gets the ones that still wait for it.
    async function ask(keys, body, take) {
      const mine = asks += 1;
      going.value = { ...going.peek(), ...Object.fromEntries(keys.map((key) => [key, mine])) };
      const waiting = () => keys.filter((key) => going.peek()[key] === mine);
      try {
        const answer = await WB.api('/api/ticket/draft', { ...sheet.ids, title: sheet.value('title'), sections: sheet.parts(), ...body });
        const still = waiting();
        batch(() => {
          going.value = W.without(going.peek(), ...still);
          if (still.length) take(answer, still);
          sheet.letGo();
        });
      } catch (error) {
        const still = waiting();
        sheet.stop(...still);
        if (still.length) WB.toast(WB.esc(`#${sheet.ids.iid}: ${error.message}`), 'error');
      }
    }

    const offer = (key, words) => { if (words && sheet.hold() && text.peek().parts.some((part) => part.key === key)) drafts.value = { ...drafts.peek(), [key]: { text: words } }; };
    const askSections = (keys) => ask(keys, { what: 'sections', keys }, (answer, still) => {
      still.forEach((key) => offer(key, answer.drafts[key]));
      const missing = still.filter((key) => !answer.drafts[key]).map((key) => W.nameOf(sheet.part(key)));
      if (missing.length) say(`No draft came for ${missing.join(', ')}`);
    });
    const askTesting = (key) => ask([key], { what: 'testing' }, (answer) => offer(key, answer.text));

    sheet.draft = (key) => {
      if (sheet.saving.peek() || !sheet.hold()) return;
      const part = sheet.part(key);
      if (part && isFree(part)) (part.kind === 'testing' ? askTesting(key) : askSections([key]));
    };
    sheet.draftAll = () => {
      if (sheet.saving.peek() || !sheet.hold()) return;
      const parts = sheet.parts().filter(isFree);
      const keys = parts.filter(canWrite).map((part) => part.key);
      if (keys.length) askSections(keys);
      parts.filter((part) => part.kind === 'testing').forEach((part) => askTesting(part.key));
    };
    sheet.draftTesting = () => {
      const key = sheet.addTesting();
      if (key) sheet.draft(key);
    };

    // A change to a draft: it stays as it is until the changed one comes.
    sheet.wish = (key, wish) => { drafts.value = { ...drafts.peek(), [key]: { ...drafts.peek()[key], wish } }; };
    sheet.change = (key) => {
      const draft = drafts.peek()[key];
      if (!draft?.wish?.trim() || key in going.peek()) return;
      ask([key], { what: 'change', heading: sheet.part(key).heading, draft: draft.text, wish: draft.wish.trim() }, (answer) => offer(key, answer.text));
    };
    sheet.look = (key, mine) => { drafts.value = { ...drafts.peek(), [key]: { ...drafts.peek()[key], mine } }; };

    sheet.keep = (key) => {
      const draft = drafts.peek()[key];
      const before = sheet.part(key);
      batch(() => {
        sheet.put(key, W.tidied(before, draft.text));
        drafts.value = W.without(drafts.peek(), key);
        sheet.letGo();
      });
      const now = W.tidied(before, draft.text);
      say(KEPT, () => {
        const part = sheet.part(key);
        if (part && part.body !== now) say('You’ve changed that part since, so it stays as it is');
        else if (!sheet.saving.peek()) sheet.back({ ...before }, () => { sheet.put(key, before.body); drafts.value = { ...drafts.peek(), [key]: draft }; });
      });
    };
    sheet.drop = (key) => {
      const draft = drafts.peek()[key];
      const part = sheet.part(key);
      batch(() => { drafts.value = W.without(drafts.peek(), key); sheet.letGo(); });
      say('Draft thrown away', () => { if (!sheet.saving.peek()) sheet.back(part, () => { drafts.value = { ...drafts.peek(), [key]: draft }; }); });
    };

    // A description from a pasted email
    sheet.draftVersion = () => {
      if (sheet.saving.peek() || version.peek() || 'version' in going.peek() || !sheet.hold()) return;
      ask(['version'], { what: 'email' }, (answer) => {
        version.value = { sections: answer.sections, missing: answer.missing };
      });
    };
    sheet.lookVersion = (email) => { version.value = { ...version.peek(), email }; };
    sheet.keepVersion = () => {
      if (!sheet.hold()) return;
      const before = text.peek();
      const was = version.peek();
      batch(() => {
        text.value = { ...before, parts: was.sections.map((section) => ({ ...section, was: null })) };
        version.value = null;
      });
      const after = text.peek();
      say(KEPT, () => {
        if (text.peek() !== after || sheet.saving.peek()) say('You’ve changed the description since, so it stays as it is');
        else batch(() => { text.value = before; version.value = was; });
      });
    };
    sheet.dropVersion = () => {
      const was = version.peek();
      batch(() => { version.value = null; sheet.letGo(); });
      say('Claude’s version thrown away', () => { if (!version.peek() && !sheet.unsaved.peek() && sheet.hold()) version.value = was; });
    };

    // A comment goes in the box, never over words of yours, also not ones that came meanwhile.
    sheet.draftComment = () => {
      if (sheet.words.peek().trim()) return say('Your own words are still there. Clear them first.');
      if ('comment' in going.peek()) return undefined;
      return ask(['comment'], { what: 'comment' }, (answer) => {
        if (sheet.words.peek().trim()) say('You wrote something meanwhile, so the draft stayed out');
        else sheet.words.value = answer.text;
      });
    };
  };
})();
