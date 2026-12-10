// The comments of a ticket, added to each desk (review-data.js), and everything you can do with them.
//   comments: every (both kinds in one shape, domain/review-threads.js), list (in the one order), on(file), find(id)
//   at (the one you're on, shared by the list and the diff), listing (the list is the centre), cameFrom (you came from the list),
//   box (the lines a comment is being written on) and words ({ kind, body, images }: one unfinished comment per ticket), boxSeen,
//   replies (half-written ones, by thread), note (the overall note), waiting (how many go with your next review)
// Whatever you write is kept per ticket until it's sent, and only that clears it.
//   talk: what the buttons do. trying(id, task) keeps what goes on with a box or thread: `doing`, when its words can't be changed, and
//   `trouble`, the failure to show beside them.
// Claude and GitLab only ever hear from a button: nothing here runs by itself but reading again.

(() => {
  const { signal, computed, effect, untracked, batch } = WB.ui;
  const R = WB.reviewPage;
  const T = WB.tickets;
  if (!T.newPage) return;
  const O = R.order;
  const NO_WORDS = { kind: 'private', body: '', images: [] };
  const NO_THREADS = [];
  const hasWords = (words) => Boolean(words && (words.body.trim() || words.images?.length));
  const quietly = (promise, what) => promise.catch((error) => WB.quiet(error, what));

  function comments(desk) {
    const share = R.sharer((thread) => thread.id);
    const every = computed(() => {
      const review = desk.review.state.value.data;
      const working = T.chatLook(desk.key) === 'working';
      return share([...(review?.threads || []).map(O.fromPrivate), ...(desk.threads.state.value.data?.threads || []).map((thread) => O.fromGitLab(thread, { review, working }))]);
    });
    const byPath = new Map();
    const alike = (a, b) => a.length === b.length && a.every((each, i) => each === b[i]);
    return {
      every,
      list: computed(() => O.sorted(every.value, desk.files.value)),
      find: (id) => every.value.find((thread) => thread.id === id) || null,
      // The same list as long as nothing in it changed.
      on(file) {
        const found = every.value.filter((thread) => thread.path && O.fileOf(thread, [file]));
        const was = byPath.get(file.path) || NO_THREADS;
        if (alike(was, found)) return was;
        byPath.set(file.path, found);
        return found;
      },
    };
  }

  function unfinished(desk) {
    const box = T.keptWords(desk.key, 'comment on');
    const words = T.keptWords(desk.key, 'comment', NO_WORDS);
    const replies = T.keptWords(desk.key, 'replies', {});
    const without = (all, id) => Object.fromEntries(Object.entries(all).filter(([each]) => each !== id));
    return {
      box, words, replies, note: T.keptWords(desk.key, 'overall note', ''),
      boxSeen: signal(false),
      isWritten: () => Boolean(box.value) && hasWords(words.value),
      write: (change) => { words.value = { ...words.peek(), ...change }; },
      closeBox: () => batch(() => { box.value = null; words.value = NO_WORDS; }),
      replyTo: (id) => replies.value[id] || null,
      writeReply: (id, change) => { replies.value = { ...replies.peek(), [id]: { body: '', images: [], ...replies.peek()[id], ...change } }; },
      dropReply: (id) => { replies.value = without(replies.peek(), id); },
    };
  }

  function talk(desk) {
    const trouble = signal({});
    const doing = signal({});
    const post = (path, body) => WB.api(path, { ...desk.ids, ...body });

    // A failure stays beside the words it's about, also when they were out of sight by then.
    const trying = (id, task) => async () => {
      batch(() => {
        trouble.value = { ...trouble.peek(), [id]: null };
        doing.value = { ...doing.peek(), [id]: true };
      });
      try {
        return await task();
      } catch (error) {
        trouble.value = { ...trouble.peek(), [id]: error.message };
        throw error;
      } finally {
        doing.value = { ...doing.peek(), [id]: false };
      }
    };

    // Private
    async function change(action, payload) {
      await desk.inTurn(async () => desk.review.set(await post('/api/review/change', { action, ...payload })));
      WB.emit('review-changed', desk.key);
      return desk.review.state.peek().data;
    }
    async function add() {
      const { path, side, line, endLine, code } = desk.box.peek();
      const { body, images } = desk.words.peek();
      const review = await change('create', { path, side, line, endLine, snippet: code, body, images });
      desk.closeBox();
      return review.threads[review.threads.length - 1].id;
    }
    async function addReply(thread) {
      const { body, images } = desk.replies.peek()[thread.id];
      await change('reply', { id: thread.id, body, images });
      desk.dropReply(thread.id);
    }
    // A waiting reply goes by itself; a comment with everything in it. Answers what takes it back.
    async function remove(thread) {
      const reply = [...thread.messages].reverse().find((message) => message.draft);
      if (reply) {
        await change('delete-reply', { id: thread.id, index: reply.index });
        return () => change('reply', { id: thread.id, body: reply.body, images: reply.images });
      }
      const [{ body, images }] = thread.messages;
      await change('delete', { id: thread.id });
      return () => change('create', { path: thread.path, side: thread.side, line: thread.line, endLine: thread.endLine, snippet: thread.code, body, images });
    }

    // To Claude
    async function send() {
      const summary = desk.note.peek();
      const { chatId } = await desk.inTurn(() => post('/api/review/submit', { track: 'mine', summary, chatId: WB.activeChatId?.() }));
      if (desk.note.peek() === summary) desk.note.value = '';
      await heard(chatId);
    }
    async function hand(thread) {
      const { chatId } = await desk.inTurn(() => post('/api/review/submit', { track: 'gitlab', gitlab: [thread.thread], chatId: WB.activeChatId?.() }));
      await heard(chatId);
    }
    async function heard(chatId) {
      WB.emit('chat-started', { id: chatId, key: desk.key });
      await quietly(desk.review.reload(), 'reading your review');
      WB.emit('review-changed', desk.key);
    }
    // Answers whether the draft went in the box: not over words of your own, also not ones that came meanwhile.
    async function draft(thread) {
      const { body } = await post('/api/gitlab/draft-reply', { thread: thread.thread });
      if (hasWords(desk.replies.peek()[thread.id])) return false;
      desk.writeReply(thread.id, { body });
      return true;
    }

    // On GitLab, as you. What it answers is read again, here and for My tickets; failing to isn't a failed post.
    async function told() {
      await quietly(desk.threads.reload(), "reading GitLab's comments");
      quietly(T.askMine('refresh'), 'asking for your tickets again');
    }
    async function comment() {
      const { path, side, endLine, text } = desk.box.peek();
      const file = desk.files.peek().find((each) => each.path === path);
      const now = { path, version: file?.nowVersion };
      try {
        await post('/api/gitlab/comment', { body: desk.words.peek().body, at: { path: side === 'old' && file ? file.oldPath : path, side, line: endLine, text, now } });
      } catch (error) {
        desk.readAgain(); // The file may have changed: the box then goes along with its line.
        throw error;
      }
      desk.closeBox();
      await told();
    }
    async function reply(thread) {
      const { body } = desk.replies.peek()[thread.id];
      await post('/api/gitlab/reply', { thread: thread.thread, body });
      if (desk.replies.peek()[thread.id]?.body === body) desk.dropReply(thread.id);
      await told();
    }
    async function settle(thread, resolved) {
      await post('/api/gitlab/resolve', { thread: thread.thread, resolved });
      await told();
    }

    return { trouble, doing, trying, change, add, addReply, remove, send, hand, draft, comment, reply, settle };
  }

  R.deskParts.push((desk) => {
    Object.assign(desk, unfinished(desk), {
      comments: comments(desk),
      at: T.kept(desk.key, 'comment at'),
      listPlace: T.kept(desk.key, 'comments place'),
      doneOpen: signal(false),
      cameFrom: signal(false),
      drafting: signal({}),
      mr: computed(() => desk.threads.state.value.data?.mrIid || null),
      // GitLab couldn't be asked: its comments are as last seen, and nothing can be posted.
      unreached: computed(() => desk.threads.state.value.stale || desk.threads.state.value.status === 'failed'),
      talk: talk(desk),
    });
    desk.waiting = computed(() => desk.comments.every.value.filter((thread) => thread.kind === 'private' && !thread.suggested)
      .reduce((sum, thread) => sum + (thread.state === 'next' && !thread.messages.some((message) => message.draft) ? 1 : 0) + thread.messages.filter((message) => message.draft).length, 0));
    // The box keeps to its line when the file changes. (The old side is the base's only where it was picked at All changes.)
    effect(() => {
      const box = desk.box.value;
      const file = box?.around && desk.files.value.find((each) => each.path === box.path);
      if (!file || (box.side === 'old' ? box.level !== 'all' : box.version === file.nowVersion)) return;
      const next = O.follow(O.linesOf(file), box, file.nowVersion);
      if (JSON.stringify(next) !== JSON.stringify(box)) desk.box.value = next;
    });
    // The one you're on when it has no place in the diff: on no line, or its file isn't changed any more.
    desk.aside = computed(() => {
      const thread = desk.at.value && desk.comments.find(desk.at.value);
      return thread && !O.fileOf(thread, desk.files.value) ? thread : null;
    });
  });

  R.hasWords = hasWords;
  R.isWriting = (desk, file) => (desk.box.value?.path === file.path && desk.isWritten()) || desk.comments.on(file).some((thread) => hasWords(desk.replies.value[thread.id]));

  // GitLab's comments follow each of My tickets' asks, so what's counted there and here is equally old.
  let asked = '';
  WB.on('ready', () => effect(() => {
    const { at, problem } = T.mine.state.value.data || {};
    const now = `${at} ${problem?.kind || ''}`;
    untracked(() => {
      const desk = R.openDesk();
      const before = asked;
      asked = now;
      if (before && before !== now && desk?.threads.watched()) quietly(desk.threads.reload(), "reading GitLab's comments");
    });
  }));
})();
