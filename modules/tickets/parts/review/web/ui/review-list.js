// Every comment in the centre, in place of the diff (WB.reviewPage.List): at the left an index, at the right each thread under the
// few lines it's about. The diff stays as it is underneath. list.show(desk, id) goes to a card; list.toTop().
// Like the diff's, your place here is a card and its distance from the top, kept per ticket, and put back when something above it
// grows. While you type it's the box itself that stays where it is.

(() => {
  const { html, useRef, useEffect, useLayoutEffect, useMemo, useEscape, Html, Icon, Skeleton, StaleNote, ActButton } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const F = T.frame;
  const O = R.order;
  const G = R.going;
  const ABOVE_PX = 44;
  const SIGN = { add: '+', del: '−', context: '', was: '' };
  let scroller = null;
  let known = 0;

  // Your place

  const cardIn = (id) => scroller?.querySelector(`[data-card="${CSS.escape(id)}"]`);
  const topOf = (element) => element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  const thingAt = ({ id, words }) => {
    const card = cardIn(id);
    return (words && card?.querySelector('textarea')) || card;
  };
  function placeNow() {
    const typing = document.activeElement?.matches('textarea') && scroller.contains(document.activeElement) ? document.activeElement : null;
    const card = typing?.closest('[data-card]') || [...scroller.querySelectorAll('[data-card]')].find((each) => each.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top > ABOVE_PX);
    return card ? { id: card.dataset.card, words: Boolean(typing), off: topOf(typing || card) } : null;
  }
  function keep(desk) {
    known = scroller.scrollTop;
    desk.listPlace.value = placeNow();
  }
  function hold(desk) {
    if (!scroller) return;
    if (Math.abs(scroller.scrollTop - known) >= 1) keep(desk);
    const place = desk.listPlace.peek();
    const thing = place && thingAt(place);
    const by = thing ? topOf(thing) - place.off : 0;
    if (Math.abs(by) >= 1) scroller.scrollTop += by;
    known = scroller.scrollTop;
  }

  function show(desk, id) {
    const thread = desk.comments.find(id);
    if (!thread) return;
    desk.at.value = id;
    if (thread.state === 'done') desk.doneOpen.value = true;
    G.whenDrawn(() => cardIn(id), (card) => {
      scroller.scrollTop += topOf(card) - ABOVE_PX;
      keep(desk);
      G.focus(card.querySelector('[data-thread]'));
    });
  }
  function toTop() {
    if (!scroller) return;
    scroller.scrollTop = 0;
    G.focus(scroller);
  }

  function usePlace(desk, element) {
    useLayoutEffect(() => {
      const mine = element.current;
      scroller = mine;
      known = mine.scrollTop;
      hold(desk);
      const heights = new ResizeObserver(() => { if (scroller === mine) hold(desk); });
      const onKeep = () => keep(desk);
      const onFocus = () => {
        hold(desk);
        keep(desk);
      };
      heights.observe(mine.firstElementChild);
      mine.addEventListener('scroll', onKeep, { passive: true });
      mine.addEventListener('focusin', onFocus);
      return () => {
        heights.disconnect();
        mine.removeEventListener('scroll', onKeep);
        mine.removeEventListener('focusin', onFocus);
        if (scroller === mine) scroller = null;
      };
    }, [desk]);
    // Opened at the one you're on, unless your place here was beside it already.
    useEffect(() => {
      const id = desk.at.peek();
      const card = id && cardIn(id);
      const inSight = card && topOf(card) > -1 && topOf(card) < scroller.clientHeight - ABOVE_PX;
      if (inSight) G.focus(card.querySelector('[data-thread]'));
      else if (id) show(desk, id);
      else G.focus(scroller);
    }, [desk]);
  }

  // The cards

  function Snippet({ file, thread, code }) {
    const colours = file && R.coloursOf(file.path, file.hunks);
    const drawn = useMemo(() => {
      const plain = WB.highlighter(thread.path);
      return code.lines.map((line) => [line, colours?.get(line) ?? plain.line(line.text)]);
    }, [code, colours]);
    if (!drawn.length) return null;
    return html`<div class="cr-snip">${drawn.map(([line, text], index) => html`<div key=${index} class=${`cr-line cr-${line.type}`}><span class="cr-n">${line.new ?? line.old}</span><span class="cr-s">${SIGN[line.type]}</span><${Html} tag="span" class="cr-c" html=${text} /></div>`)}</div>`;
  }

  function Place({ desk, thread, file, code }) {
    if (!thread.path) return html`<div class="cr-where"><${Icon} name="speech" /><b>On the merge request</b></div>`;
    const name = R.acts.nameOf(thread.path);
    const note = !file ? 'this file isn’t in the changes any more' : code.gone ? 'this line has changed since' : '';
    return html`<div class="cr-where"><b class="cr-spot-name" title=${thread.path}>${name}</b><b class="cr-spot-line">:${code.number ?? thread.endLine}</b><span class="muted small">${note}</span><span class="spacer"></span>
      ${file ? html`<button type="button" class="link-button cr-to-line" data-to-line onClick=${() => G.toLine(desk, thread.id)}>Go to line<${Icon} name="chevron" /></button>` : null}</div>`;
  }

  function Card({ desk, thread }) {
    const file = O.fileOf(thread, desk.files.value);
    const code = useMemo(() => O.codeOf(file ? O.linesOf(file) : [], thread), [file, thread]);
    return html`<article class="cr-card" data-card=${thread.id}><${Place} desk=${desk} thread=${thread} file=${file} code=${code} />
      ${thread.path ? html`<${Snippet} file=${file} thread=${thread} code=${code} />` : null}<${R.Thread} desk=${desk} thread=${thread} listed /></article>`;
  }

  function GroupHead({ desk, group, count }) {
    const stuck = group.id === 'answer' ? ' is-stuck' : '';
    if (group.id !== 'done') return html`<h2 class=${`cr-group${stuck}`}>${group.name} <em>${count}</em></h2>`;
    const open = desk.doneOpen.value;
    return html`<button type="button" class="cr-group" aria-expanded=${open ? 'true' : 'false'} onClick=${() => { desk.doneOpen.value = !open; }}><${Icon} name="chevron" />${group.name} <em>${count}</em></button>`;
  }

  // The index

  const firstName = (name) => name.split(/\s+/)[0];
  const said = (thread) => (thread.kind === 'gitlab' && [...thread.messages].reverse().find((message) => message.who !== 'You')) || thread.messages[0];
  function Entry({ desk, thread }) {
    const { who, body } = said(thread);
    const here = desk.at.value === thread.id;
    const row = useRef(null);
    useEffect(() => { if (here) row.current.scrollIntoView({ block: 'nearest' }); }, [here]);
    return html`<button type="button" ref=${row} class=${`cr-entry cr-of-${thread.kind}${here ? ' cr-here' : ''}`} data-entry=${thread.id} aria-current=${here ? 'true' : null} onClick=${() => show(desk, thread.id)}>
      <${Icon} name=${thread.kind === 'private' ? 'lock' : 'globe'} /><span><b>${firstName(who)}</b> ${body.replace(/\s+/g, ' ')}</span></button>`;
  }

  const grouped = (list) => O.GROUPS.map((group) => ({ group, threads: list.filter((thread) => thread.state === group.id) })).filter(({ threads }) => threads.length);
  const Groups = ({ desk, groups, of }) => groups.map(({ group, threads }) => html`<section key=${group.id} data-group=${group.id}><${GroupHead} desk=${desk} group=${group} count=${threads.length} />
    ${group.id !== 'done' || desk.doneOpen.value ? threads.map((thread) => html`<${of} key=${thread.id} desk=${desk} thread=${thread} />`) : null}</section>`);

  // What's known of GitLab's.
  function FromGitLab({ desk }) {
    const state = desk.threads.state.value;
    const again = () => desk.threads.reload({ show: true });
    if (state.stale) return html`<${StaleNote} at=${state.at} error=${state.error} retry=${again} />`;
    if (state.status === 'failed') return html`<div class="cr-unread">GitLab’s comments couldn’t be read: ${state.error.message} <${ActButton} class="button" task=${again} error="beside">Try again<//></div>`;
    return state.data ? null : html`<p class="cr-unread muted"><span class="spinner"></span> Reading GitLab’s comments…</p>`;
  }

  function Cards({ desk }) {
    const element = useRef(null);
    const list = desk.comments.list.value;
    const groups = grouped(list);
    usePlace(desk, element);
    const isRead = desk.threads.state.value.data;
    return html`<nav class="cr-index" aria-label="All comments"><${Groups} desk=${desk} groups=${groups} of=${Entry} /></nav>
      <div class="cr-cards" tabindex="-1" ref=${element}><div><${FromGitLab} desk=${desk} />
        ${isRead && !list.some(O.isForYou) ? html`<p class="cr-nothing">${list.length ? 'Nothing left to answer' : 'No comments yet'}</p>` : null}
        <${Groups} desk=${desk} groups=${groups} of=${Card} /></div></div>`;
  }

  function List({ desk, ready }) {
    useEscape(WB.ESCAPE.centre, () => {
      if (F.panel.peek()) return false;
      G.closeList(desk);
      return true;
    });
    return html`<section class="cr-list" aria-label="All comments"><header class="cr-tools"><button type="button" class="button cr-back" onClick=${() => G.closeList(desk)}><${Icon} name="back" />Back to the diff</button>
      <b>All comments</b><span class="spacer"></span><${R.comments.Count} desk=${desk} /></header>
      ${ready ? html`<${Cards} key=${desk.key} desk=${desk} />` : html`<div class="cr-index"></div><div class="cr-cards"><${Skeleton} kind="rows" /></div>`}</section>`;
  }

  R.list = { show, toTop };
  R.List = List;
})();
