// The command palette (press Shift twice, anywhere): jump to a view, ticket or chat, or run an action, by typing part
// of its name. What you picked lately comes first. Starting with "?" (or typing 3 letters or more) also searches what
// was said in every Workbench chat (server/wb_search.py); picking a match opens that chat at that message.
//
// It offers two slots. palette.sources: { id, order, items() → [item] }, an item being { id, group, icon, label, hint,
// aside, words, run }: `words` is also matched, besides the label; `aside` (a time) sits at the end of the hint line
// and is never cut short. palette.actions: { id, order, items() → [{ id, label, hint, icon, run(palette) }] }, listed
// under Actions; `palette.whenView(view, run)` runs once that view is on screen. Views and chats are its own sources;
// each chat place (chat.places) also gives a New chat action, named by its `newLabel` or after its label.
// Its sources, matching and rows are shared as WB.palette, for the @ menu in message boxes.

(() => {
  const RECENT_STORE = 'workbench.palette.recent';
  const RECENT_SHOWN = 6;
  const GROUP_LIMIT = 8;
  const SEARCH_GROUP = 'Said in chats';
  const SEARCH_ALL_LIMIT = 50;
  const SEARCH_DELAY_MS = 200;
  const DOUBLE_SHIFT_MS = 400;
  const FIND_EVERY_MS = 150;
  const FIND_FOR_MS = 8000;
  const FOUND_MARK_MS = 2600;

  let open = null;

  function views() {
    return WB.rail.items().map((item) => ({
      id: `view:${item.id}`,
      group: 'Views',
      icon: item.icon || 'forward',
      label: item.label,
      hint: ((item.title || '').split(':')[1] || '').trim(),
      run: () => { location.hash = `#${item.id}`; },
    }));
  }

  // A chat opens where it lives: in its own view, or for a place with many keys (a ticket's chats) at the key that
  // place gives it (keyOf), described by its where(chat).
  const manyPlaces = () => WB.slotItems('chat.places').filter((place) => place.many);

  function placeOf(chat) {
    const single = WB.CHAT_PLACES[chat.scope];
    if (single) return { place: single, key: chat.scope };
    for (const place of manyPlaces()) {
      const key = WB.callFill('chat.places', place, 'keyOf', chat);
      if (key) return { place, key };
    }
    return { place: null, key: chat.scope || '' };
  }

  const chatKey = (chat) => placeOf(chat).key;
  const chatTitle = (chat) => (chat.title || '').replace(/^Workbench: /, '') || 'Chat';
  const chatIcon = (chat) => (chatKey(chat) === 'workbench' ? 'wrench' : 'chat');

  function chatWhere(chat) {
    const { place, key } = placeOf(chat);
    if (!place) return 'Chat';
    return (place.many && WB.callFill('chat.places', place, 'where', chat)) || place.label || key;
  }

  // Where a chat is, unless its title already says (a chat in a place with many keys is named after its key, "#12 …").
  function chatHint(chat) {
    const { place } = placeOf(chat);
    return place?.many && chatTitle(chat).startsWith('#') ? `${place.label} chat` : chatWhere(chat);
  }

  function chats() {
    return [...WB.state.chats].sort((a, b) => b.createdAt - a.createdAt).map((chat) => ({
      id: `chat:${chat.id}`,
      group: 'Chats',
      icon: chatIcon(chat),
      label: chatTitle(chat),
      hint: chatHint(chat),
      aside: WB.timeAgo(chat.createdAt),
      words: chatWhere(chat),
      chat,
      run: () => WB.openChat({ key: chatKey(chat), chatId: chat.id }),
    }));
  }

  // Each place that's one view's chats: a new chat there.
  function newChats() {
    return Object.values(WB.CHAT_PLACES).map((place) => ({
      id: `new-${place.id}-chat`, label: place.newLabel || `New ${place.label} chat`, hint: typeof place.placeholder === 'string' ? place.placeholder : place.about,
      icon: place.id === 'workbench' ? 'wrench' : 'chat', run: () => whenView(place.view, WB.newChat),
    }));
  }

  function actions() {
    const list = [{ id: 'settings', label: 'Settings', icon: 'settings', run: () => WB.openSettings() }, ...newChats()];
    for (const fill of WB.slotItems('palette.actions')) list.push(...(WB.callFill('palette.actions', fill, 'items') || []));
    return list.map((item) => ({ ...item, id: `action:${item.id}`, group: 'Actions', run: () => item.run(WB.palette) }));
  }

  WB.fill('palette.sources', { id: 'views', order: 10, items: views });
  WB.fill('palette.sources', { id: 'actions', order: 20, items: actions });
  WB.fill('palette.sources', { id: 'chats', order: 40, items: chats });

  const source = (id) => {
    const fill = WB.slotItems('palette.sources').find((item) => item.id === id);
    return (fill && WB.callFill('palette.sources', fill, 'items')) || [];
  };
  const everything = () => WB.slotItems('palette.sources').flatMap((fill) => WB.callFill('palette.sources', fill, 'items') || []);

  // A new chat in a view: open the view (it borrows the chat panel), then press its New chat.
  let afterView = null;
  WB.on('view-shown', (name) => {
    if (afterView?.name !== name) return;
    const { run } = afterView;
    afterView = null;
    run();
  });
  function whenView(name, run) {
    if (WB.state.view === name) return run();
    afterView = { name, run };
    location.hash = `#${name}`;
  }

  // Matching: the text typed, anywhere in the label or its hint. The start of the label counts most, then the start
  // of a word in it, then the label at all; among equals, what was picked lately.

  function rank(item, query) {
    const label = item.label.toLowerCase();
    const at = label.indexOf(query);
    if (at === 0) return 3;
    if (at > 0) return /[\s#/:._-]/.test(label[at - 1]) ? 2 : 1;
    return `${item.hint || ''} ${item.words || ''}`.toLowerCase().includes(query) ? 0 : -1;
  }

  function recentIds() {
    try {
      return JSON.parse(localStorage.getItem(RECENT_STORE)) || [];
    } catch {
      return [];
    }
  }

  function remember(id) {
    localStorage.setItem(RECENT_STORE, JSON.stringify([id, ...recentIds().filter((other) => other !== id)].slice(0, 30)));
  }

  // The list: Recent first when nothing's typed; otherwise each group's best matches, the group with the best first.
  function listFor(text) {
    if (text.startsWith('?')) return [];
    const query = text.trim().toLowerCase();
    const all = everything();
    const recent = recentIds();
    const lately = (item) => (recent.includes(item.id) ? recent.length - recent.indexOf(item.id) : 0);
    if (!query) {
      const recentItems = recent.map((id) => all.find((item) => item.id === id)).filter(Boolean).slice(0, RECENT_SHOWN);
      return [...recentItems.map((item) => ({ ...item, group: 'Recent' })), ...all.filter((item) => !recentItems.includes(item))]
        .filter(perGroup());
    }
    const found = all.map((item) => ({ item, rank: rank(item, query) })).filter((f) => f.rank >= 0)
      .sort((a, b) => b.rank - a.rank || lately(b.item) - lately(a.item));
    const groups = [...new Set(found.map((f) => f.item.group))];
    return groups.flatMap((group) => found.filter((f) => f.item.group === group).map((f) => f.item)).filter(perGroup());
  }

  function perGroup() {
    const counts = {};
    return (item) => {
      counts[item.group] = (counts[item.group] || 0) + 1;
      return counts[item.group] <= GROUP_LIMIT;
    };
  }

  // Chat search, on the server. While a new search is on its way the last results stay up, so the list doesn't blink
  // or jump as you type; an answer that comes back after you've typed on is dropped.

  let searchTimer = null;

  function searchChatsSoon(text) {
    clearTimeout(searchTimer);
    const everything = text.startsWith('?');
    const query = text.replace(/^\?/, '').trim();
    if (query.length < (everything ? 2 : 3)) {
      open.search = open.shown = null;
      return;
    }
    if (open.search?.query === query && open.search.everything === everything) return;
    const asked = { query, everything, results: null };
    open.search = asked;
    searchTimer = setTimeout(async () => {
      try {
        const limit = everything ? SEARCH_ALL_LIMIT : GROUP_LIMIT;
        Object.assign(asked, await WB.api(`/api/search/chats?q=${encodeURIComponent(query)}&limit=${limit}`));
      } catch {
        Object.assign(asked, { results: [], failed: true });
      }
      if (open?.search !== asked) return;
      open.shown = asked;
      render(true);
    }, SEARCH_DELAY_MS);
  }

  // Which chat a match is in: its name, after its ticket when the name doesn't already say.
  function chatName(chat) {
    const title = chatTitle(chat);
    if (WB.CHAT_PLACES[chatKey(chat)] || title.startsWith('#')) return title;
    return `${chatWhere(chat)} · ${title}`;
  }

  function searchItems() {
    const shown = open.search && open.shown;
    if (!shown) return [];
    const rows = shown.results.map((result) => ({
      id: `said:${result.chatId}:${result.kind}:${result.nth}`,
      group: SEARCH_GROUP,
      icon: chatIcon(result),
      html: `${WB.esc(result.snippet.before)}<mark>${WB.esc(result.snippet.match)}</mark>${WB.esc(result.snippet.after)}`,
      hint: chatName(result),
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
  function emptyNote(rows) {
    const text = open.input.value;
    const query = text.replace(/^\?/, '').trim();
    if (open.search?.failed) return 'Couldn’t search the chats just now';
    if (rows.length) return '';
    if (text.startsWith('?') && !open.search) return 'Type a word or two to find in what was said in your chats';
    if (open.search && !open.search.results) return 'Searching chats…';
    return text.startsWith('?') ? `No chat mentions “${query}”` : `Nothing matches “${query}”`;
  }

  function searchEverything(query) {
    open.input.value = `?${query}`;
    onInput();
  }

  // Opens the chat, waits until its log has drawn that message (and stopped growing), then scrolls to it and marks it
  // for a moment. A view can open on its latest chat when its list arrives late, so the ask is made again until it's on.
  function openAtMessage(result) {
    const target = { key: chatKey(result), chatId: result.chatId };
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
    };
    setTimeout(look, FIND_EVERY_MS);
  }

  function showMessage(element) {
    if (element.tagName === 'DETAILS') element.open = true;
    element.scrollIntoView({ block: 'center' });
    element.classList.add('palette-found');
    setTimeout(() => element.classList.remove('palette-found'), FOUND_MARK_MS);
  }

  // Drawing

  function labelHtml(item, query) {
    if (item.html) return item.html;
    const at = query ? item.label.toLowerCase().indexOf(query) : -1;
    if (at < 0) return WB.esc(item.label);
    const end = at + query.length;
    return `${WB.esc(item.label.slice(0, at))}<mark>${WB.esc(item.label.slice(at, end))}</mark>${WB.esc(item.label.slice(end))}`;
  }

  function subHtml(item) {
    if (!item.hint && !item.aside) return '';
    return `<span class="palette-sub"><span class="palette-hint">${WB.esc(item.hint || '')}</span>${
      item.aside ? `<span class="palette-aside">${WB.esc(item.aside)}</span>` : ''}</span>`;
  }

  // The rows, under their group headings, with what's typed marked in each label.
  function rowsHtml(rows, active, typed) {
    const query = typed.trim().toLowerCase();
    let group = null;
    return rows.map((item, index) => {
      const header = item.group !== group ? `<div class="dd-header palette-group">${WB.esc(item.group)}</div>` : '';
      group = item.group;
      return `${header}<div class="palette-item${item.html ? ' palette-said' : ''}${index === active ? ' active' : ''}"
        data-index="${index}" role="option" aria-selected="${index === active}">
        ${WB.icon(item.icon)}
        <span class="palette-text"><span class="palette-label">${labelHtml(item, query)}</span>${subHtml(item)}</span>
      </div>`;
    }).join('');
  }

  WB.palette = { source, rank, rowsHtml, whenView };

  // Draws the list. With keepSelection (results arriving), the row you were on stays chosen wherever it moved to.
  function render(keepSelection) {
    const was = keepSelection ? open.rows[open.active]?.id : null;
    const rows = [...listFor(open.input.value), ...searchItems()];
    const kept = was ? rows.findIndex((item) => item.id === was) : -1;
    open.rows = rows;
    open.active = kept >= 0 ? kept : Math.max(0, Math.min(open.active, rows.length - 1));
    const note = emptyNote(rows);
    open.list.innerHTML = rowsHtml(rows, open.active, open.input.value)
      + (note ? `<div class="dd-empty palette-empty">${WB.esc(note)}</div>` : '');
    open.list.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
  }

  function move(step) {
    if (!open.rows.length) return;
    open.active = (open.active + step + open.rows.length) % open.rows.length;
    open.list.querySelectorAll('.palette-item').forEach((row) => {
      const on = Number(row.dataset.index) === open.active;
      row.classList.toggle('active', on);
      row.setAttribute('aria-selected', on);
    });
    const row = open.list.querySelector('.palette-item.active');
    // The first row also brings its group's heading into view.
    if (open.active === 0) open.list.scrollTop = 0;
    else row?.scrollIntoView({ block: 'nearest' });
  }

  function choose(index) {
    const item = open?.rows[index];
    if (!item) return;
    if (item.keepOpen) return item.run();
    close(false);
    if (item.group !== SEARCH_GROUP) remember(item.id);
    item.run();
  }

  // Opening and closing

  function show() {
    if (open || document.querySelector('.backdrop')) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop palette-backdrop';
    backdrop.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Go to anything">
      <div class="palette-field">${WB.icon('search')}<input class="palette-input" type="text" autocomplete="off" spellcheck="false"
        placeholder="Go to a view, ticket, chat or action"></div>
      <div class="palette-list" role="listbox"></div>
      <div class="palette-keys"><span><kbd>?</kbd> to search chats</span><span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
        <span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span></div>
    </div>`;
    open = { backdrop, input: backdrop.querySelector('.palette-input'), list: backdrop.querySelector('.palette-list'),
             rows: [], active: 0, search: null, shown: null, focusBack: document.activeElement };
    backdrop.closeDialog = () => close(true);
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) close(true);
    });
    open.list.addEventListener('mousedown', (event) => event.preventDefault());
    open.list.addEventListener('click', (event) => {
      const row = event.target.closest('[data-index]');
      if (row) choose(Number(row.dataset.index));
    });
    open.input.addEventListener('input', onInput);
    open.input.addEventListener('keydown', onKey);
    document.body.append(backdrop);
    open.input.focus();
    if (!WB.state.chats.length) WB.api('/api/chats').then((found) => { WB.state.chats = found; if (open) render(true); }).catch(() => undefined);
    render();
  }

  function close(restoreFocus) {
    if (!open) return;
    clearTimeout(searchTimer);
    open.backdrop.remove();
    if (restoreFocus && open.focusBack?.isConnected) open.focusBack.focus({ preventScroll: true });
    open = null;
  }

  function toggle() {
    if (open) close(true);
    else show();
  }

  function onInput() {
    open.active = 0;
    searchChatsSoon(open.input.value);
    render();
    open.list.scrollTop = 0;
  }

  function onKey(event) {
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) move(1);
    else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) move(-1);
    else if (event.key === 'Enter' && !event.isComposing) choose(open.active);
    else if (event.key === 'Escape') close(true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  WB.fill('bar', {
    id: 'palette', order: 50,
    render(element) {
      element.innerHTML = `<button class="icon-button" title="Go to anything (press Shift twice)">${WB.icon('search')}</button>`;
      element.firstChild.addEventListener('click', show);
    },
  });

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
  }, true);

  document.addEventListener('keyup', (event) => {
    if (event.key !== 'Shift' || !shiftDownAt) return;
    const downAt = shiftDownAt;
    shiftDownAt = 0;
    if (event.timeStamp - downAt > DOUBLE_SHIFT_MS) return forgetShift();
    if (downAt - lastTapAt > DOUBLE_SHIFT_MS) {
      lastTapAt = downAt;
      return;
    }
    forgetShift();
    toggle();
  }, true);

  window.addEventListener('mousedown', forgetShift, true);
  window.addEventListener('blur', forgetShift);
})();
