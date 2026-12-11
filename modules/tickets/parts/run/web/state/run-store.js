// Run's data and presses on the new ticket page (docs/ticket-revamp/specs/run.md). On WB.tickets.runApp:
//   runs                    resource { runs }: every run kept, newest first; every 1.5 s while one is live, else 5 s
//   screen(ticket, config)  resource: the configurations, the one chosen, the device chosen, the Run button per device, this ticket's run, its screenshots
//   log(runId)              resource { text, clearedAt }: the last 200 KB, every 1.5 s while the run is live
//   mineOf(runs, ticket)    this ticket's newest app run
//   config(ticket), device(ticket)   signals: what you chose here, kept per ticket (null: the server's choice)
//   start(ticket, { config, device, replaces }), send(run, 'reload' | 'restart'), stop(run), clear(run, undo), whole(run),
//   hand(run, job, text), shots: copy / save / remove(ticket, names)
// Every press answers once the server has; the resources are asked again at once, so the page never guesses.

(() => {
  const T = WB.tickets;
  const W = WB.runWords;
  const R = (T.runApp = {});
  const LIVE_MS = 1500;
  const QUIET_MS = 5000;

  const anyLive = (data) => (data?.runs || []).some(W.live);
  R.runs = WB.resource('run runs', { url: '/api/run/runs', every: (data) => (anyLive(data) ? LIVE_MS : QUIET_MS), fresh: 1000 });

  const ids = (ticket) => `projectId=${ticket.projectId}&iid=${ticket.iid}`;
  R.screen = (ticket, config) => WB.resource(`run screen ${WB.ticketKey(ticket)} ${config || ''}`, {
    url: `/api/run/screen?${ids(ticket)}${config ? `&config=${encodeURIComponent(config)}` : ''}`,
    every: (data) => (W.live(data?.run) ? LIVE_MS : 2500), fresh: 1000 });

  const runOf = (runId) => (R.runs.state.peek().data?.runs || []).find((run) => run.id === runId);
  R.log = (runId) => WB.resource(`run log ${runId}`, { url: `/api/run/log?run=${encodeURIComponent(runId)}`,
    every: () => (W.live(runOf(runId)) ? LIVE_MS : 60000), fresh: 1000 });

  R.mineOf = (data, ticket) => (data?.runs || []).find((run) => run.kind === 'app' && run.ticket === WB.ticketKey(ticket)) || null;
  R.config = (ticket) => T.kept(WB.ticketKey(ticket), 'run config', null);
  R.device = (ticket) => T.kept(WB.ticketKey(ticket), 'run device', null);

  // After a press: the runs, every open screen and the devices, at once.
  function again() {
    R.runs.reload().catch((error) => WB.quiet(error, 'the runs'));
    WB.emit('run-changed');
    WB.devices?.again();
  }

  R.start = async (ticket, { config, device, replaces }) => {
    try {
      return (await WB.api('/api/run/start', { projectId: ticket.projectId, iid: ticket.iid, config, device, replaces: replaces || [] })).run;
    } finally {
      again();
    }
  };

  R.send = async (run, what) => {
    try {
      return (await WB.api('/api/run/send', { run: run.id, what })).run;
    } finally {
      again();
    }
  };

  R.stop = async (run) => {
    try {
      return (await WB.api('/api/run/stop', { run: run.id })).run;
    } finally {
      again();
    }
  };

  R.clear = async (run, undo = false) => R.log(run.id).set(await WB.api('/api/run/clear', { run: run.id, undo }));
  R.whole = async (run) => (await WB.api(`/api/run/log?all=1&run=${encodeURIComponent(run.id)}`)).text || '';

  // 💪 (fix) and 🔍 (look): to the ticket's chat, which then shows.
  R.hand = async (run, job, text) => {
    const answer = await WB.api('/api/run/hand', { run: run.id, job, text, chatId: WB.activeChatId?.() });
    WB.sidePanel.close();
    WB.openChat({ key: answer.key, chatId: answer.chatId });
    again();
    return answer;
  };

  const shots = (path) => (ticket, names) => WB.api(`/api/run/shots/${path}`, { projectId: ticket.projectId, iid: ticket.iid, names });
  R.copyShots = shots('copy');
  R.saveShots = shots('save');
  R.removeShots = shots('delete');
  R.undeleteShots = (ticket) => WB.api('/api/run/shots/undelete', { projectId: ticket.projectId, iid: ticket.iid });
  R.shotUrl = (ticket, name) => `/api/run/shot?${ids(ticket)}&name=${encodeURIComponent(name)}`;
  R.again = again;
})();
