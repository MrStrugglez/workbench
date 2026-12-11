// The questions before anything others see on GitLab starts (specs/pipelines.md, rule 4): running a pipeline, running a manual job,
// and retrying or cancelling a job that deploys. They open on the first variable, or on Cancel when the job deploys; GitLab's own
// words for a refusal show in the dialog and the variables stay. Nothing is sent before the answer, and a second press sends nothing.
//   WB.pipelines.ticket.askRun({ project, ref, started }), askPlay({ project, job, from }), askDeploy({ project, job, action, from })

(() => {
  const P = WB.pipelines;
  const esc = WB.esc;
  const { mountVariables, readVariables } = WB.pipelineRun;
  const NOT_ALLOWED = /403|forbidden|not allowed|insufficient/i;
  const ALREADY = /already|cannot be (played|retried|canceled)|not playable|unplayable|not retryable|unretryable/i;

  // A refusal in words the user can act on, for what was asked (run, play, retry or cancel).
  const VERBS = { run: 'run', play: 'run', retry: 'retry', cancel: 'cancel' };
  const ENDED = { run: "It's already running.", play: "It's already running.", retry: "It can't be retried now: it may have started again already.",
                  cancel: "It can't be cancelled now: it has already ended." };
  function refusal(error, job, action = 'run') {
    const what = job ? job.name : 'this pipeline';
    if (NOT_ALLOWED.test(error.message)) return new Error(`You can't ${VERBS[action] || 'run'} ${what}. Ask a maintainer.`);
    if (ALREADY.test(error.message)) {
      P.ticket.changed();
      return new Error(ENDED[action] || ENDED.run);
    }
    return error;
  }

  const where = (job) => `the ${job.status === 'manual' ? 'manual ' : ''}job <b>${esc(job.name)}</b>${job.stage ? ` (stage ${esc(job.stage)})` : ''}`;
  const deploysTo = (job) => (job.environment ? ` It deploys to ${esc(job.environment)}.` : job.deploysUnknown ? " GitLab couldn't say whether it deploys." : '');

  function askRun({ project, ref, started }) {
    const handle = WB.dialog({
      title: 'Run a pipeline',
      body: `<p>On this branch, as it is on GitLab: <code class="cia-ref">${esc(ref)}</code></p><div data-ci-vars></div>`,
      actions: [{ label: 'Run pipeline', busyLabel: 'Starting…', public: true, run: async ({ element }) => {
        try {
          const pipeline = await P.ticket.run(project, ref, readVariables(element));
          WB.toast(`Started pipeline #${pipeline.id}. You'll hear when it ends.`);
          started?.(pipeline);
        } catch (error) {
          throw refusal(error);
        }
      } }],
    });
    mountVariables(handle, 'Variables, if it needs any');
    requestAnimationFrame(() => handle.element.querySelector('[name="key"]')?.focus());
    return handle;
  }

  function askPlay({ project, job, from }) {
    const handle = WB.dialog({
      title: `Run ${job.name}?`,
      body: `<p>Runs ${where(job)}.${deploysTo(job)}</p><div data-ci-vars></div>`,
      actions: [{ label: 'Run job', busyLabel: 'Starting…', public: true, run: async ({ element }) => {
        try {
          await P.ticket.act({ project, kind: 'job', id: job.id, action: 'play', variables: readVariables(element) });
          WB.toast(`Started ${esc(job.name)}`);
        } catch (error) {
          throw refusal(error, job, 'play');
        }
      } }],
    });
    mountVariables(handle, 'Variables, if it needs any');
    handle.buttons[0].focus();
    if (from) handle.onClose(() => { if (from.isConnected) from.focus({ preventScroll: true }); });
    return handle;
  }

  const WORDS = { retry: ['Retry', 'Retrying', 'Runs it again'], cancel: ['Cancel', 'Cancelled', 'Stops it'] };
  const WHOLE = { retry: ['Retry failed jobs?', 'Retry failed', 'Runs the failed jobs again'], cancel: ['Cancel the pipeline?', 'Cancel pipeline', 'Stops the whole pipeline'] };

  // A job that deploys, or (with `pipeline`) the pipeline's retry or cancel, which takes such a job along.
  function askDeploy({ project, job, action, from, pipeline }) {
    const [verb, done, what] = WORDS[action];
    const [title, label, whole] = pipeline ? WHOLE[action] : [`${verb} ${job.name}?`, `${verb} ${job.name}`, what];
    const among = pipeline ? `, among them ${where(job)}` : `: ${where(job)}`;
    const handle = WB.dialog({
      title,
      body: `<p>${whole}${among}.${deploysTo(job)} Others on GitLab see it.</p>`,
      closeLabel: 'Keep it',
      actions: [{ label, busyLabel: `${done}…`, public: true, run: async () => {
        try {
          await P.ticket.act(pipeline ? { project, kind: 'pipeline', id: pipeline.id, action } : { project, kind: 'job', id: job.id, action });
          WB.toast(done);
        } catch (error) {
          throw refusal(error, pipeline ? null : job, action);
        }
      } }],
    });
    handle.buttons[0].focus();
    if (from) handle.onClose(() => { if (from.isConnected) from.focus({ preventScroll: true }); });
    return handle;
  }

  Object.assign(P.ticket, { askRun, askPlay, askDeploy, refusal });
})();
