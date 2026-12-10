// The Dashboard's headline numbers (needs you, in review, Claude's time and spend today) and its Needs you card. A
// chat's prompt (permission or ask) is drawn here, with Allow and Deny for a permission; anything else came from the
// server's dashboard.attention slot and says what it is itself.

(() => {
  const { html, useAction, useResource, Ago } = WB.ui;

  function Kpi({ tone = '', label, value, note }) {
    return html`<div class=${`kpi tone-${tone}`}><div class="kpi-label">${label}</div>
      <div class="kpi-value">${value}</div><div class="kpi-note">${note}</div></div>`;
  }

  // While the dashboard is still on its way (or failed) each number shows as … rather than a guess.
  function Kpis() {
    const { duration, money } = WB.dashboard;
    const dash = useResource(WB.dashboard.data()).data;
    const waiting = dash?.attention.length ?? 0;
    const inReview = (dash?.stages || []).filter((s) => s.stage === 'review');
    const reviews = inReview.map((s) => WB.state.reviewStates[s.ticket]?.state);
    const awaiting = reviews.filter((r) => r === 'awaiting').length;
    const approved = reviews.filter((r) => r === 'approved').length;
    const onYou = inReview.length - awaiting - approved;
    const today = dash?.today;
    const usage = dash?.usage;
    const worked = today ? Object.values(today.minutes).reduce((sum, m) => sum + m, 0) : 0;
    const reviewNote = [awaiting && `${awaiting} awaiting colleagues`, approved && `${approved} ready to push`, onYou && `${onYou} to review yourself`]
      .filter(Boolean).join(' · ') || 'no open merge requests';
    return html`<div class="kpis">
      ${dash ? html`<${Kpi} tone=${waiting ? 'warn' : 'ok'} label="Needs you" value=${waiting ? `${waiting}` : 'All clear'}
          note=${waiting ? `${waiting === 1 ? 'thing is' : 'things are'} waiting on you` : 'nothing is waiting on you'} />`
        : html`<${Kpi} label="Needs you" value="…" note="" />`}
      <${Kpi} tone=${inReview.length && !onYou && !approved ? 'ok' : ''} label="In review" value=${dash ? `${inReview.length}` : '…'}
        note=${dash ? reviewNote : ''} />
      <${Kpi} label="Claude worked today" value=${today ? duration(worked * 60000) : '…'}
        note=${today ? `${today.sessions} chat${today.sessions === 1 ? '' : 's'} · ${today.filesEdited} file${today.filesEdited === 1 ? '' : 's'} edited` : ''} />
      <${Kpi} label="Spent today" value=${usage ? money(usage.today.cost) : '…'} note=${usage ? `${money(usage.fiveHours.cost)} in the last 5 hours` : ''} />
    </div>`;
  }

  // Allow and Deny are one action: busy together, kept busy across the card's redraws, never answered twice.
  function Answer({ item }) {
    const answer = useAction((behavior) => WB.api('/api/chat/answer', { chatId: item.chat, requestId: item.requestId, behavior }), {
      then: [WB.dashboard.data()], key: `dashboard answer ${item.chat} ${item.requestId}`,
    });
    const button = (behavior, label, primary) => html`<button type="button" class=${`button small${primary ? ' primary' : ''}`}
      data-answer=${behavior} aria-busy=${answer.busy ? 'true' : null} disabled=${answer.busy} onClick=${() => answer.run(behavior)}>${label}</button>`;
    return html`${button('allow', 'Allow', true)}${button('deny', 'Deny', false)}
      ${answer.error ? html`<span class="act-error error-text small" title=${answer.error.message}>Couldn't answer: ${answer.error.message}</span>` : null}`;
  }

  function Need({ item }) {
    const where = WB.CHAT_PLACES[item.scope]?.label || WB.dashboard.ticketLabel(item.ticket) || item.title;
    const what = {
      permission: `Wants to use ${item.tool}: ${item.label}`,
      ask: item.tool === 'ExitPlanMode' ? 'Has a plan for you to approve' : 'Is asking you a question',
    }[item.kind] || item.what || '';
    const mark = item.kind === 'permission' ? '!' : item.mark || '?';
    const target = WB.CHAT_PLACES[item.scope] ? item.scope : item.ticket || '';
    return html`<div class=${`dash-need${item.tone ? ` tone-${item.tone}` : ''}`}>
      <span class="need-mark" aria-hidden="true">${mark}</span>
      <div class="need-text"><div class="need-what">${what}</div>
        <div class="need-where">${where || ''}${item.at ? html` · <${Ago} at=${item.at} />` : null}</div></div>
      <div class="need-actions">
        ${item.kind === 'permission' ? html`<${Answer} item=${item} />`
          : item.link ? html`<a class="button small" href=${item.link.href} target="_blank" rel="noopener">${item.link.label}</a>` : null}
        <button type="button" class="button small" data-open=${target} onClick=${() => WB.dashboard.open(target, item.tab)}>Open</button>
      </div>
    </div>`;
  }

  // Shown only while something needs you: the other cards say when the dashboard couldn't load.
  function NeedsCard() {
    const items = useResource(WB.dashboard.data()).data?.attention || [];
    if (!items.length) return null;
    return html`<section class="card needs-card">
      <h2>Needs you</h2>
      <div>${items.map((item) => html`<${Need} key=${item.requestId || `${item.kind} ${item.ticket || ''} ${item.what || item.title || ''}`} item=${item} />`)}</div>
    </section>`;
  }

  Object.assign(WB.dashboard, { Kpis, NeedsCard });
})();
