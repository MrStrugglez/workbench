// How you're looking at a ticket's diff, added to each desk (review-data.js) and kept per ticket: the level (in the address),
// your place in it, the reviewed files and gaps you opened, the folders you closed.
//   level (asked for), shown ({ level, files }: what's on screen, the one before until the level's answer is in), current (the
//   file at the top), listing (the comments' list is over it), place (kept; null until you've been here), isOpen(file), open/close, sees(file) (whether the level shows
//   all of it you haven't reviewed), partOf(file) ('since' | 'whole'), linesOf(file), nextLeft(file)
// WB.reviewPage.split: side by side, the same for every ticket.

(() => {
  const { signal, computed, effect, untracked } = WB.ui;
  const R = WB.reviewPage;
  const T = WB.tickets;
  if (!T.newPage) return;
  const LEVELS = ['all', 'since', 'uncommitted'];
  const SPLIT = 'workbench.tickets-review.split';
  const MOST_KEPT = 200;
  const COMMENTS = 'comments';

  R.LEVELS = LEVELS;
  // One of Claude's replies is a level of its own: reply-<its id>, from "See what changed" in the chat.
  const REPLY = /^reply-(\d+)$/;
  R.replyOf = (name) => REPLY.exec(name || '')?.[1] || null;
  const isLevel = (name) => LEVELS.includes(name) || Boolean(R.replyOf(name));
  R.split = signal(localStorage.getItem(SPLIT) === '1');
  effect(() => localStorage.setItem(SPLIT, R.split.value ? '1' : '0'));

  // A list kept per ticket that things are put in and taken out of.
  function keptList(key, name) {
    const list = T.kept(key, name, []);
    return {
      list,
      has: (value) => list.value.includes(value),
      set(value, on) {
        if (list.peek().includes(value) === on) return;
        list.value = on ? [...list.peek(), value].slice(-MOST_KEPT) : list.peek().filter((each) => each !== value);
      },
    };
  }

  R.deskParts.push((desk) => {
    const behind = T.frame.behind(desk.key);
    const opened = keptList(desk.key, 'opened files');
    const gaps = keptList(desk.key, 'opened gaps');
    const folders = keptList(desk.key, 'closed folders');
    // The list of comments lies over the level you came from.
    const listing = computed(() => behind.value === COMMENTS);
    const under = T.kept(desk.key, 'level', 'all');
    const named = computed(() => (listing.value ? under.value : behind.value));
    const level = computed(() => (isLevel(named.value) && !desk.merged.value ? named.value : 'all'));
    effect(() => { if (!listing.value) under.value = level.value; });
    const resourceOf = (name) => (name === 'uncommitted' ? desk.uncommitted : R.replyOf(name) ? desk.reply(R.replyOf(name)) : desk.all);
    const answer = computed(() => resourceOf(level.value).state.value);

    const filesAt = (name, data) => {
      if (name === 'since') return data.files.filter((file) => !desk.isReviewed(file));
      return data.files.filter((file) => !file.undone);
    };
    // The level's own once it's in; until then the one before stays.
    let last = null;
    const source = computed(() => {
      if (answer.value.data) last = { level: level.value, data: answer.value.data };
      return last;
    });
    const same = (a, b) => a.length === b.length && a.every((file, i) => file === b[i]);
    let before = null;
    const shown = computed(() => {
      if (!source.value) return null;
      const { level: name, data } = source.value;
      const files = filesAt(name, data);
      if (before?.level === name && same(before.files, files) && before.note === data.note) return before;
      before = { level: name, files, note: data.note };
      return before;
    });

    const partOf = (file) => (shown.value.level === 'since' && desk.since(file) ? 'since' : 'whole');
    const diffOf = (file) => (partOf(file) === 'since' ? desk.since(file) : file);
    const inLevel = (path) => shown.value?.files.find((file) => file.path === path) || null;
    const sees = (file) => {
      const here = inLevel(file.path);
      return Boolean(here) && !here.unseen;
    };
    const nextLeft = (file) => {
      const { files } = shown.value;
      const from = files.findIndex((each) => each.path === file.path);
      return [...files.slice(from + 1), ...files.slice(0, from)].find((each) => !desk.isReviewed(each)) || null;
    };

    Object.assign(desk, {
      level, listing, answer, shown, partOf, diffOf, inLevel, sees, nextLeft, folders, gaps,
      current: signal(null),
      place: T.kept(desk.key, 'place'),
      seen: T.kept(desk.key, 'changes seen', false),
      isOpen: (file) => (!desk.merged.value && !desk.isReviewed(file)) || opened.has(file.path),
      setOpen: opened.set,
      linesOf: (file) => diffOf(file).hunks.flatMap((hunk) => hunk.lines),
      gapsOf: (file) => gaps.list.value.filter((id) => id.startsWith(`${file.path}:`)).map((id) => id.slice(file.path.length + 1)),
      resourceOf,
      // Where you were before a reply's changes, to come back to with All changes.
      beforeReply: null,
      setLevel: (name) => {
        if (isLevel(name) && (name !== level.peek() || listing.peek() || T.frame.panel.peek())) T.frame.go(name);
      },
      openList: () => T.frame.go(COMMENTS),
    });
  });

  // The ticket's text was on screen and its first changes came: the text stays, as the ticket's screen over them, and the
  // button above it leads to the changes.
  let textWas = null;
  WB.on('ready', () => effect(() => {
    const key = T.selectedKey.value;
    const has = key ? R.desk(key).hasChanges.value : null;
    if (has && textWas === key && !T.frame.panel.peek()) untracked(() => T.frame.go('ticket', { replace: true }));
    textWas = has === false ? key : null;
  }));

  // Claude reads the changes and leaves private comments; nothing is edited.
  R.askSecondPair = async (desk) => {
    const { chatId } = await WB.api('/api/review/self', { ...desk.ids, level: 'all', chatId: WB.activeChatId?.() });
    WB.emit('chat-started', { id: chatId, key: desk.key });
  };
})();
