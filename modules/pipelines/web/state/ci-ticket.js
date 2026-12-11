// What a ticket's Pipelines screen asks GitLab and does there (specs/pipelines.md). The branch's pipelines are one resource,
// WB.pipelines.branch(project, ref, mr), shared with the tab and the merge request's box, so they can't differ.
//   WB.pipelines.ticket: branchOf(ticket, ws) (null before the branch is on GitLab), why(project, id) (why an earlier one failed, kept),
//   act(body) (retry, cancel, play: one write at a time per project, then the branch is asked again), run(project, ref, variables),
//   watch(pipeline, on), ask(project, job, what, { line, test }) (tells the ticket's chat), useSettled(print) (a press within 0.65 s of `print` changing does nothing)

(() => {
  const { useRef, useEffect } = WB.ui;
  const SETTLE_MS = 650;
  const P = WB.pipelines;

  // A merged ticket shows its last pipelines too (rule 11).
  function branchOf(ticket, ws) {
    const mr = ws?.mr || ws?.merged;
    return ws?.branch && (ws.remoteBranch || mr) ? P.branch(ticket.project, ws.branch, mr?.iid) : null;
  }

  // An earlier pipeline in full, read the way the newest is (which jobs deploy, how far, why it failed); asked again while it runs,
  // and once a minute after it ended (rule 5).
  const pickedOf = (ticket, ws, id) => {
    const mr = ws?.mr || ws?.merged;
    const query = new URLSearchParams({ project: ticket.project, ref: ws.branch, id, ...(mr ? { mr: mr.iid } : {}) });
    return WB.resource(`pipelines picked ${ticket.project} ${ws.branch} ${id}`, {
      url: `/api/pipelines/branch?${query}`,
      every: (data) => (data?.shown && WB.pipelineGraph.isRunning(data.shown.pipeline.status) ? 5000 : 60000),
    });
  };

  const why = (project, id) => WB.resource(`pipelines why ${project} ${id}`, {
    url: `/api/pipelines/why?project=${encodeURIComponent(project)}&id=${id}`, fresh: Infinity,
  });

  // Writes to GitLab go one after another, so an older answer can't come after a newer one.
  const turns = new Map();
  function inTurn(project, task) {
    const done = (turns.get(project) || Promise.resolve()).then(task);
    turns.set(project, done.catch(() => undefined));
    return done;
  }
  // What's on screen is asked again after a write, and the write isn't done until it's in: until then its button stays
  // busy, so a second press can't land on the state from before.
  const reloaders = new Set();
  function useReload(reload) {
    const latest = useRef(reload);
    latest.current = reload;
    useEffect(() => {
      const each = () => latest.current?.();
      reloaders.add(each);
      return () => reloaders.delete(each);
    }, []);
  }
  const changed = () => {
    WB.emit('pipeline-changed', { reloaded: true });
    return Promise.all([...reloaders].map((reload) => Promise.resolve(reload()).catch((error) => WB.quiet(error, 'asking for the pipelines again'))));
  };

  const act = (body) => inTurn(body.project, async () => {
    await WB.api('/api/pipelines/act', body);
    await changed();
  });

  const run = (project, ref, variables) => inTurn(project, async () => {
    const started = await WB.api('/api/pipelines/run', { project, ref, variables });
    await changed();
    WB.emit('pipelines-watching');
    return started;
  });

  const watch = (pipeline, on) => inTurn(pipeline.project, async () => {
    await WB.api('/api/pipelines/watch', { project: pipeline.project, id: pipeline.id, ref: pipeline.ref, title: pipeline.title, on });
    WB.emit('pipelines-watching');
    await changed();
  });

  // The chat the message was meant for is the one open now; the server tells it, or answers why it can't.
  // what: 'error' (with its line), 'test' (with the failing test), else the job.
  const ask = (project, job, what = 'job', extra = {}) => WB.pipelineGraph.askClaude({
    project, id: job.id, what: ['error', 'test'].includes(what) ? what : 'job', line: extra.line || '', ...(what === 'test' ? { test: extra.test } : {}), handsOff: true,
  });

  function useSettled(print) {
    const since = useRef(null);
    if (!since.current || since.current.print !== print) since.current = { print, at: Date.now() };
    return (press) => (...args) => (Date.now() - since.current.at > SETTLE_MS ? press(...args) : undefined);
  }

  P.ticket = { branchOf, pickedOf, why, act, run, watch, ask, useSettled, useReload, changed };
})();
