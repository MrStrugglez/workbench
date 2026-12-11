// The top of a pipeline on the ticket's Pipelines screen: its state, commit, title, who and when, how long, how far and how long is
// left, whether newer commits aren't pushed; Retry failed, Cancel, Watch and the GitLab link. Under it the failed jobs, each with why,
// its log and 💪. Retry and Cancel are public: purple, and still for a moment after the pipeline changes.
//   <Head detail project newest toPush off goGit />   <Failed detail project chat />

(() => {
  const { html, Since, Ago, Chips, GitLabLink, PublicButton, Arm } = WB.ui;
  const P = WB.pipelines;
  const G = WB.pipelineGraph;
  const { status, isRunning, duration, StatusIcon, Pill, Avatar, Glyph } = G;
  const CHIPS = { success: 'done', failed: 'bad', running: 'run', skipped: 'off', canceled: 'off' };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const chipsOf = (stages) => stages.map((stage) => ({ name: stage.name, state: CHIPS[stage.status] || 'wait', says: status(stage.status).label.toLowerCase() }));

  function Took({ p, facts }) {
    if (!isRunning(p.status)) return p.duration ? html`<span class="ci-fact"><${Glyph} name="clock" />took <b class="ci-num">${duration(p.duration)}</b></span>` : null;
    const { done, total } = facts.progress;
    const left = facts.left == null ? '' : facts.left === 0 ? ', nearly done' : `, about ${Math.max(1, Math.round(facts.left / 60))}m left`;
    return html`<span class="ci-fact"><${Glyph} name="clock" /><b class="ci-num"><${Since} at=${p.startedAt || p.at} /></b> so far</span>
      <span class="ci-fact cih-progress"><${Chips} label="Stages" items=${chipsOf(facts.stages)} />${done} of ${total} stages done${left}</span>`;
  }

  function Actions({ detail, project, off }) {
    const p = detail.pipeline;
    const running = isRunning(p.status);
    const failed = detail.facts.failed.length > 0;
    const settled = P.ticket.useSettled(`${p.id} ${p.status}`);
    const act = (action) => settled(() => P.ticket.act({ project, kind: 'pipeline', id: p.id, action }).then(() => WB.toast(action === 'retry' ? 'Retrying' : 'Cancelled')));
    const deploying = detail.stages.flatMap((stage) => stage.jobs).find((job) => job.deploys && (running ? isRunning(job.status) && job.status !== 'created' : job.status === 'failed'));
    const ask = (action) => settled((event) => P.ticket.askDeploy({ project, job: deploying, action, from: event?.currentTarget, pipeline: p }));
    return html`<div class="ci-actions">
      ${running ? html`<button type="button" class=${`button${detail.watched ? ' ci-on' : ''}`} title=${detail.watched ? 'You get a Mac notification when it ends' : 'Get a Mac notification when it ends'}
        disabled=${detail.watched} onClick=${() => P.ticket.watch(p, true).catch((error) => WB.toast(WB.esc(error.message), 'error'))}>${detail.watched ? 'Watching' : 'Watch'}</button>` : null}
      ${running ? (deploying ? html`<button type="button" class="button public is-outlined" disabled=${Boolean(off)} onClick=${ask('cancel')}>Cancel</button>`
        : html`<${PublicButton} class="is-outlined" busy="Cancelling…" disabled=${Boolean(off)} title=${off} task=${act('cancel')}>Cancel<//>`) : null}
      ${failed && !running ? (deploying ? html`<button type="button" class="button public" disabled=${Boolean(off)} onClick=${ask('retry')}>Retry failed</button>`
        : html`<${PublicButton} busy="Retrying…" disabled=${Boolean(off)} title=${off} task=${act('retry')}>Retry failed<//>`) : null}
      ${p.webUrl ? html`<${GitLabLink} href=${p.webUrl} name=${`#${p.id}`} />` : null}</div>`;
  }

  function Head({ detail, project, newest, toPush, off, goGit }) {
    const p = detail.pipeline;
    const { kind } = status(p.status);
    const facts = { ...detail.facts, stages: detail.stages };
    return html`<section class=${`ci-dhead cih-head ci-s-${kind}`}>
      <div class="ci-dhead-main">
        <div class="ci-dhead-line"><${Pill} value=${p.status} /><span class="ci-sha">${(p.sha || '').slice(0, 7)}</span></div>
        <h1>${p.title || `Pipeline ${p.id}`}</h1>
        <div class="ci-dhead-facts">
          ${p.user ? html`<span class="ci-fact"><${Avatar} name=${p.user} username=${p.username} /><b>${G.who(p.user, p.username)}</b>${p.who ? ` ${p.who}` : ''} <${Ago} at=${p.at} /></span>` : null}
          <${Took} p=${p} facts=${facts} />
          ${newest && toPush ? html`<span class="ci-fact">${plural(toPush, 'newer commit')} ${toPush === 1 ? "isn't" : "aren't"} pushed.${goGit
            ? html` <button type="button" class="link-button" onClick=${goGit}>Go to Git</button>` : null}</span>` : null}
        </div>
      </div>
      <${Actions} detail=${detail} project=${project} off=${off} /></section>`;
  }

  function Failed({ detail, project, chat }) {
    const failed = detail.facts.failed;
    if (!failed.length) return null;
    const first = failed[0];
    const job = detail.stages.flatMap((stage) => stage.jobs).find((each) => each.id === first.id) || first;
    const many = failed.length > 1;
    return html`<div class="ci-callout cih-failed ci-s-failed"><${StatusIcon} value="failed" size="lg" />
      <div class="ci-callout-text">${many ? html`<b>${failed.length} jobs failed</b>${failed.map((each) => html`<span class="muted" key=${each.id}><b>${each.name}</b>${each.why ? `: ${each.why}` : ''}</span>`)}`
        : html`<b>${first.name} failed</b>${first.duration ? ` after ${duration(first.duration)}` : ''}${first.why ? html`<span class="muted">${first.why}</span>` : null}`}</div>
      <button type="button" class="button" onClick=${() => P.ticket.openLog({ project, job })}>Show the log</button>
      <${Arm} job="fix" about=${`${first.name} failed`} line=${chat.off || 'Claude finds out why and fixes it if the cause is in this branch. Nothing is committed or pushed.'}
        disabled=${Boolean(chat.off)} task=${() => P.ticket.ask(project, first, first.why ? 'error' : 'job', { line: first.why })} /></div>`;
  }

  Object.assign(P.ticket, { Head, Failed, chipsOf });
})();
