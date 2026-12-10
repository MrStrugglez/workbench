// The top of the Pipelines view: does anything need you? A row of tiles: the default branch (one line while it's
// green), branches whose latest pipeline failed, pipelines waiting on a manual job, and what's running or queued. A
// tile with a count filters the list below (focus); with no branch red, Failing offers the failed runs fixed since; while the default branch is red its banner opens under the row,
// with whose commit turned it, the fix that's running if one is, and Show the error.
// <WB.pipelinesHealth.Summary pipelines health focus setFocus /> draws it; WB.pipelinesHealth.focused(…) filters by it.

(() => {
  const { html, ActButton } = WB.ui;
  const G = () => WB.pipelineGraph;
  const FINISHED = ['success', 'failed'];
  const WAITING = ['manual', 'scheduled'];

  // A while, without "ago": "2h 14m", "3 days".
  function span(seconds) {
    if (seconds == null) return '';
    if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
    const days = Math.round(seconds / 86400);
    return `${days} day${days === 1 ? '' : 's'}`;
  }

  // Each branch's newest pipeline (the list is newest first), leaving out the default branch: it has its own tile.
  function latestPerRef(pipelines, branch) {
    const seen = new Set();
    return pipelines.filter((p) => {
      if (p.ref === branch || seen.has(p.ref)) return false;
      seen.add(p.ref);
      return true;
    });
  }

  // The tiles' pipelines: failing and waiting are the newest on their branch, so a failure fixed since doesn't count.
  function groups(pipelines, health) {
    const latest = latestPerRef(pipelines, health?.branch);
    const running = pipelines.filter((p) => G().isRunning(p.status));
    return {
      failing: latest.filter((p) => p.status === 'failed'),
      fixed: pipelines.filter((p) => p.status === 'failed'),
      waiting: latest.filter((p) => WAITING.includes(p.status)),
      running: running.filter((p) => G().status(p.status).kind === 'running'),
      queued: running.filter((p) => G().status(p.status).kind !== 'running'),
    };
  }

  // The list below, narrowed to a tile's pipelines.
  function focused(pipelines, health, focus) {
    if (!focus) return pipelines;
    const ids = new Set(groups(pipelines, health)[focus].map((p) => p.id));
    return pipelines.filter((p) => ids.has(p.id));
  }

  const yours = (list) => list.filter((p) => G().isMe(p.username)).length;
  const openRun = (project, id) => { location.hash = `#pipelines/${encodeURIComponent(project)}/${id}`; };

  function Summary({ pipelines, health, focus, setFocus }) {
    const found = groups(pipelines, health);
    const pick = (key) => setFocus(focus === key ? null : key);
    const mine = (list) => (yours(list) ? `${yours(list)} yours` : '');
    const toLive = () => document.querySelector('.ci-live-grid')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const red = health?.redSince;
    return html`<div class="ci-pulse-wrap">
      <div class="ci-pulse">
        ${health ? html`<${Branch} health=${health} />` : null}
        ${found.failing.length || !found.fixed.length
          ? html`<${Tile} kind="failed" label="Failing" count=${found.failing.length} sub=${mine(found.failing) || 'branches, newest run'}
            none="No branch is red" on=${focus === 'failing'} onClick=${() => pick('failing')} />`
          : html`<${Tile} kind="failed" label="Failing" count=${0} count2=${found.fixed.length} quiet=${true}
            none=${`No branch is red · ${found.fixed.length} failed run${found.fixed.length === 1 ? '' : 's'}, fixed since`}
            on=${focus === 'fixed'} onClick=${() => pick('fixed')} />`}
        <${Tile} kind="manual" label="Waiting" count=${found.waiting.length} sub=${mine(found.waiting) || 'on a manual job'}
          none="Nothing to play" on=${focus === 'waiting'} onClick=${() => pick('waiting')} />
        <${Tile} kind="running" label="Running" count=${found.running.length} sub=${found.queued.length ? `${found.queued.length} queued` : 'none queued'}
          none=${found.queued.length ? `${found.queued.length} queued` : 'All quiet'} onClick=${toLive}
          count2=${found.queued.length} />
      </div>
      ${red ? html`<${Red} health=${health} />` : null}</div>`;
  }

  // One count. With none, it says so quietly and does nothing; quiet, it says so but still filters (count2 is what).
  function Tile({ kind, label, count, count2 = 0, sub, none, quiet, on, onClick }) {
    const empty = !count && !count2;
    return html`<button class=${`ci-tile ci-s-${kind}${empty || quiet ? ' ci-empty' : ''}${on ? ' on' : ''}`} data-ci-tile=${label.toLowerCase()}
      disabled=${empty} aria-pressed=${on ? 'true' : 'false'} onClick=${onClick}>
      <span class="ci-tile-label">${label}</span>
      ${empty || quiet ? html`<span class="ci-tile-none">${none}</span>`
        : html`<span class="ci-tile-count">${count}</span><span class="ci-tile-sub">${sub}</span>`}</button>`;
  }

  // The default branch in a tile: green for how long, or red since when. It opens its newest run.
  function Branch({ health }) {
    const { RefChip, StatusIcon, Ticking } = G();
    const runs = health.runs;
    const finished = runs.filter((r) => FINISHED.includes(r.status));
    const red = health.redSince;
    let words = 'no runs yet';
    let at = null;
    if (red) {
      words = 'red for';
      at = red.at;
    } else if (finished.length) {
      const streak = finished.findIndex((r) => r.status !== 'success');
      at = finished[(streak < 0 ? finished.length : streak) - 1].at;
      words = `green for${streak < 0 ? ' at least' : ''}`;
    }
    const newest = runs[0];
    return html`<button class=${`ci-tile ci-branch ci-s-${red ? 'failed' : finished.length ? 'success' : 'created'}`} data-ci-tile="branch"
      disabled=${!newest} title=${newest ? 'Open its newest run' : ''} onClick=${() => openRun(health.project, newest.id)}>
      <span class="ci-tile-label"><${RefChip} name=${health.branch} /></span>
      <span class="ci-tile-state"><${StatusIcon} value=${red ? 'failed' : finished.length ? 'success' : 'created'} size="lg" />
        <span>${words}${at ? html` <b><${Ticking} draw=${(now) => span(G().since(at, now))} /></b>` : null}</span></span></button>`;
  }

  // Someone's commit running now: the hope of a fix.
  function Hope({ run }) {
    const { StatusIcon, Sha, Ticking } = G();
    if (!run) return null;
    return html`<span class="ci-hope"><${StatusIcon} value="running" size="sm" />${run.user || 'Someone'}'s <${Sha} sha=${run.sha} /> is running now, <${Ticking}
      draw=${(now) => G().duration(G().since(run.at, now))} /> in</span>`;
  }

  function Red({ health }) {
    const { RefChip, Sha, StatusIcon } = G();
    const red = health.redSince;
    const after = health.runs.filter((r) => r.status === 'failed' && r.id > red.id).length;
    const lastRed = health.runs.find((r) => r.status === 'failed');
    const running = health.runs.find((r) => G().isRunning(r.status));
    return html`<section class="ci-redbanner"><${StatusIcon} value="failed" size="xl" /><div class="ci-verdict-text">
      <h2><${RefChip} name=${health.branch} /> is <em>red</em></h2>
      <p>Since <b>${red.user || 'someone'}</b>'s <${Sha} sha=${red.sha} /> “${red.title || ''}”.${
        after ? ` ${after === 1 ? 'The run since failed too' : `All ${after} runs since failed too`}.` : ''}</p>
      <${Hope} run=${running} /></div>
      <div class="ci-verdict-actions">
        <${ActButton} class="button primary" title="Open the newest failing run's failed job at its failing line, with Ask Claude beside it"
          task=${() => showError(health.project, lastRed?.id)}>Show the error<//>
        <button class="button" onClick=${() => openRun(health.project, lastRed?.id || red.id)}>Open failing run</button></div></section>`;
  }

  // Show the error: the first job that failed in the newest failing run, in its drawer.
  async function showError(project, id) {
    if (!id) return;
    const run = WB.pipelines.one(project, id);
    const detail = run.get().data || await run.load();
    const job = detail.stages.flatMap((st) => st.jobs).find((j) => j.status === 'failed' && !j.allowFailure && !j.bridge);
    if (!job) {
      WB.toast('No failed job in that run.');
      return;
    }
    WB.jobDrawer.open({ project, id: job.id });
  }

  WB.pipelinesHealth = { Summary, focused };
})();
