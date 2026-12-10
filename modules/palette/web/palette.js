// The command palette (press Shift twice, anywhere): jump to a view, ticket or chat, or run an action, by typing part
// of its name. What you picked lately comes first. Starting with "?" (or typing 3 letters or more) also searches what
// was said in every Workbench chat (server/wb_search.py); picking a match opens that chat at that message.
// What it lists, its slots (palette.sources, palette.actions) and WB.palette are palette-items.js's.

(() => {
  const { html, useState, useEffect, useRef, useEvent, Icon, mount } = WB.ui;
  const SEARCH_GROUP = 'Said in chats';
  const SEARCH_ALL_LIMIT = 50;
  const GROUP_LIMIT = 8;
  const SEARCH_DELAY_MS = 200;
  const DOUBLE_SHIFT_MS = 400;
  const FIND_EVERY_MS = 150;
  const FIND_FOR_MS = 8000;
  const FOUND_MARK_MS = 2600;

  let open = null;

  // Chat search, on the server. While a new search is on its way the last results stay up, so the list doesn't blink
  // or jump as you type; an answer that comes back after you've typed on is dropped.
  function useChatSearch(text) {
    const everything = text.startsWith('?');
    const query = text.replace(/^\?/, '').trim();
    const wanted = query.length >= (everything ? 2 : 3) ? { query, everything } : null;
    const [found, setFound] = useState({ asked: null, shown: null, failed: null });
    const latest = useRef(0);
    useEffect(() => {
      const mine = ++latest.current;
      if (!wanted) {
        setFound({ asked: null, shown: null, failed: null });
        return undefined;
      }
      setFound((before) => ({ ...before, asked: wanted, failed: null }));
      const limit = everything ? SEARCH_ALL_LIMIT : GROUP_LIMIT;
      const search = WB.resource(`palette search ${limit} ${query}`, { url: `/api/search/chats?q=${encodeURIComponent(query)}&limit=${limit}` });
      const timer = setTimeout(() => {
        search.load().then(
          (answer) => { if (mine === latest.current) setFound({ asked: wanted, shown: { ...wanted, ...answer }, failed: null }); },
          (error) => { if (mine === latest.current) setFound({ asked: wanted, shown: null, failed: error }); },
        );
      }, SEARCH_DELAY_MS);
      return () => clearTimeout(timer);
    }, [wanted && `${everything} ${query}`]);
    return found;
  }

  function searchItems({ asked, shown }, searchEverything) {
    if (!asked || !shown) return [];
    const rows = shown.results.map((result) => ({
      id: `said:${result.chatId}:${result.kind}:${result.nth}`,
      group: SEARCH_GROUP,
      icon: WB.palette.chatIcon(result),
      html: `${WB.esc(result.snippet.before)}<mark>${WB.esc(result.snippet.match)}</mark>${WB.esc(result.snippet.after)}`,
      hint: WB.palette.chatName(result),
      aside: `${result.kind === 'user' ? 'You' : 'Claude'} · ${WB.timeAgo(result.at)}`,
      run: () => openAtMessage(result),
    }));
    if (shown.more && !shown.everything) {
      rows.push({ id: 'said:more', group: SEARCH_GROUP, icon: 'search', keepOpen: true,
                  label: `See every chat message mentioning “${shown.query}”`, run: () => searchEverything(shown.query) });
    }
    return rows;
  }

  // What to say when there's nothing (or nothing yet) to list.
  function emptyNote(text, rows, { asked, shown, failed }) {
    const query = text.replace(/^\?/, '').trim();
    if (failed) return `Couldn’t search the chats just now: ${failed.message}`;
    if (rows.length) return '';
    if (text.startsWith('?') && !asked) return 'Type a word or two to find in what was said in your chats';
    if (asked && (shown?.query !== asked.query || shown.everything !== asked.everything)) return 'Searching chats…';
    return text.startsWith('?') ? `No chat mentions “${query}”` : `Nothing matches “${query}”`;
  }

  // Opens the chat, waits until its log has drawn that message (and stopped growing), then scrolls to it and marks it
  // for a moment. A view can open on its latest chat when its list arrives late, so the ask is made again until it's on.
  function openAtMessage(result) {
    const target = { key: WB.palette.chatKey(result), chatId: result.chatId };
    WB.openChat(target);
    const until = Date.now() + FIND_FOR_MS;
    let lastCount = -1;
    const look = () => {
      const log = WB.$('chat-log');
      if (WB.activeChatId() !== result.chatId) {
        WB.openChat(target);
      } else {
        const message = log.querySelectorAll(`:scope > .msg.${result.kind}`)[result.nth];
        if (message && log.childElementCount === lastCount) return showMessage(message);
        lastCount = log.childElementCount;
      }
      if (Date.now() < until) setTimeout(look, FIND_EVERY_MS);
      return undefined;
    };
    setTimeout(look, FIND_EVERY_MS);
  }

  function showMessage(element) {
    if (element.tagName === 'DETAILS') element.open = true;
    element.scrollIntoView({ block: 'center' });
    element.classList.add('palette-found');
    setTimeout(() => element.classList.remove('palette-found'), FOUND_MARK_MS);
  }

  // The palette itself. The row you're on is kept by its id, so results arriving don't move you off it.
  function Palette() {
    const [text, setText] = useState('');
    const [chosen, setChosen] = useState(null);
    const [, setChatsCame] = useState(0);
    const input = useRef(null);
    const list = useRef(null);
    const search = useChatSearch(text);
    useEvent('chats-loaded', () => setChatsCame((n) => n + 1));

    const type = (value) => {
      setText(value);
      setChosen(null);
      if (list.current) list.current.scrollTop = 0;
    };
    const searchEverything = (query) => type(`?${query}`);
    const rows = [...WB.palette.listFor(text), ...searchItems(search, searchEverything)];
    const found = rows.findIndex((item) => item.id === chosen);
    const active = found >= 0 ? found : 0;
    const note = emptyNote(text, rows, search);

    useEffect(() => {
      input.current.focus();
      // The chats come with the page's poll; asked for at once when there are none yet.
      if (!WB.state.chats?.length) WB.emit('chats-changed');
    }, []);
    useEffect(() => {
      if (active === 0 && list.current) list.current.scrollTop = 0;
      else list.current?.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
    }, [active, rows.length]);

    function choose(index) {
      const item = rows[index];
      if (!item) return undefined;
      if (item.keepOpen) return item.run();
      close(false);
      if (item.group !== SEARCH_GROUP) WB.palette.remember(item.id);
      return item.run();
    }

    function onKey(event) {
      const move = (step) => rows.length && setChosen(rows[(active + step + rows.length) % rows.length].id);
      if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) move(1);
      else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) move(-1);
      else if (event.key === 'Enter' && !event.isComposing) choose(active);
      else if (event.key === 'Escape') close(true);
      else return;
      event.preventDefault();
      event.stopPropagation();
    }

    return html`<div class="palette" role="dialog" aria-modal="true" aria-label="Go to anything">
      <div class="palette-field"><${Icon} name="search" /><input class="palette-input" type="text" autocomplete="off" spellcheck="false"
        placeholder="Go to a view, ticket, chat or action" ref=${input} value=${text}
        onInput=${(event) => type(event.currentTarget.value)} onKeyDown=${onKey} /></div>
      <div class="palette-list" role="listbox" ref=${list} onMouseDown=${(event) => event.preventDefault()}>
        <${WB.palette.Rows} rows=${rows} active=${active} typed=${text} onPick=${choose} note=${note} />
      </div>
      <div class="palette-keys"><span><kbd>?</kbd> to search chats</span><span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
        <span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span></div>
    </div>`;
  }

  // Opening and closing

  function show() {
    if (open || document.querySelector('.backdrop')) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop palette-backdrop';
    open = { backdrop, focusBack: document.activeElement };
    backdrop.closeDialog = () => close(true);
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) close(true);
    });
    document.body.append(backdrop);
    open.unmount = mount(backdrop, Palette, {}, 'the palette');
  }

  function close(restoreFocus) {
    if (!open) return;
    const { backdrop, focusBack, unmount } = open;
    open = null;
    unmount();
    backdrop.remove();
    if (restoreFocus && focusBack?.isConnected) focusBack.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) close(true);
    else show();
  }

  WB.palette.open = show;

  function BarButton() {
    return html`<button class="icon-button" title="Go to anything (press Shift twice)" onClick=${show}><${Icon} name="search" /></button>`;
  }

  WB.fill('bar', { id: 'palette', order: 50, always: true, render: (element) => mount(element, BarButton, {}, 'the palette button') });

  // Shift twice: two quick taps of Shift on its own, even in a text box. Any other key or a click in between, or a
  // Shift held down (as when typing capitals), starts the count again, so typing never opens it.
  let shiftDownAt = 0;
  let lastTapAt = -Infinity;

  function forgetShift() {
    shiftDownAt = 0;
    lastTapAt = -Infinity;
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Shift' || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return forgetShift();
    if (!event.repeat) shiftDownAt = event.timeStamp;
    return undefined;
  }, true);

  document.addEventListener('keyup', (event) => {
    if (event.key !== 'Shift' || !shiftDownAt) return undefined;
    const downAt = shiftDownAt;
    shiftDownAt = 0;
    if (event.timeStamp - downAt > DOUBLE_SHIFT_MS) return forgetShift();
    if (downAt - lastTapAt > DOUBLE_SHIFT_MS) {
      lastTapAt = downAt;
      return undefined;
    }
    forgetShift();
    return toggle();
  }, true);

  window.addEventListener('mousedown', forgetShift, true);
  window.addEventListener('blur', forgetShift);
})();
