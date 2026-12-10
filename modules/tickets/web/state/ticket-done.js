// The end of a merged ticket, added to each sheet (ticket-text.js): handOver() moves its card to testing, close() closes it on GitLab, with
// Undo. Both save what isn't on GitLab yet first. Each says how it went with the ticket's number: you may be on another one by then.

(() => {
  const T = WB.tickets;
  if (!T.newPage) return;
  const quietly = (promise, what) => promise.catch((error) => WB.quiet(error, what));

  T.finishing = (sheet) => {
    const { key, ids } = sheet;
    const name = `#${ids.iid}`;
    const fail = (words) => WB.toast(WB.esc(words), 'error');
    const readAgain = () => Promise.all([quietly(WB.reloadTickets(), 'asking for your tickets again'),
      ...[sheet.page, sheet.activity].map((resource) => quietly(resource.reload(), 'reading the ticket again'))]);

    async function finish(write, done, { undo, then } = {}) {
      let saved = false;
      try {
        saved = await sheet.saveFirst();
        await write();
      } catch (error) {
        fail(`${name}${saved ? ': the text is saved, but' : ':'} ${error.message}`);
        await readAgain();
        return;
      }
      WB.toast(WB.esc(saved ? `Saved, and ${name} ${done}` : `${name} ${done}`), 'info', undo ? { undo } : {});
      await readAgain();
      then?.();
    }

    sheet.handOver = () => finish(async () => {
      const [answer] = await T.hand([key]);
      if (!answer.moved) throw new Error(answer.why);
    }, 'handed to testing');

    sheet.close = () => {
      const column = T.mineRow(key)?.column;
      const reopen = () => T.reopen({ ...ids, column }).then(readAgain, (error) => fail(`${name}: ${error.message}`));
      return finish(() => WB.api('/api/tickets/close', ids), 'closed', { undo: reopen, then: () => T.noteClosed(key) });
    };
  };
})();
