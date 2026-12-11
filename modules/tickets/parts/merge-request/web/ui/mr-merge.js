// The end of the merge box: what goes with the merge, its button and the one question; and, once merged, what's next for the ticket.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useState, useResource, useEscape, ActButton, Icon, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const W = M.words;

  function Message({ sheet, busy, message }) {
    const input = useRef(null);
    T.text.useFull(input, message);
    return html`<textarea class="form-control mq-message" rows="1" ref=${input} aria-label="Message of the squashed commit" readonly=${busy} value=${message} onInput=${(event) => sheet.setOption('message', event.currentTarget.value)}></textarea>`;
  }

  function Options({ sheet, page }) {
    const { squash, message, remove } = sheet.options.value;
    const busy = Boolean(sheet.merging.value);
    const check = (name, value, off, words) => html`<label class="mq-check"><input type="checkbox" checked=${value} disabled=${busy || off} onChange=${(event) => sheet.setOption(name, event.currentTarget.checked)} />${words}</label>`;
    return html`<div class="mq-options">${check('squash', squash, page.squashForced, page.commits > 1 ? `Squash ${page.commits} commits into one` : 'Squash into one commit')}
        ${page.squashForced ? html`<span class="muted small">The project decides this</span>` : null}${check('remove', remove, false, 'Delete the branch on GitLab')}</div>
      ${squash ? html`<${Message} sheet=${sheet} busy=${busy} message=${message} />` : null}`;
  }

  function Question({ sheet, page }) {
    const cancel = useRef(null);
    const { auto } = sheet.asked.value;
    // The question opens where its button was: a double press mustn't answer it.
    const armed = M.useArmed(sheet.asked.value);
    const work = W.workIn(page.work);
    const { caution } = page.box.merge;
    useLayoutEffect(() => {
      cancel.current.focus({ preventScroll: true });
      cancel.current.closest('.mq-question').scrollIntoView({ block: 'nearest' });
      const timer = setTimeout(() => { if (M.isAdrift()) cancel.current?.focus({ preventScroll: true }); }, M.ARMED_MS);
      return () => clearTimeout(timer);
    }, []);
    useEscape(WB.ESCAPE.list, () => sheet.leave());
    return html`<div class="mq-row mq-question ${work || caution ? 'is-warn' : 'is-public'}" role="alertdialog" aria-labelledby="mq-asks" aria-describedby="mq-means">
      <span class="mq-mark"><${Icon} name=${work || caution ? 'mr-warn' : 'globe'} /></span><div class="mq-full">
      <div class="mq-title" id="mq-asks">Merge !${page.iid} into ${page.targetBranch}${auto ? ' when the pipeline passes' : ''}?</div>
      <div id="mq-means"><div class="mq-note">Everyone on the project gets it, and it can’t be undone.</div>
        ${caution ? html`<div class="mq-warns">${caution}</div>` : null}
        ${work ? html`<div class="mq-warns">Your ${work} won’t be in it. That stays on this Mac and needs a new merge request.</div>` : null}</div>
      <div class="mq-do"><${PublicButton} disabled=${!armed || sheet.unreached.value} task=${sheet.merge} data-mr="yes">${work ? 'Merge without them' : auto ? 'Merge when it passes' : 'Merge'}<//>
        ${work && T.frame.can('git') ? html`<button type="button" class="button" onClick=${() => { sheet.leave(); T.frame.show('git'); }}>Open Git</button>` : null}
        <button type="button" class="button" ref=${cancel} data-mr="no" onClick=${() => sheet.leave()}>Cancel</button></div></div></div>`;
  }

  // Closing the question gives the focus back to the button that opened it.
  function useFocusBack(sheet, box) {
    const open = useRef(null);
    useEffect(() => {
      const asked = sheet.asked.value;
      if (!asked && open.current && (M.isAdrift() || box.current?.contains(document.activeElement))) {
        (box.current?.querySelector(open.current.auto ? '[data-mr=auto]' : '[data-mr=merge]') || document.querySelector('.tf-screen'))?.focus({ preventScroll: true });
      }
      open.current = asked;
    });
  }

  function Merge({ sheet, page, off }) {
    const box = useRef(null);
    useFocusBack(sheet, box);
    const { merge } = page.box;
    const merging = sheet.merging.value;
    // Between GitLab's answer and the page that shows it, the merge it answered isn't offered again.
    if ((!merge && !merging) || (!merging && !merge.set && sheet.isSpent(page))) return html`<div ref=${box}></div>`;
    if (sheet.asked.value && merge) return html`<div ref=${box}><${Question} sheet=${sheet} page=${page} /></div>`;
    if (merge?.set) {
      return html`<div ref=${box}><${M.Row} id="merge" look="run" title="Merges by itself when the pipeline passes"><${ActButton} busy="Stopping…" disabled=${off} task=${sheet.cancelAuto} data-mr="cancel-auto">Cancel<//><//></div>`;
    }
    const why = merge?.why || (sheet.forbidden.value === page.iid ? `You can’t merge into ${page.targetBranch}. Ask a maintainer.` : null);
    const button = (name, words, outlined) => html`<button type="button" class=${`button public${outlined ? ' is-outlined' : ''}`} disabled=${off || Boolean(why) || Boolean(merging)} data-mr=${name} onClick=${() => sheet.ask(name === 'auto')}>
      ${merging && !outlined ? html`<span class="spinner"></span>` : html`<${Icon} name="globe" />`}${words}</button>`;
    return html`<div ref=${box}><div class="mq-row" data-row="merge"><span></span><div class="mq-full"><${Options} sheet=${sheet} page=${page} />
      <div class="mq-do">${merging ? html`<span class="mq-busy" role="status"><span class="spinner"></span>${merging === 'checking' ? 'Checking whether it merged…' : `Merging !${page.iid}…`}</span>` : html`
        ${merge.now ? button('merge', `Merge into ${page.targetBranch}…`, merge.outlined) : null}
        ${merge.auto ? button('auto', 'Merge when the pipeline passes…', merge.outlined || merge.now) : null}`}
        ${why || !merging ? html`<span class="mq-note">${why || 'Your branch and files on this Mac stay.'}</span>` : null}</div></div></div></div>`;
  }

  // After the merge: the next step's own words, the work that isn't in it, and the worktree while there is one.
  // What's next for a merged ticket: as My tickets says, else from its board as the page read it.
  function nextOf(row, board) {
    if (row) return { kind: row.next.lines[0]?.kind, column: row.column, testing: row.columns?.testing, yours: true };
    if (!board) return {};
    const { card, past, columns: { testing } } = board;
    const kind = !testing ? 'close' : past ? 'past' : card === testing ? 'testing' : 'hand';
    return { kind, column: card, testing, yours: false };
  }

  function Done({ sheet, page, ticket }) {
    useResource(T.mine);
    const row = T.mineRow(sheet.key);
    const { kind, column, testing, yours } = nextOf(row, page.board);
    const text = T.sheet(ticket);
    // One step's button takes the place of the last one's.
    const off = sheet.unreached.value || !M.useArmed(kind);
    const work = W.workIn(page.work);
    const hand = yours ? text.handOver : sheet.handOver;
    const close = html`<${PublicButton} key="close" class="is-outlined" busy="Closing…" act=${`finish ${sheet.key}`} disabled=${off} task=${text.close} data-mr="close">Close #${sheet.ids.iid}<//>`;
    const next = {
      hand: html`<${M.Row} key="hand" id="next" look="public" title="Ready for testing?" note=${`Moves the card of #${sheet.ids.iid}${column ? ` from ${column}` : ''} to ${testing}.`}>
        <${PublicButton} key="hand" class="is-outlined" busy="Moving…" act=${`finish ${sheet.key}`} disabled=${off} task=${hand} data-mr="hand">Hand it to testing<//><//>`,
      testing: html`<${M.Row} key="testing" id="next" look="ok" title=${`#${sheet.ids.iid} is waiting for testing`} note=${`Its card is in ${column}`}>${close}<//>`,
      past: html`<${M.Row} key="past" id="next" look="ok" title=${`#${sheet.ids.iid} is past testing`} note=${`Its card is in ${column}`}>${close}<//>`,
      close: html`<${M.Row} key="close" id="next" look="public" title="All done?" note="This board has no testing column.">${close}<//>`,
      closed: html`<${M.Row} key="closed" id="next" look="ok" title=${`#${sheet.ids.iid} is closed`} />`,
    }[kind];
    return html`${next}
      ${work ? html`<${M.Row} id="work" look="private" tone="warn" title=${`Not merged: ${work}`} note="Only on this Mac. It needs a new merge request."><${M.OpenGit} /><//>` : null}
      ${page.worktree ? html`<${M.Row} id="worktree" look="muted" title="Its worktree is still on this Mac" note="Git can remove it, with the local branch.">${T.frame.can('git') ? html`<button type="button" class="button" onClick=${() => T.frame.show('git')}>Clean up in Git</button>` : null}<//>` : null}`;
  }

  Object.assign(M, { Merge, Done });
})();
