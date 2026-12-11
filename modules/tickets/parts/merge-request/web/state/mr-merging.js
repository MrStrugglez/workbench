// Merging, on each sheet (mr-store.js):
//   options, setOption   squash, its message and deleting the branch: as GitLab has them until you change them, then kept until it's merged
//   asked                the one question: { auto, sha } as they were on the screen when it opened; ask(auto), leave()
//   merging              'merging' · 'checking' (GitLab didn't say whether it merged: it's only read again, never merged again) · null
//   merge(), cancelAuto(), ready()

(() => {
  const { computed, effect, untracked, batch, signal } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const LOOKS = 5;
  const NO_ANSWER = 'GitLab didn’t answer. Checking whether it merged…';

  M.parts.push((sheet) => {
    const changed = T.keptWords(sheet.key, 'mr merge', {});
    const mine = (page) => (changed.value.mr === page.iid ? changed.value : {});
    sheet.forbidden = signal(null);
    // A merge GitLab took (or that a newer commit stopped) is over for the commit it named: no merge for it is offered again. Setting it to
    // merge by itself isn't: cancelled, it can be set again.
    sheet.spent = signal(null);
    sheet.isSpent = (page) => sheet.spent.value?.mr === page.iid && sheet.spent.value.sha === page.sha;
    sheet.options = computed(() => {
      const page = sheet.page.state.value.data;
      if (page?.kind !== 'mr') return {};
      const { squash, message, remove } = mine(page);
      return { squash: page.squashForced ? page.squash : squash ?? page.squash, message: message ?? page.squashMessage, remove: remove ?? page.remove };
    });
    sheet.setOption = (name, value) => { changed.value = { ...mine(sheet.now()), mr: sheet.now().iid, [name]: value }; };

    // It asks once. What's answered is what the screen showed then.
    sheet.ask = (auto) => {
      const page = sheet.now();
      if (sheet.merging.peek() || !page?.box?.merge || sheet.isSpent(page)) return;
      // What the question says is part of what's answered: the work it leaves behind, and its caution.
      const asked = { auto, sha: page.sha, mr: page.iid, work: M.words.workIn(page.work), caution: page.box.merge.caution || null };
      batch(() => { sheet.told.value = null; sheet.asked.value = asked; });
      sheet.page.resume();
    };
    sheet.leave = () => {
      if (!sheet.asked.peek()) return false;
      sheet.asked.value = null;
      return true;
    };
    effect(() => {
      const page = sheet.page.state.value.data;
      const asked = sheet.asked.value;
      if (!asked || !page) return;
      const why = page.kind !== 'mr' || page.iid !== asked.mr ? 'The ticket has another merge request now.' : M.words.overtaken(asked, page, page.targetBranch);
      if (why) untracked(() => batch(() => { sheet.asked.value = null; sheet.told.value = { tone: 'warn', text: why }; }));
    });

    const done = { merged: (page) => sheet.say('info', `Merged !${page.iid} into ${page.targetBranch}`), set: (page) => sheet.say('info', `!${page.iid} merges by itself when the pipeline passes`) };

    sheet.merge = async () => {
      const asked = sheet.asked.peek();
      const page = sheet.now();
      if (!asked || sheet.merging.peek() || sheet.unreached.peek()) return;
      batch(() => { sheet.merging.value = 'merging'; sheet.asked.value = null; sheet.told.value = null; });
      const { squash, message, remove } = sheet.options.peek();
      let found;
      try {
        found = await sheet.post('merge', { mr: asked.mr, sha: asked.sha, auto: asked.auto, squash, message, remove });
      } catch (error) {
        found = error.kind === 'offline' || error.kind === 'network' || error.kind === 'timeout' ? { outcome: 'checking' } : { outcome: 'failed', said: error.message };
      }
      if (['merged', 'moved', 'checking'].includes(found.outcome)) sheet.spent.value = { mr: asked.mr, sha: asked.sha };
      try {
        if (found.outcome === 'checking') await untilKnown(page, asked);
        else {
          heard(found, page);
          await sheet.after({ big: found.outcome === 'merged' });
        }
      } finally {
        sheet.merging.value = null;
      }
    };

    function heard({ outcome, said }, page) {
      if (outcome === 'merged') changed.value = {};
      if (outcome === 'forbidden') sheet.forbidden.value = page.iid;
      if (done[outcome]) done[outcome](page);
      else sheet.say('bad', outcome === 'refused' ? `GitLab didn’t merge it. ${said}` : said, `!${page.iid}`);
    }

    // Reads until GitLab says whether it merged; a few answers that it hasn't are an answer.
    async function untilKnown(page, asked) {
      batch(() => { sheet.merging.value = 'checking'; sheet.told.value = { tone: 'busy', text: NO_ANSWER }; });
      for (let open = 0; open < LOOKS;) {
        const now = await sheet.page.reload().then(() => (sheet.unreached.peek() ? null : sheet.now()), () => null);
        if (now && (now.state === 'merged' || now.iid !== page.iid || (asked.auto && now.autoMerge))) {
          heard({ outcome: now.autoMerge ? 'set' : 'merged' }, page);
          await sheet.after({ big: true });
          return;
        }
        if (now) open += 1;
        await new Promise((resolve) => { setTimeout(resolve, M.lookMs); });
      }
      sheet.spent.value = null;
      sheet.say('bad', `GitLab didn’t answer, and !${page.iid} isn’t merged.`, `!${page.iid}`);
    }

    sheet.cancelAuto = async () => {
      const { iid } = sheet.now();
      await sheet.post('cancel', {});
      sheet.say('info', `!${iid} won’t merge by itself`);
      await sheet.after();
    };
    sheet.ready = async () => {
      const { iid } = sheet.now();
      await sheet.post('ready', {});
      sheet.say('info', `!${iid} is ready`);
      await sheet.after();
    };
  });
  M.lookMs = 3000;
})();
