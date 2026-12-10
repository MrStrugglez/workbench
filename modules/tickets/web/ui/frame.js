// The new ticket page, behind a switch until it replaces the old one (docs/ticket-revamp): a bar of tabs, each with live facts,
// the centre, and one screen at a time over it. Who fills what:
//   ticket.panels: { id, order, label, press, screen, useTab({ ticket, ws }), beside?, size?, was? }: a tab and the screen it opens.
//     useTab is a hook; it answers { fact, tone, detail, off, hidden, at }: the fact that matters and a detail (words or a vnode);
//     tone ok | bad | busy | warn; off: why it can't open yet; at: when the facts were last known, while they can't be refreshed.
//     plain: it's also the centre while that has nothing to show, and gets `covered` when another screen is over it.
//     size: 'full' is as high as the page and scrolls its own columns, 'side' is narrow, at the right; else as high as its content.
//   ticket.centre: { id, shows({ ticket, ws }), component, useBack({ ticket, ws }) → { label, where }, comments?(key, kind), was }: what's under the
//     screens, when it has something to show; else the ticket's text. comments opens its comments where My tickets' next step leads:
//     at the colleague to answer (kind 'answer'), or the first one Claude answered ('answered').
// The centre stays as it is under a screen, so closing one returns to the same line with the same text.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useResource, useEscape, Boundary, Skeleton, ErrorPanel, Empty, Icon, StaleNote } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const F = T.frame;

  function Frame() {
    const state = useResource(T.list);
    const key = T.selectedKey.value;
    useResource(T.mine);
    const ticket = T.ticketOf(key);
    if (ticket) return html`<${TicketFrame} key=${key} ticket=${ticket} />`;
    let body = html`<${Skeleton} kind="text" />`;
    if (state.data && !state.data.length) body = html`<${Empty} text="No open tickets assigned to you." />`;
    else if (state.status === 'failed') body = html`<${ErrorPanel} error=${state.error} title="Couldn't load your tickets" retry=${() => WB.reloadTickets()} />`;
    return html`<div class="tf"><div class="tf-bar"><${T.ListTab} /><${T.NoTicketTab} none=${state.data && !state.data.length} /></div><div class="tf-work"><div class="tf-centre tf-text">${body}</div></div></div>`;
  }
  T.Frame = Frame;

  // Tells the rest of the page each time the ticket's workspace answers, once the page is drawn with it.
  function useTold(key) {
    const told = useRef(0);
    const answer = T.heard.value;
    useLayoutEffect(() => {
      if (answer.key !== key || told.current === answer.n) return;
      told.current = answer.n;
      WB.emit('workspace-loaded', WB.state.workspace);
      WB.state.forceRefresh = false;
    });
  }

  function TicketFrame({ ticket }) {
    const key = WB.ticketKey(ticket);
    const resource = T.workspace(ticket);
    const state = useResource(resource);
    useEffect(() => { resource.load().catch((error) => WB.quiet(error, "reading the ticket's branch")); }, [resource]);
    useTold(key);
    const ws = state.data;
    const centre = F.centre();
    const shown = ws && centre?.shows({ ticket, ws }) ? centre : null;
    const plain = shown || (!ws && state.status === 'failed') ? null : F.panels().find((each) => each.plain);
    const panel = F.panel.value === plain ? null : F.panel.value;
    useStaying(ticket, plain ? { known: Boolean(ws) } : null, Boolean(shown));
    T.useArriving(key, Boolean(ws) || state.status === 'failed');
    return html`<div class="tf">
      <nav class="tf-bar" aria-label="The ticket">
        <${T.ListTab} />
        ${F.panels().map((each) => html`<${Boundary} key=${each.id} label=${`ticket.panels (${each.id})`}><${Tab} panel=${each} ticket=${ticket} ws=${ws} on=${panel ? panel === each : plain === each} /><//>`)}
      </nav>
      <div class="tf-work">
        ${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => resource.reload({ show: true })} />` : null}
        <div class=${`tf-centre${shown ? '' : ' tf-text'}`} tabindex="-1" inert=${Boolean(panel)}>
          <${Boundary} label=${`ticket.centre (${shown?.id || 'text'})`}>
            ${shown ? html`<${shown.component} ticket=${ticket} ws=${ws} />` : plain ? html`<${plain.screen} ticket=${ticket} ws=${ws} covered=${Boolean(panel)} />`
              : html`<${ErrorPanel} error=${state.error} title="Couldn't read the ticket's branch" retry=${() => resource.reload({ show: true })} />`}
          <//>
        </div>
        ${panel ? html`<${Screen} key=${panel.id} panel=${panel} ticket=${ticket} ws=${ws} centre=${shown} />` : null}
      </div>
    </div>`;
  }

  // With the first changes the centre becomes the diff. What you're writing then stays in sight, on the ticket's own screen.
  // (While the branch is still being read the text is there too: then only if you're typing in it.)
  function useStaying(ticket, plain, hasChanges) {
    const before = useRef(null);
    useLayoutEffect(() => {
      const isWriting = () => T.leftTyping(WB.ticketKey(ticket)) || (before.current.known && T.sheet(ticket).isWriting());
      if (before.current && hasChanges && !F.panel.peek() && isWriting()) F.go(F.panels().find((each) => each.plain).id, { replace: true });
      before.current = plain;
    });
  }

  // The tab. One that can't open yet says why on hover, and to a press.
  function Tab({ panel, ticket, ws, on }) {
    const facts = panel.useTab({ ticket, ws }) || {};
    useEffect(() => { offNow.set(panel.id, facts.hidden ? 'hidden' : facts.off); });
    if (facts.hidden) return null;
    const draw = panel.tab || Lines;
    return html`<div class=${`tf-cell${on ? ' on' : ''}${facts.off ? ' is-off' : ''}${facts.at ? ' is-old' : ''}${panel.tab ? ' tf-wide' : ''}`} data-panel=${panel.id}>
      <button type="button" class="tf-tab" aria-expanded=${on ? 'true' : 'false'} aria-disabled=${facts.off ? 'true' : null}
        data-line=${facts.off || facts.line || null} title=${facts.off || facts.line ? null : `${panel.label}${panel.press ? ` (${panel.press.toUpperCase()})` : ''}`}
        onClick=${() => T.pressTab(panel)}><${draw} label=${facts.label || panel.label} facts=${facts} ticket=${ticket} ws=${ws} /></button>
      ${panel.beside ? html`<${panel.beside} ticket=${ticket} ws=${ws} />` : null}
    </div>`;
  }

  const offNow = new Map();
  T.pressTab = (panel) => {
    const off = offNow.get(panel.id);
    if (off === 'hidden') return;
    if (off && F.panel.peek() !== panel) WB.toast(WB.esc(off));
    else F.toggle(panel.id);
  };

  function Lines({ label, facts }) {
    return html`<span class="tf-name">${label}</span><span class=${`tf-fact${facts.tone ? ` is-${facts.tone}` : ''}`}>${facts.fact ?? ' '}</span>
      <span class="tf-detail">${facts.at ? html`<${WB.ui.Ago} at=${facts.at} />` : facts.detail ?? ' '}</span>`;
  }

  function usePlainBack({ ws }) {
    return { label: ws ? 'Back to the ticket' : 'Back' };
  }

  // A screen grows with what's in it and never shrinks while it's open, so nothing moves away from under the pointer. It comes
  // back scrolled as you left it, and the focus goes back to where it was.
  function Screen({ panel, ticket, ws, centre }) {
    const section = useRef(null);
    const body = useRef(null);
    const top = T.kept(WB.ticketKey(ticket), `top ${panel.id}`, 0);
    const back = (centre?.useBack || usePlainBack)({ ticket, ws });
    useEscape(WB.ESCAPE.screen, F.close);
    useScreenFocus(section);
    useGrowing(section);
    useKeptScroll(body, top);
    return html`<button type="button" class="tf-scrim" tabindex="-1" aria-label=${back.label} onClick=${F.close}></button>
      <section class=${`tf-screen tf-size-${panel.size || 'content'}`} data-screen=${panel.id} aria-label=${panel.label} tabindex="-1" ref=${section}>
        <header class="tf-back"><button type="button" class="button" onClick=${F.close}><${Icon} name="back" />${back.label}</button>
          <span class="tf-where">${back.where || ''}</span></header>
        <div class="tf-body" ref=${body}><${Boundary} label=${`ticket.panels (${panel.id})`}>
          ${ws || panel.always ? html`<${panel.screen} ticket=${ticket} ws=${ws} close=${F.close} />` : html`<${Skeleton} kind="text" />`}<//></div>
      </section>`;
  }

  function useScreenFocus(section) {
    useLayoutEffect(() => {
      const before = document.activeElement;
      if (!section.current.contains(before)) section.current.focus({ preventScroll: true });
      return () => {
        const now = document.activeElement;
        if (now && now !== document.body && !section.current?.contains(now)) return;
        // Once the centre can take the focus again, unless what closed the screen has put it somewhere by then.
        requestAnimationFrame(() => {
          if (document.activeElement && document.activeElement !== document.body) return;
          const to = before?.isConnected && before !== document.body ? before : document.querySelector('.tf-centre');
          if (!document.querySelector('.tf-screen')) to?.focus({ preventScroll: true });
        });
      };
    }, []);
  }

  function useGrowing(section) {
    useLayoutEffect(() => {
      const element = section.current;
      let most = 0;
      const size = new ResizeObserver(() => requestAnimationFrame(() => {
        if (element.offsetHeight <= most) return;
        most = element.offsetHeight;
        element.style.minHeight = `min(100%, ${most}px)`;
      }));
      size.observe(element);
      return () => size.disconnect();
    }, []);
  }

  // What's in the screen may still be loading, so the place is put back as soon as it's high enough, unless you scroll first.
  function useKeptScroll(body, top) {
    useLayoutEffect(() => {
      const element = body.current;
      let wanted = top.peek();
      const restore = () => {
        if (!wanted || element.scrollHeight - element.clientHeight < wanted) return;
        element.scrollTop = wanted;
        wanted = 0;
      };
      const note = () => { if (!wanted) top.value = Math.round(element.scrollTop); };
      const giveUp = () => { wanted = 0; };
      const size = new ResizeObserver(() => requestAnimationFrame(restore));
      [...element.children].forEach((child) => size.observe(child));
      restore();
      element.addEventListener('scroll', note, { passive: true });
      element.addEventListener('wheel', giveUp, { passive: true });
      return () => {
        size.disconnect();
        element.removeEventListener('scroll', note);
        element.removeEventListener('wheel', giveUp);
      };
    }, []);
  }
})();
