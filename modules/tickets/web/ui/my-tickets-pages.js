// The other pages of the My tickets dropdown: handing merged tickets to testing, and how states work.

(() => {
  const { html, useEffect, useRef, useState, useAction, Icon, Ago } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const drop = T.drop;
  const { STATES, toHand, listed } = T.my;

  function Page({ title, footer, children }) {
    const back = useRef(null);
    useEffect(() => back.current.focus({ preventScroll: true }), []);
    const toList = () => { drop.page.value = 'list'; };
    return html`<div class="mt-page"><header class="mt-head"><button type="button" class="icon-button" ref=${back} title="Back to the list (Esc)" onClick=${toList}><${Icon} name="back" /></button><h2>${title}</h2></header>
      <div class="mt-scroll mt-text">${children}</div>${footer ? html`<footer class="mt-footer">${footer}</footer>` : null}</div>`;
  }

  // Handing over

  const count = (n) => `${n} ticket${n === 1 ? '' : 's'}`;

  function HandRow({ row, ticked, why, busy, toggle }) {
    return html`<label class="mt-tick"><input type="checkbox" checked=${ticked} disabled=${busy} onChange=${toggle} />
      <span><span class="mt-title"><em>#${row.iid}</em> ${row.title}</span>
        <small>${row.mergedAt ? html`Merged <${Ago} at=${row.mergedAt} />. ` : ''}${row.column ? `Card in ${row.column}.` : 'Card in no column.'}${row.hasSteps ? '' : ' No testing steps yet.'}</small>
        ${why ? html`<small class="error-text">${why}</small>` : null}</span></label>`;
  }

  // The tickets stay as they were when the page opened; each that moved leaves it.
  function HandPage() {
    const [keys, setKeys] = useState(() => toHand(T.rows()).map((row) => row.key));
    const [left, setLeft] = useState(new Set());
    const [whys, setWhys] = useState({});
    const rows = keys.map(T.mineRow).filter(Boolean);
    const ticked = rows.filter((row) => !left.has(row.key));
    const problem = T.mine.state.value.data?.problem;

    function done(moved) {
      WB.toast(`${count(moved)} handed to testing`);
      drop.arrange();
      drop.unfolded.value = true;
      drop.page.value = 'list';
    }

    const hand = useAction(async () => {
      let answers;
      try {
        answers = await T.hand(ticked.map((row) => row.key));
      } catch (error) {
        await WB.reloadTickets();
        setKeys(toHand(T.rows()).map((row) => row.key));
        throw error;
      }
      const moved = new Set(answers.filter((answer) => answer.moved).map((answer) => answer.key));
      await WB.reloadTickets();
      if (moved.size === answers.length) return done(moved.size);
      setKeys(keys.filter((key) => !moved.has(key)));
      setWhys(Object.fromEntries(answers.filter((answer) => !answer.moved).map((answer) => [answer.key, answer.why])));
      return undefined;
    });

    const toggle = (key) => setLeft((now) => new Set(now.has(key) ? [...now].filter((each) => each !== key) : [...now, key]));
    const columns = [...new Set(rows.map((row) => row.columns?.testing).filter(Boolean))];
    const again = ticked.length > 0 && ticked.every((row) => whys[row.key]);
    const footer = html`<button type="button" class="button public" aria-busy=${hand.busy ? 'true' : null} disabled=${!ticked.length || hand.busy || Boolean(problem)} onClick=${() => hand.run()}>
        ${hand.busy ? html`<span class="spinner"></span>Handing over…` : again ? `Try ${ticked.length} again` : `Hand ${ticked.length} to testing`}</button>
      ${problem ? html`<span class="muted">Can’t reach GitLab now.</span>` : hand.error ? html`<span class="error-text">${hand.error.message}</span>` : null}`;
    return html`<${Page} title="Hand merged tickets to testing" footer=${footer}>
      ${rows.map((row) => html`<${HandRow} key=${row.key} row=${row} ticked=${!left.has(row.key)} why=${whys[row.key]} busy=${hand.busy} toggle=${() => toggle(row.key)} />`)}
      ${rows.length ? html`<p class="muted">${rows.length === 1 ? 'Moves its card' : 'Moves their cards'} on GitLab to <b>${listed(columns)}</b>. Open a ticket to write its testing steps first.</p>`
        : html`<p class="muted">Nothing to hand over now.</p>`}<//>`;
  }

  // How states work

  const ABOUT = { assigned: 'yours, not started', progress: 'a branch or an open MR', review: 'the MR has a reviewer', merged: 'waiting for testing' };
  const STEPS = { assigned: ['You start it', 'progress'], progress: ['You assign a reviewer', 'review'], review: ['It’s merged', null], merged: ['You hand it to testing', 'testing'] };
  const COLOURS = [
    [html`<b class="mt-next is-stuck">Amber</b>`, 'Stuck on you: Claude asks something, a conflict, a failed pipeline, changes requested, or a comment to answer.'],
    [html`<b>Plain</b>`, 'Yours, and it can wait.'],
    [html`<b class="mt-next"><${T.GloopDot} />Claude</b>`, 'He’s working. Only his own question comes before that.'],
    [html`<b class="muted">Waiting</b>`, 'For a colleague, testing or a pipeline.'],
  ];

  function Step({ state, open }) {
    const [what, column] = STEPS[state];
    const card = column && open?.columns?.[column];
    return html`<div class=${`mt-stop${open?.state === state ? ' is-open' : ''}`}><${T.StateChips} state=${state} big /><span>${ABOUT[state]}</span>${open?.state === state ? html`<em>#${open.iid}</em>` : null}</div>
      <div class="mt-step-on"><b>${what}</b>${card ? html`<small><${T.Columns} />Card to ${card}</small>` : null}</div>`;
  }

  function HowPage() {
    const open = T.mineRow(T.selectedKey.value);
    return html`<${Page} title="How states work">
      ${STATES.map((state) => html`<${Step} key=${state} state=${state} open=${open} />`)}
      <div class="mt-off"><${Icon} name="check" /><span>Off your list when it’s closed, or its card goes past testing</span></div>
      <p class="muted">GitLab decides the state, not the card and not your own file marks. It goes back the same way: no reviewer left, or a new merge request after testing, is In progress again. Cards only move when you press.</p>
      <h3>What’s next, under each title</h3>
      <dl class="mt-colours">${COLOURS.map(([name, about]) => html`<dt>${name}</dt><dd>${about}</dd>`)}</dl><//>`;
  }

  Object.assign(T, { HandPage, HowPage });
})();
