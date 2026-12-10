// What the module's pages hear from GitLab, as WB.resource pieces (docs/state.md): each kept on the page so going back
// to something draws it at once (then asks again if it may have changed), each asked once at a time, each kept fresh
// while something shows it (faster while a pipeline runs) and never given up after a failed ask.
// WB.pipelines: projects(), list(project, who), one(project, id), branch(project, ref, mr), job(project, id),
// failed(), watched(), checkedAt (a signal: key → when GitLab last answered it), soon(project, id) (a pipeline the
// pointer rests on is asked for before it's clicked), useProject(storageKey, projects, fallback) → [project, choose].
// WB.pipelineStore (peek, put, load, detail, peekDetail, putDetail, soon) stays for older callers, over the same pieces.

(() => {
  const { signal } = WB.ui;
  const HOVER_MS = 150;
  const LIST_EVERY_MS = { running: 8000, calm: 60000 };
  const DETAIL_EVERY_MS = 5000;
  const BRANCH_EVERY_MS = { running: 5000, calm: 60000 };
  const JOB_EVERY_MS = 3000;
  const BADGE_EVERY_MS = 5 * 60 * 1000;
  const WATCH_EVERY_MS = { watching: 15000, idle: 60000 };
  const running = (value) => WB.pipelineGraph.isRunning(value);
  const query = (fields) => Object.entries(fields).filter(([, value]) => value != null && value !== '')
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&');

  // When each piece last heard from GitLab, changed or not: the toolbar's "checked … ago".
  const checkedAt = signal({});
  const asking = (key, url) => (abort) => WB.api(url, undefined, { signal: abort }).then((data) => {
    checkedAt.value = { ...checkedAt.value, [key]: Date.now() };
    return data;
  });

  function piece(key, url, options = {}) {
    return WB.resource(`pipelines ${key}`, { load: asking(`pipelines ${key}`, url), ...options });
  }

  const projects = () => piece('projects', '/api/pipelines/projects', { fresh: 60000 });

  const list = (project, who) => piece(`list ${project} ${who}`, `/api/pipelines?${query({ project, who })}`, {
    every: (data) => (data && (data.pipelines.some((p) => running(p.status)) || data.health?.runs.some((r) => running(r.status)))
      ? LIST_EVERY_MS.running : LIST_EVERY_MS.calm),
  });

  const one = (project, id) => piece(`one ${project} ${id}`, `/api/pipelines/one?${query({ project, id })}`, {
    every: (data) => (data && running(data.pipeline.status) ? DETAIL_EVERY_MS : 0),
  });

  const branch = (project, ref, mr) => piece(`branch ${project} ${ref} ${mr || ''}`, `/api/pipelines/branch?${query({ project, ref, mr })}`, {
    every: (data) => (data?.shown && running(data.shown.pipeline.status) ? BRANCH_EVERY_MS.running : BRANCH_EVERY_MS.calm),
  });

  const job = (project, id) => piece(`job ${project} ${id}`, `/api/pipelines/job?${query({ project, id })}`, {
    every: (data) => (data && ['created', 'pending', 'preparing', 'waiting_for_resource', 'running', 'scheduled', 'canceling']
      .includes(data.job.status) ? JOB_EVERY_MS : 0),
  });

  const failed = () => piece('failed', '/api/pipelines/failed', { every: BADGE_EVERY_MS });

  // Each answer's newly ended pipelines are handed to `ended` as they come, so none is missed when two answers look
  // alike; the piece keeps only what's being watched.
  let ended = () => undefined;
  const watched = () => WB.resource('pipelines watched', {
    load: (abort) => WB.api('/api/pipelines/watched', undefined, { signal: abort }).then((answer) => {
      if (answer.finished.length) ended(answer.finished);
      return { watching: answer.watching };
    }),
    every: (data) => (data?.watching.length ? WATCH_EVERY_MS.watching : WATCH_EVERY_MS.idle),
  });

  let hover = null;
  function soon(project, id) {
    clearTimeout(hover);
    if (!project || !id) return;
    const wanted = one(project, id);
    if (wanted.get().status !== 'idle') return;
    hover = setTimeout(() => wanted.load().catch((error) => WB.quiet(error, 'asking for a pipeline ahead')), HOVER_MS);
  }

  // A project picked in a toolbar, remembered under storageKey: the saved one, else `fallback`, else the first.
  const chosen = {};
  function useProject(storageKey, choices, fallback) {
    chosen[storageKey] = chosen[storageKey] || signal(localStorage.getItem(storageKey));
    const picked = chosen[storageKey];
    const project = [picked.value, fallback, choices?.[0]].find((p) => p && choices?.includes(p)) || null;
    const choose = (value) => {
      picked.value = value;
      localStorage.setItem(storageKey, value);
    };
    return [project, choose];
  }

  WB.pipelines = { projects, list, one, branch, job, failed, watched, checkedAt, soon, useProject, onEnded: (fn) => { ended = fn; } };

  // The older names: keys as before ('one <project> <id>', 'list …', 'packages <project>').
  const byKey = (key) => {
    const found = key.match(/^one (\S+) (\d+)$/);
    return found ? one(found[1], Number(found[2])) : WB.resource(`pipelines ${key}`, {});
  };
  WB.pipelineStore = {
    peek: (key) => byKey(key).get().data ?? null,
    put: (key, value) => {
      byKey(key).set(value);
      return value;
    },
    load: (key, url) => WB.resource(`pipelines ${key}`, { url }).load(),
    detail: (project, id) => one(project, id).load(),
    peekDetail: (project, id) => one(project, id).get().data ?? null,
    putDetail: (project, id, value) => one(project, id).set(value),
    soon,
  };
})();
