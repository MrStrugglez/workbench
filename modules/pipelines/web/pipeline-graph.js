// One pipeline, drawn the same on a ticket's Pipeline tab and in the Pipelines view: a header (status, ref, ticket,
// title, who, how long; Retry failed / Cancel / Watch / GitLab), a callout naming the failed job and its failing tests
// (Show the error: its drawer, open at the failing line, where Ask Claude is), and its stages as connected columns of
// job cards; a job opens its drawer (job-drawer.js), a trigger job links to the pipeline it started.
// <WB.pipelineGraph.Pipeline detail resource edit showTicket />: `resource` is what an action asks again, `edit(fn)`
// changes the detail in it at once (for Watch) and answers how to undo that.

(() => {
  const { html, ActButton, Ago, Since, Icon } = WB.ui;
  const G = WB.pipelineGraph;
  const { status, isRunning, duration, StatusIcon, Glyph, Pill, Avatar, Refs, Sha, TicketLink, Ticking } = G;
  const DONE_WORDS = { retry: 'Retrying.', cancel: 'Cancelling.', play: 'Started the job.' };

  // GitLab takes a moment to show what it was told, so the button stays busy a little longer, then till it's asked again.
  async function act(body) {
    await WB.api('/api/pipelines/act', body);
    WB.toast(DONE_WORDS[body.action]);
    await G.later(800);
  }

  function Pipeline({ detail, resource, edit, showTicket = true }) {
    const p = detail.pipeline;
    const { kind } = status(p.status);
    const jobs = detail.stages.flatMap((s) => s.jobs);
    const running = isRunning(p.status);
    const hardFailed = jobs.filter((j) => j.status === 'failed' && !j.allowFailure && !j.bridge);
    return html`<section class=${`ci-dhead ci-s-${kind}`}>
        <div class="ci-dhead-main">
          <div class="ci-dhead-line"><${Pill} value=${p.status} /><span class="ci-num">#${p.id}</span><${Refs} p=${p} />${showTicket ? html`<${TicketLink} ticket=${detail.ticket} />` : null}</div>
          <h1>${p.title || `Pipeline ${p.id}`}</h1>
          <div class="ci-dhead-facts"><${Facts} p=${p} running=${running} /></div>
        </div>
        <div class="ci-actions"><${Actions} detail=${detail} resource=${resource} edit=${edit} running=${running} failed=${hardFailed.length} /></div>
      </section>
      ${p.yamlErrors ? html`<p class="ci-yaml">The CI config has an error, so no job ran: ${p.yamlErrors}</p>` : null}
      ${hardFailed.length ? html`<${Callout} failed=${hardFailed} tests=${detail.tests || {}} running=${running} project=${p.project} />` : null}
      ${detail.stages.length ? html`<${Graph} stages=${detail.stages} jobs=${jobs} project=${p.project} resource=${resource} />`
        : (p.yamlErrors ? null : html`<p class="ci-calm">This pipeline has no jobs.</p>`)}`;
  }

  function Facts({ p, running }) {
    return html`
      ${p.user ? html`<span class="ci-fact"><${Avatar} name=${p.user} username=${p.username} /><b>${G.who(p.user, p.username)}</b>${p.sha ? html` ran <${Sha} sha=${p.sha} />` : null}</span>` : null}
      ${p.at ? html`<span class="ci-fact">started <b><${Ago} at=${p.at} /></b></span>` : null}
      ${running ? html`<span class="ci-fact"><${Glyph} name="clock" /><b class="ci-num"><${Since} at=${p.startedAt || p.at} /></b> so far</span>`
        : p.duration ? html`<span class="ci-fact"><${Glyph} name="clock" />took <b class="ci-num">${duration(p.duration)}</b></span>` : null}
      ${p.queued > 30 ? html`<span class="ci-fact">queued ${duration(p.queued)}</span>` : null}`;
  }

  function Actions({ detail, resource, edit, running, failed }) {
    const p = detail.pipeline;
    const body = (action) => ({ project: p.project, kind: 'pipeline', id: p.id, action });
    const on = !detail.watched;
    const watch = async () => {
      await WB.api('/api/pipelines/watch', { project: p.project, id: p.id, ref: p.ref, title: p.title, on });
      WB.toast(on ? "Watching: you'll get a notification when it ends." : 'Stopped watching.');
      WB.emit('pipelines-watching');
    };
    return html`
      ${failed && !running ? html`<${ActButton} class="button primary" title="Run the failed jobs again" act=${`pipelines retry ${p.project} ${p.id}`}
        task=${() => act(body('retry'))} then=${[resource]}><${Glyph} name="retry" />Retry failed<//>` : null}
      ${running ? html`<${ActButton} class="button ci-danger" act=${`pipelines cancel ${p.project} ${p.id}`}
        task=${() => act(body('cancel'))} then=${[resource]}><${Glyph} name="x" />Cancel<//>` : null}
      ${running ? html`<${ActButton} class=${`button${detail.watched ? ' ci-on' : ''}`} icon="bell" act=${`pipelines watch ${p.project} ${p.id}`}
        title=${detail.watched ? 'Stop watching' : 'Get a Mac notification when it ends'} task=${watch} then=${[resource]}
        optimistic=${edit && (() => edit((d) => ({ ...d, watched: on })))}>${detail.watched ? 'Watching' : 'Watch'}<//>` : null}
      ${p.webUrl ? html`<a class="icon-button" href=${p.webUrl} target="_blank" rel="noopener" title="Open in GitLab"><${Icon} name="external" /></a>` : null}`;
  }

  function Callout({ failed, tests, running, project }) {
    const first = failed[0];
    const names = tests[first.name] || [];
    const more = failed.length > 1 ? ` and ${failed.length - 1} more job${failed.length > 2 ? 's' : ''}` : '';
    return html`<div class="ci-callout ci-s-failed"><${StatusIcon} value="failed" size="lg" />
      <div class="ci-callout-text"><b>${first.name} failed</b>${first.duration ? ` after ${duration(first.duration)}` : ''}${more}${running ? ', so this run will fail once the rest finish.' : '.'}
        ${names.length ? html` <span class="muted">${names.length} failing test${names.length === 1 ? '' : 's'}: ${names.slice(0, 3).map((n, index) => html`${index ? ', ' : ''}<code key=${n}>${n}</code>`)}${names.length > 3 ? ', …' : ''}</span>` : null}</div>
      <button class="button primary" data-ci-open-job=${first.id} title="Open the job at its failing line, with Ask Claude beside it"
        onClick=${() => WB.jobDrawer.open({ project, id: first.id })}>Show the error</button></div>`;
  }

  // The legend counts only what the cards don't already shout: the red box above names the failures.
  function Graph({ stages, jobs, project, resource }) {
    const count = (test) => jobs.filter(test).length;
    const legend = [
      [count((j) => isRunning(j.status) && j.status !== 'created'), 'running', 'running'],
      [count((j) => j.status === 'failed' && j.allowFailure), 'warning', 'allowed to fail'],
      [count((j) => j.status === 'manual'), 'manual', 'manual'],
    ].filter(([n]) => n);
    return html`<section class="ci-graph-card">
      ${legend.length ? html`<div class="ci-graph-head"><h2>Stages</h2><div class="spacer"></div><div class="ci-legend">${legend.map(([n, kind, words]) =>
        html`<span key=${kind}><${StatusIcon} value=${kind} size="sm" />${n} ${words}</span>`)}</div></div>` : null}
      <div class="ci-graph">${stages.map((stage, index) => html`<${Stage} key=${stage.name} stage=${stage} before=${stages[index - 1]} project=${project} resource=${resource} />`)}</div></section>`;
  }

  const MUTED = ['created', 'skipped', 'manual', 'canceled', 'pending'];

  function Stage({ stage, before, project, resource }) {
    const { kind } = status(stage.status);
    const time = (now) => {
      const times = stage.jobs.map((j) => (isRunning(j.status) ? G.since(j.startedAt, now) : j.duration)).filter((t) => t != null);
      return times.length && stage.jobs.length > 1 ? `${duration(Math.max(...times))}${isRunning(stage.status) ? '…' : ''}` : '';
    };
    const tone = kind === 'failed' ? 'color:var(--bad)' : MUTED.includes(kind) ? 'color:var(--muted)' : null;
    return html`<div class="ci-stage"><div class="ci-stage-head" style=${tone}><${StatusIcon} value=${stage.status} size="sm" />${stage.name}<span class="ci-stage-time">${
      isRunning(stage.status) ? html`<${Ticking} draw=${time} />` : time()}</span></div>
      <div class="ci-jobs">${stage.jobs.map((job) => html`<${Job} key=${job.id} job=${job} before=${before} project=${project} resource=${resource} />`)}</div></div>`;
  }

  function JobSub({ job, before }) {
    const took = duration(job.duration);
    if (job.status === 'failed' && job.allowFailure) return `allowed to fail${took ? ` · ${took}` : ''}`;
    if (job.status === 'failed') return `failed${took ? ` · ${took}` : ''}`;
    if (isRunning(job.status) && job.status !== 'created' && job.startedAt) return html`running · <${Since} at=${job.startedAt} />`;
    if (job.status === 'created') return before ? `waits for ${before.name}` : 'waits';
    if (job.status === 'manual') return 'manual · press play';
    if (job.status === 'success') return took || 'passed';
    return status(job.status).label.toLowerCase();
  }

  function JobAct({ job, project, resource }) {
    const soft = job.status === 'failed' && job.allowFailure;
    if (job.bridge) return null;
    if (job.status === 'manual') {
      const play = () => WB.pipelineRun.playWith({ project, id: job.id, name: job.name, stage: job.stage,
        done: () => setTimeout(() => resource?.reload().catch((error) => WB.quiet(error, 'asking for the pipeline again')), 800) });
      return html`<button class="ci-job-act ci-play ci-always" title=${`Run ${job.name}…`} onClick=${play}><${Glyph} name="play" /></button>`;
    }
    const action = isRunning(job.status) ? 'cancel' : ['failed', 'canceled', 'success'].includes(job.status) ? 'retry' : null;
    if (!action) return null;
    return html`<${ActButton} class=${`ci-job-act${action === 'retry' && job.status === 'failed' && !soft ? ' ci-always' : ''}`}
      title=${`${action === 'cancel' ? 'Cancel' : 'Retry'} ${job.name}`} act=${`pipelines job ${project} ${job.id} ${action}`}
      task=${() => act({ project, kind: 'job', id: job.id, action })} then=${[resource]}><${Glyph} name=${action === 'cancel' ? 'x' : 'retry'} /><//>`;
  }

  function Job({ job, before, project, resource }) {
    const soft = job.status === 'failed' && job.allowFailure;
    const { kind, label } = status(job.status, soft);
    const open = (event) => {
      if (job.bridge || event.target.closest('a, button')) return;
      WB.jobDrawer.open({ project, id: job.id });
    };
    return html`<div class=${`ci-job ci-s-${kind}`} data-ci-job=${job.bridge ? null : job.id} title=${`${job.name}: ${label}`} onClick=${open}>
      <${StatusIcon} value=${job.status} size="lg" soft=${soft} /><div class="ci-job-text"><span class="ci-job-name">${job.name}</span><span class="ci-job-sub"><${JobSub} job=${job} before=${before} /></span></div>
      ${job.downstream ? html`<a class="ci-down" href=${`#pipelines/${encodeURIComponent(job.downstream.project)}/${job.downstream.id}`} title="The pipeline it started">→ #${job.downstream.id}</a>` : null}
      <${JobAct} job=${job} project=${project} resource=${resource} /></div>`;
  }

  Object.assign(WB.pipelineGraph, { Pipeline });
})();
