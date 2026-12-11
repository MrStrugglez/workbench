// Tasks' data and presses on the new ticket page (docs/ticket-revamp/specs/tasks.md). On WB.tickets.tasksApp:
//   screen(ticket)          resource: where tasks run, the file, the rows of tasks, the tasks as they can be changed
//   runs(ticket)            resource { runs, recent }: the ticket's runs, newest first; every 1.5 s while one is live, else 5 s
//   output(ticket, run, step, state)  resource { text, gone }: a step's output, every 1.5 s while that step runs
//   again(ticket, run)      resource { from, why }: whether a failed run can start again from its step
//   run(ticket, label, { yes, again, from }) → { run } or { asks }; stop(run), hand(run), open(ticket, more)
//   unfolded(project)       signal: "25 more" unfolded, remembered per project
// Every press answers once the server has; the resources are asked again at once, so the page never guesses.

(() => {
  const { signal, effect } = WB.ui;
  const T = WB.tickets;
  const S = (T.tasksApp = {});
  const LIVE_MS = 1500;
  const QUIET_MS = 5000;
  const live = (run) => run?.state === 'running';
  S.live = live;

  const ids = (ticket) => `projectId=${ticket.projectId}&iid=${ticket.iid}`;
  S.screen = (ticket) => WB.resource(`tasks screen ${WB.ticketKey(ticket)}`, { url: `/api/tasks/screen?${ids(ticket)}`, every: () => 15000, fresh: 2000 });
  S.runs = (ticket) => WB.resource(`tasks runs ${WB.ticketKey(ticket)}`, {
    url: `/api/tasks/runs?${ids(ticket)}`, every: (data) => ((data?.runs || []).some(live) ? LIVE_MS : QUIET_MS), fresh: 1000 });

  const runOf = (ticket, id) => (S.runs(ticket).state.peek().data?.runs || []).find((run) => run.id === id);
  // Keyed by the step's state too, so the whole output is read once more when the step ends.
  S.output = (ticket, runId, step, state) => WB.resource(`tasks output ${runId} ${step} ${state}`, {
    url: `/api/tasks/output?run=${encodeURIComponent(runId)}&step=${step}`,
    every: () => (runOf(ticket, runId)?.steps?.[step]?.state === 'run' ? LIVE_MS : 60000), fresh: 1000 });
  S.again = (ticket, run) => WB.resource(`tasks again ${run.id} ${run.state}`, { url: `/api/tasks/again?${ids(ticket)}&run=${encodeURIComponent(run.id)}`, fresh: 5000 });

  function again(ticket) {
    S.runs(ticket).reload().catch((error) => WB.quiet(error, 'the task runs'));
    S.screen(ticket).reload().catch((error) => WB.quiet(error, 'the tasks'));
  }
  S.reload = again;

  S.run = async (ticket, label, more = {}) => {
    try {
      return await WB.api('/api/tasks/run', { projectId: ticket.projectId, iid: ticket.iid, label, yes: more.yes || [], again: more.again, from: more.from });
    } finally {
      again(ticket);
    }
  };

  S.stop = async (ticket, run) => {
    try {
      return (await WB.api('/api/tasks/stop', { run: run.id })).run;
    } finally {
      again(ticket);
    }
  };

  // 💪: to the ticket's chat, which then shows.
  S.hand = async (ticket, run) => {
    const answer = await WB.api('/api/tasks/hand', { run: run.id, chatId: WB.activeChatId?.() });
    WB.sidePanel.close();
    WB.openChat({ key: answer.key, chatId: answer.chatId });
    again(ticket);
    return answer;
  };

  S.open = (ticket, more = {}) => WB.api('/api/tasks/open', { projectId: ticket.projectId, iid: ticket.iid, ...more });

  const unfolded = new Map();
  S.unfolded = (project) => {
    if (unfolded.has(project)) return unfolded.get(project);
    const store = `workbench.tickets-tasks.more.${project}`;
    const value = signal(localStorage.getItem(store) === '1');
    effect(() => localStorage.setItem(store, value.value ? '1' : '0'));
    unfolded.set(project, value);
    return value;
  };
})();
