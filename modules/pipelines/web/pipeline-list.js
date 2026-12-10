// The Pipelines view's list (pipelines.js): what needs you, as tiles that narrow it (pipeline-health.js), what's running now as
// cards (how long so far and, against the usual run, how long left), and its recent pipelines by day, filtered as
// you type. A row or card opens its pipeline; resting the pointer on one asks for it ahead.
// <WB.pipelineList.List data project who filter setFilter resource />.

(() => {
  const { html, useState, ActButton, Ago } = WB.ui;
  const FOCUS_WORDS = { failing: 'Failing branches', waiting: 'Waiting on a manual job', fixed: 'Failed, fixed since' };
  const G = () => WB.pipelineGraph;

  // The median duration of the default branch's passing runs: what "usually" means for time left.
  function typicalRun(health) {
    const times = (health?.runs || []).filter((r) => r.status === 'success' && r.duration).map((r) => r.duration).sort((a, b) => a - b);
    return times.length ? times[Math.floor(times.length / 2)] : null;
  }

  function matches(p, words) {
    if (!words) return true;
    const text = [p.title, p.ref, p.mr && `!${p.mr}`, p.ticket && `#${p.ticket.split('-')[1]}`, p.user, p.username, p.sha, String(p.id)].join(' ').toLowerCase();
    return words.split(/\s+/).every((word) => text.includes(word));
  }

  function dayLabel(at) {
    const date = new Date(at);
    const days = Math.round((new Date(new Date().toDateString()) - new Date(date.toDateString())) / 86400000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  const href = (p) => `#pipelines/${encodeURIComponent(p.project)}/${p.id}`;

  // A click on a row or card opens it, unless it was on a link or a button inside.
  const opener = (p) => (event) => {
    if (!event.target.closest('a, button')) location.hash = href(p);
  };
  const soon = (p) => () => WB.pipelines.soon(p.project, p.id);

  function List({ data, project, who, filter, setFilter, resource }) {
    const { pipelines, health } = data;
    const running = pipelines.filter((p) => G().isRunning(p.status));
    const typical = typicalRun(health);
    const [focus, setFocus] = useState(null);
    const words = filter.trim().toLowerCase();
    const shown = WB.pipelinesHealth.focused(pipelines, health, focus).filter((p) => !G().isRunning(p.status) && matches(p, words));
    return html`
      <${WB.pipelinesHealth.Summary} pipelines=${pipelines} health=${health} focus=${focus} setFocus=${setFocus} />
      ${running.length ? html`<div><div class="ci-h">Running now <span class="ci-h-n">${running.length}</span></div>
        <div class="ci-live-grid">${running.map((p) => html`<${Live} key=${p.id} p=${p} typical=${typical} />`)}</div></div>` : null}
      <div class="ci-h">Recent${focus ? html`<button class="ci-focus" data-ci-focus title="Show them all" onClick=${() => setFocus(null)}>${FOCUS_WORDS[focus]} ✕</button>` : null}<div class="spacer"></div>
        <input class="form-control ci-filter" type="search" placeholder="Filter by branch, title, #ticket, person" value=${filter}
          aria-label="Filter" onInput=${(event) => setFilter(event.target.value)} /></div>
      <div><${Recent} shown=${shown} words=${words} who=${who} project=${project} resource=${resource} /></div>`;
  }

  function Recent({ shown, words, who, project, resource }) {
    if (!shown.length) {
      return html`<div class="ci-calm"><p>${words ? 'Nothing matches.' : `No pipelines${who === 'mine' ? ' of yours' : ''} in ${project} yet.`}</p></div>`;
    }
    let day = '';
    const rows = [];
    for (const p of shown) {
      const label = dayLabel(p.at);
      if (label !== day) rows.push(html`<div class="ci-day" key=${`day ${label}`}>${label}</div>`);
      day = label;
      rows.push(html`<${Row} key=${p.id} p=${p} resource=${resource} />`);
    }
    return html`<div class="ci-list">${rows}</div>`;
  }

  // Why a run needs you, in a few words: the stage it failed in, or the manual job waiting.
  function whyWords(p) {
    const stages = p.stages || [];
    const failed = stages.find((s) => s.status === 'failed');
    if (p.status === 'failed' && failed) return { why: `failed in ${failed.name}` };
    const manual = stages.find((s) => s.status === 'manual');
    if (p.status === 'manual' && manual) return { wait: `${manual.name} waits for you` };
    return {};
  }

  function Meta({ p, extra }) {
    const { Refs, TicketLink } = G();
    return html`<div class="ci-meta"><${Refs} p=${p} /><${TicketLink} ticket=${p.ticket} />${extra}</div>`;
  }

  async function retry(p) {
    await WB.api('/api/pipelines/act', { project: p.project, kind: 'pipeline', id: p.id, action: 'retry' });
    WB.toast('Retrying.');
    await G().later(800);
  }

  function Row({ p, resource }) {
    const { StatusIcon, Stagebar, Avatar, Glyph, duration } = G();
    const { kind } = G().status(p.status);
    const words = whyWords(p);
    const extra = words.why ? html`<span class="ci-dot-sep">·</span><span class="ci-row-why">${words.why}</span>`
      : words.wait ? html`<span class="ci-dot-sep">·</span><span class="ci-row-wait">${words.wait}</span>` : null;
    const schedule = p.source === 'schedule';
    return html`<div class=${`ci-row ci-s-${kind}`} data-ci-id=${p.id} title=${`#${p.id}`} onClick=${opener(p)} onMouseEnter=${soon(p)}>
      <${StatusIcon} value=${p.status} size="lg" />
      <div class="ci-row-main"><span class="ci-row-title" title=${p.title}>${p.title || `Pipeline ${p.id}`}</span><${Meta} p=${p} extra=${extra} /></div>
      <div class="ci-row-stages"><${Stagebar} stages=${p.stages} /></div>
      <div class="ci-who">${schedule ? html`<span class="ci-av ci-bot">⚙</span>` : html`<${Avatar} name=${p.user} username=${p.username} />`}<span>${schedule ? 'Schedule' : G().who(p.user, p.username)}</span></div>
      <div class="ci-dur">${duration(p.duration) || '—'}</div>
      <div class="ci-when" title=${new Date(p.at).toLocaleString()}><${Ago} at=${p.at} /></div>
      ${['failed', 'canceled'].includes(p.status) ? html`<div class="ci-row-acts"><${ActButton} class="icon-button" title="Retry the failed jobs"
        act=${`pipelines retry ${p.project} ${p.id}`} task=${() => retry(p)} then=${[resource]}><${Glyph} name="retry" /><//></div>` : null}</div>`;
  }

  // A running pipeline as a card: its stages (the running one named), how long so far and, against the usual run, how long left.
  function Live({ p, typical }) {
    const { StatusIcon, Stagebar, Avatar, Ticking } = G();
    const stages = p.stages || [];
    const foot = (now) => {
      const elapsed = G().since(p.at, now);
      const left = typical ? typical - elapsed : null;
      return html`<span><b class="ci-num">${G().duration(elapsed)}</b></span>${typical ? html`<span class="ci-eta" style=${`--p:${Math.min(96, Math.round((elapsed / typical) * 100))}%`}><i></i></span>
        <span class="ci-num">${left > 30 ? `~${Math.ceil(left / 60)}m left` : 'about done'}</span>` : html`<span class="spacer"></span>`}`;
    };
    return html`<article class="ci-live" data-ci-id=${p.id} onClick=${opener(p)} onMouseEnter=${soon(p)}>
      <div class="ci-live-top"><${StatusIcon} value=${p.status} size="lg" />
        <div class="ci-live-title"><b title=${p.title}>${p.title || `Pipeline ${p.id}`}</b><${Meta} p=${p} /></div>
        <${Avatar} name=${p.user} username=${p.username} /></div>
      <div><${Stagebar} stages=${stages} tall=${true} /><div class="ci-stage-names">${stages.map((s, index) => {
        const tone = s.status === 'failed' ? 'bad' : G().isRunning(s.status) && s.status !== 'created' ? 'on' : '';
        return html`<span key=${`${index} ${s.name}`} class=${tone} title=${s.name}>${s.name}</span>`;
      })}</div></div>
      <div class="ci-live-foot"><${Ticking} draw=${foot} /></div></article>`;
  }

  WB.pipelineList = { List };
})();
