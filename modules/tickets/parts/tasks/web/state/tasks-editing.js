// Changing tasks on the new ticket page (docs/ticket-revamp/specs/tasks.md, "Changing a task", rules 14 to 22). On WB.tickets.tasksEdit:
//   page(ticket)            signal: 'list' | 'change' | 'edit' | 'save', kept per ticket; go(ticket, page, id?) moves (and remembers the way back)
//   editing(ticket)         signal: the id of the task being changed
//   draft(ticket)           signal: your changes, kept per ticket on this Mac with the file's fingerprint (survive a reload)
//   look(ticket, draft, editing)   resource: the server's view of the draft (tasks, who runs each, what can be added, words, the diff)
//   save(ticket) → the server's answer; discard(ticket) with Undo
// The page never writes JSON: the server reads the draft and writes the file.

(() => {
  const T = WB.tickets;
  const E = (T.tasksEdit = {});
  const D = WB.tasksDraft;
  const UNDO_MS = 7000;

  E.page = (ticket) => T.kept(WB.ticketKey(ticket), 'tasks page', 'list');
  E.editing = (ticket) => T.kept(WB.ticketKey(ticket), 'tasks editing', null);
  E.draft = (ticket) => T.keptWords(WB.ticketKey(ticket), 'tasks draft', null);
  E.chosen = (ticket) => T.kept(WB.ticketKey(ticket), 'tasks card', 0);

  E.go = (ticket, page, id) => {
    if (page === 'new' || page === 'copy') return;
    if (id !== undefined) E.editing(ticket).value = id;
    if (page === 'edit' && id !== undefined) E.chosen(ticket).value = 0;
    E.page(ticket).value = page;
    if (T.frame.panel.peek()?.id !== 'tasks') T.frame.open('tasks');
  };

  // One page back: the edit screen to the choice, the save screen to the edit screen, the choice to the list.
  E.back = (ticket) => {
    const page = E.page(ticket);
    const to = { save: 'edit', edit: 'change', change: 'list' }[page.peek()];
    if (!to) return false;
    page.value = to === 'edit' && !E.editing(ticket).peek() ? 'change' : to;
    return true;
  };

  const hash = (text) => {
    let n = 0;
    for (let i = 0; i < text.length; i += 1) n = (Math.imul(31, n) + text.charCodeAt(i)) | 0;
    return (n >>> 0).toString(36);
  };
  E.look = (ticket, draft, editing) => {
    const body = { projectId: ticket.projectId, iid: ticket.iid, draft: draft || D.empty(null), editing: editing || '' };
    return WB.resource(`tasks look ${WB.ticketKey(ticket)} ${hash(JSON.stringify(body))}`, { load: (signal) => WB.api('/api/tasks/preview', body, { signal }), fresh: 3000 });
  };

  E.change = (ticket, fn) => {
    const draft = E.draft(ticket);
    draft.value = fn(draft.peek());
  };

  // Saved: back to the list, with "Saved". Changed meanwhile: the draft takes the new fingerprint, and the save screen shows again.
  E.save = async (ticket) => {
    const draft = E.draft(ticket);
    const sent = draft.peek();
    const answer = await WB.api('/api/tasks/save', { projectId: ticket.projectId, iid: ticket.iid, draft: sent });
    if (answer.saved) {
      if (draft.peek() === sent) draft.value = null;
      E.page(ticket).value = 'list';
      WB.toast('Saved tasks.json');
      T.tasksApp.reload(ticket);
    } else if (answer.meanwhile && !answer.conflicts.length && draft.peek() === sent) {
      draft.value = { ...sent, fingerprint: answer.fingerprint };
    }
    return answer;
  };

  E.discard = (ticket) => {
    const draft = E.draft(ticket);
    const kept = draft.peek();
    draft.value = null;
    E.page(ticket).value = 'list';
    // Undo brings them back only over nothing: changes begun since are never replaced.
    const undo = () => {
      if (draft.peek()) WB.toast("You've begun new changes since, so the discarded ones stay discarded.", 'info');
      else draft.value = kept;
    };
    WB.toast('Your changes to tasks.json were discarded.', 'info', { undo, ms: UNDO_MS });
  };
})();
