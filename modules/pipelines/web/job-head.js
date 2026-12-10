// The job drawer's top (job-drawer.js): the job's state and actions (Ask Claude, Run…, Cancel, Retry, GitLab, close),
// then why GitLab says it failed, its failing tests (each opening on its output, each with Ask Claude) and its
// artifacts. The header's Ask Claude shows only when neither a failing test nor a failing line was found.

(() => {
  const { html, useState, ActButton, ErrorPanel, Ago, Since, Icon } = WB.ui;
  const G = () => WB.pipelineGraph;
  const RUNNING = ['created', 'pending', 'preparing', 'waiting_for_resource', 'running', 'scheduled', 'canceling'];
  const FINAL = ['success', 'failed', 'canceled', 'skipped'];

  const CloseButton = ({ close }) => html`<button class="icon-button" data-jd-close title="Close (Esc)" onClick=${close}><${Icon} name="x" /></button>`;

  // state: the job resource's; log: the log view (for whether it found the failing line); ask(what, extra) → promise.
  function Head({ state, project, id, resource, log, ask, close }) {
    if (!state.data) {
      if (state.status === 'failed') {
        return html`<div class="jd-head"><${ErrorPanel} error=${state.error} title="Couldn't load the job" retry=${() => resource.reload({ show: true })} />
          <div class="spacer"></div><${CloseButton} close=${close} /></div>`;
      }
      return html`<div class="jd-head"><p class="muted"><span class="spinner"></span> Loading the job…</p></div>`;
    }
    const { job, tests } = state.data;
    const failed = job.status === 'failed';
    const soft = failed && job.allowFailure;
    const { kind } = G().status(job.status, soft);
    const { StatusIcon, Pill } = G();
    return html`<div class=${`jd-head ci-s-${kind}`}><${StatusIcon} value=${job.status} size="xl" soft=${soft} />
      <div class="jd-title"><h2><span title=${job.name}>${job.name}</span><${Pill} value=${job.status} soft=${soft} /></h2>
        <div class="jd-facts"><${Facts} job=${job} project=${project} close=${close} /></div></div>
      <div class="jd-actions"><${Actions} job=${job} tests=${tests} project=${project} id=${id} resource=${resource} log=${log} ask=${ask} close=${close} /></div></div>`;
  }

  function Facts({ job, project, close }) {
    const { duration, RefChip } = G();
    return html`
      ${job.stage ? html`<span>stage <b>${job.stage}</b></span>` : null}
      ${RUNNING.includes(job.status) && job.startedAt ? html`<span>running <b class="ci-num"><${Since} at=${job.startedAt} /></b></span>`
        : job.duration ? html`<span>ran <b class="ci-num">${duration(job.duration)}</b></span>` : null}
      ${job.queued > 5 ? html`<span>queued ${duration(job.queued)}</span>` : null}
      ${job.runner ? html`<span>runner <b>${job.runner}</b></span>` : null}
      ${job.finishedAt ? html`<span><${Ago} at=${job.finishedAt} /></span>` : null}
      ${job.pipelineId ? html`<span><a href=${`#pipelines/${encodeURIComponent(project)}/${job.pipelineId}`} onClick=${close}>#${job.pipelineId}</a>${
        job.ref ? html` · <${RefChip} name=${job.ref} />` : null}</span>` : null}`;
  }

  const DONE_WORDS = { retry: 'Retrying the job.', cancel: 'Cancelling the job.' };

  function Actions({ job, tests, project, id, resource, log, ask, close }) {
    const { Glyph } = G();
    const act = (action) => async () => {
      await WB.api('/api/pipelines/act', { project, kind: 'job', id, action });
      WB.toast(DONE_WORDS[action]);
      WB.emit('pipeline-changed');
      if (action === 'retry') close();
      else await G().later(1000);
    };
    const play = () => WB.pipelineRun.playWith({ project, id, name: job.name, stage: job.stage,
      done: () => setTimeout(() => resource.reload().catch((error) => WB.quiet(error, 'asking for the job again')), 1000) });
    const askShown = job.status === 'failed' && !tests.length && !log?.hasError() && FINAL.includes(job.status);
    const askWhy = () => (log?.hasError() ? ask('error', { line: log.errorText() }) : ask('job'));
    return html`
      ${askShown ? html`<${ActButton} class="button jd-ask" icon="sparkle" title="Send Claude the end of the log" task=${askWhy}>Ask Claude why this failed<//>` : null}
      ${job.status === 'manual' ? html`<button class="button primary" title="Run this manual job (asks first; variables optional)" onClick=${play}><${Glyph} name="play" />Run…</button>` : null}
      ${RUNNING.includes(job.status) ? html`<${ActButton} class="button ci-danger" act=${`pipelines job ${project} ${id} cancel`} task=${act('cancel')} then=${[resource]}><${Glyph} name="x" />Cancel<//>` : null}
      ${['failed', 'canceled', 'success'].includes(job.status) ? html`<${ActButton} class="button" act=${`pipelines job ${project} ${id} retry`} task=${act('retry')}><${Glyph} name="retry" />Retry<//>` : null}
      ${job.webUrl ? html`<a class="icon-button" href=${job.webUrl} target="_blank" rel="noopener" title="Open in GitLab"><${Icon} name="external" /></a>` : null}
      <${CloseButton} close=${close} />`;
  }

  // Only reasons that say more than "it failed": a plain script failure is what the log shows.
  const REASONS = {
    stuck_or_timeout_failure: ['Stuck or timed out.', 'It ran too long or got stuck.'], job_execution_timeout: ['Timed out.', 'It hit its time limit.'],
    runner_system_failure: ['Runner failure.', "The runner failed, not the job's script."], unmet_prerequisites: ['Unmet prerequisites.', "A job it depends on didn't finish."],
    scheduler_failure: ['Scheduler failure.', "GitLab couldn't schedule it."], api_failure: ['API failure.', 'GitLab had an API failure.'],
    missing_dependency_failure: ['Missing artifacts.', 'Artifacts it needs from an earlier job are gone.'], archived_failure: ['Archived.', 'The project is archived.'],
  };

  function Extra({ data, ask }) {
    const { job, tests, artifactsUrl } = data;
    const { StatusIcon, Glyph } = G();
    const reason = job.status === 'failed' && REASONS[job.failureReason];
    const size = job.artifacts.reduce((sum, a) => sum + (a.size || 0), 0);
    const artifacts = job.artifacts.length && artifactsUrl;
    if (!reason && !tests.length && !artifacts) return html`<div class="jd-extra" hidden></div>`;
    return html`<div class="jd-extra">
      ${reason ? html`<div class="jd-reason"><${StatusIcon} value="failed" /><span><b>${reason[0]}</b> ${reason[1]}</span></div>` : null}
      ${tests.length ? html`<div class="jd-tests"><div class="jd-tests-head"><${StatusIcon} value="failed" size="sm" />${tests.length} failing test${tests.length === 1 ? '' : 's'}</div>
        ${tests.slice(0, 50).map((test, index) => html`<${Test} key=${`${index} ${test.classname} ${test.name}`} test=${test} ask=${ask} />`)}</div>` : null}
      ${artifacts ? html`<p class="jd-artifacts"><${Glyph} name="box" /><span>Artifacts <span class="muted">${(size / 1048576).toFixed(1)} MB</span></span>
        <a class="link-button" href=${artifactsUrl} target="_blank" rel="noopener">Download</a>
        <a class="link-button" href=${`${job.webUrl}/artifacts/browse`} target="_blank" rel="noopener">Browse</a></p>` : null}
    </div>`;
  }

  function Test({ test, ask }) {
    const [open, setOpen] = useState(false);
    const detail = [test.message, test.trace].filter(Boolean).join('\n').trim();
    const file = (test.file || '').split('/').pop();
    const toggle = (event) => {
      if (!event.target.closest('button')) setOpen(!open);
    };
    return html`<div class=${`jd-test${open ? ' open' : ''}`}>
      <div class="jd-test-row" onClick=${toggle}><${G().StatusIcon} value="failed" size="sm" />
        <span class="jd-test-name" title=${[test.classname, test.name].filter(Boolean).join(' › ')}>${test.classname ? html`<span>${test.classname} › </span>` : null}${test.name}</span>
        ${file ? html`<span class="jd-test-file">${file}</span>` : null}
        <${ActButton} class="button small" icon="sparkle" task=${() => ask('test', { test })}>Ask Claude<//></div>
      ${open ? (detail ? html`<pre>${detail}</pre>` : html`<p class="muted small" style="margin:0 12px 10px 38px">No output was kept for this test.</p>`) : null}</div>`;
  }

  WB.jobDrawer = { Head, Extra };
})();
