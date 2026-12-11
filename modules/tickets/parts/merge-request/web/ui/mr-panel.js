// The merge request's tab and screen on the new ticket page: GitLab's overview of it, or the form that makes one.

(() => {
  const { html, useEffect, useResource, useState, Ago, Chips, Loaded } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;

  // Can merge: someone is asked and nothing blocks it, by the same count as everywhere.
  function factOf(page) {
    const { count } = page.box;
    if (page.state === 'merged') return { fact: 'Merged' };
    if (!page.reviews.length) return { fact: page.draft ? 'Draft' : 'No reviewer' };
    return count === 0 && page.commits && page.box.merge?.now ? { fact: 'Can merge', tone: 'ok' } : { fact: 'Open' };
  }

  function useTab({ ticket, ws }) {
    const mr = ws?.mr || ws?.merged;
    const sheet = M.sheet(ticket);
    const state = useResource(mr ? sheet.page : null);
    useEffect(() => { if (mr) M.quietly(sheet.page.load(), 'reading the merge request'); }, [mr?.iid, ws?.merged?.iid]);
    if (!ws) return { label: 'Merge request' };
    if (!mr) return ws.localBranch || ws.remoteBranch ? { label: 'Merge request', fact: 'None yet', detail: `into ${ws.target}` } : { hidden: true };
    const label = `!${mr.iid}`;
    const into = `into ${mr.targetBranch}`;
    const page = state?.data?.kind === 'mr' && state.data.iid === mr.iid ? state.data : null;
    if (!page) return { label, fact: ws.merged ? 'Merged' : mr.draft ? 'Draft' : 'Open', detail: into };
    const { approvals } = page;
    const detail = page.state === 'opened' && approvals?.required > 1 ? html`<${Chips} label="Approvals" items=${M.words.approvals(page)} /> ${Math.min(approvals.given, approvals.required)} of ${approvals.required}` : into;
    return { label, ...factOf(page), detail, at: state.stale ? state.at : null };
  }

  function Overview({ sheet, page, ticket, ws }) {
    const [shown, setShown] = useState([]);
    const show = (id) => setShown((before) => (before.includes(id) ? before : [...before, id]));
    const answer = (id) => {
      show(id);
      requestAnimationFrame(() => {
        const thread = document.querySelector(`.mq [data-talk="${CSS.escape(id)}"]`);
        thread?.scrollIntoView({ block: 'center' });
        thread?.querySelector('textarea')?.focus({ preventScroll: true });
      });
    };
    return html`<${M.Title} page=${page} /><div class="mq-columns"><div class="mq-main">
        <${M.Description} sheet=${sheet} page=${page} /><${M.Box} sheet=${sheet} page=${page} ticket=${ticket} ws=${ws} answer=${answer} /><${M.Talk} sheet=${sheet} page=${page} shown=${shown} show=${show} /></div>
      <${M.Side} sheet=${sheet} page=${page} /></div>`;
  }

  function Screen({ ticket, ws, close }) {
    const sheet = M.sheet(ticket);
    const state = useResource(sheet.page);
    useEffect(() => {
      sheet.watch(true);
      M.quietly(sheet.page.load(), 'reading the merge request');
      return () => {
        sheet.leave();
        sheet.watch(false);
      };
    }, [sheet]);
    const draw = (page) => {
      if (page.kind === 'mr') return html`<${Overview} key=${`${page.key} ${page.iid}`} sheet=${sheet} page=${page} ticket=${ticket} ws=${ws} />`;
      return page.kind === 'none' ? html`<${M.New} key=${page.key} sheet=${sheet} page=${page} />` : html`<${M.NoBranch} ticket=${ticket} page=${page} close=${close} />`;
    };
    return html`<div class="mq">${sheet.unreached.value ? html`<div class="mq-old" role="status"><span>${state.error?.message || 'GitLab can’t be reached.'} This is how it was <${Ago} at=${state.at} />.</span>
        <button type="button" class="button" onClick=${() => M.quietly(sheet.page.reload({ show: true }), 'reading the merge request')}>Try again</button></div>` : null}
      <div class=${sheet.unreached.value ? 'mq-last' : ''}>${state.data ? draw(state.data) : html`<${Loaded} resource=${sheet.page} skeleton="text" failed="Couldn’t read the merge request">${draw}<//>`}</div></div>`;
  }

  WB.fill('ticket.panels', { id: 'merge-request', order: 20, label: 'Merge request', press: 'm', was: ['mr'], screen: Screen, useTab });
})();
