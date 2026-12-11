// A pipeline's stages as GitLab draws them, on the ticket's Pipelines screen: a column per stage, a card per job. A card opens the
// job's log (one that hasn't run has none, and says so); its button retries a failed job, cancels a running one or runs a manual one.
// Those are public: purple, still for a moment after the job changes, and a job that deploys asks first (rule 4).
//   <WB.pipelines.ticket.Graph detail project off />   off: why nothing may be changed now (GitLab can't be reached)

(() => {
  const { html } = WB.ui;
  const P = WB.pipelines;
  const G = WB.pipelineGraph;
  const { status, isRunning, duration, StatusIcon, Glyph, Ticking } = G;
  const NO_LOG = ['created', 'manual', 'skipped', 'scheduled'];

  function sub(job, before) {
    const took = duration(job.duration);
    if (job.status === 'failed') return `${job.allowFailure ? 'allowed to fail' : 'failed'}${took ? ` · ${took}` : ''}`;
    if (job.status === 'running') return html`running · <${Ticking} draw=${() => duration(G.since(job.startedAt))} />`;
    if (['pending', 'waiting_for_resource', 'preparing'].includes(job.status)) return 'waiting for a runner';
    if (job.status === 'created') return before ? `waits for ${before.name}` : 'waits';
    if (job.status === 'success') return took || 'passed';
    return status(job.status).label.toLowerCase();
  }

  const actionOf = (job) => {
    if (job.bridge) return null;
    if (job.status === 'manual') return 'play';
    if (job.status === 'running') return 'cancel';
    if (job.status === 'failed' && !job.allowFailure) return 'retry';
    return null;
  };

  function JobAct({ job, project, off }) {
    const action = actionOf(job);
    const settled = P.ticket.useSettled(`${job.id} ${job.status}`);
    if (!action) return null;
    const label = { play: `Run ${job.name}…`, retry: `Retry ${job.name}`, cancel: `Cancel ${job.name}` }[action];
    const press = settled((event) => {
      event.stopPropagation();
      const from = event.currentTarget;
      if (action === 'play') return P.ticket.askPlay({ project, job, from });
      if (job.deploys) return P.ticket.askDeploy({ project, job, action, from });
      return WB.act(from, () => P.ticket.act({ project, kind: 'job', id: job.id, action }));
    });
    return html`<button type="button" class=${`ci-job-act ci-always cig-act cig-${action}`} title=${off || label} aria-label=${label} disabled=${Boolean(off)}
      onClick=${press}><${Glyph} name=${{ play: 'play', retry: 'retry', cancel: 'x' }[action]} /></button>`;
  }

  function Job({ job, before, project, off }) {
    const soft = job.status === 'failed' && job.allowFailure;
    const { kind } = status(job.status, soft);
    const open = (event) => {
      if (event.target.closest('.cig-act')) return;
      if (NO_LOG.includes(job.status) || job.bridge) {
        WB.toast(`${WB.esc(job.name)} hasn't run, so it has no log`);
        return;
      }
      P.ticket.openLog({ project, job });
    };
    const keys = (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
        event.preventDefault();
        open(event);
      }
    };
    return html`<div class=${`ci-job cig-job ci-s-${kind}`} role="button" tabindex="0" data-ci-job=${job.id} aria-label=${`${job.name}: ${status(job.status, soft).label}`}
        onClick=${open} onKeyDown=${keys}>
      <${StatusIcon} value=${job.status} size="lg" soft=${soft} /><div class="ci-job-text"><span class="ci-job-name">${job.name}</span>
      <span class="ci-job-sub">${sub(job, before)}</span></div><${JobAct} job=${job} project=${project} off=${off} /></div>`;
  }

  function Stage({ stage, before, project, off }) {
    const { kind } = status(stage.status);
    return html`<div class="ci-stage"><div class=${`ci-stage-head cig-head ci-s-${kind}`}><${StatusIcon} value=${stage.status} size="sm" />${stage.name}</div>
      <div class="ci-jobs">${stage.jobs.map((job) => html`<${Job} key=${job.id} job=${job} before=${before} project=${project} off=${off} />`)}</div></div>`;
  }

  function Graph({ detail, project, off }) {
    if (!detail.stages.length) return html`<p class="ci-calm">${detail.pipeline.yamlErrors ? `The CI config has an error, so no job ran: ${detail.pipeline.yamlErrors}` : 'This pipeline has no jobs.'}</p>`;
    return html`<section class="ci-graph-card cig-card"><div class="ci-graph">${detail.stages.map((stage, index) =>
      html`<${Stage} key=${stage.name} stage=${stage} before=${detail.stages[index - 1]} project=${project} off=${off} />`)}</div></section>`;
  }

  Object.assign(P.ticket, { Graph, actionOf });
})();
