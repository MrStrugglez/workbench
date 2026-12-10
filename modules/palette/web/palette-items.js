// What the command palette lists (palette.js draws it): its own sources (views, actions, chats) and the slots others
// fill, the matching and the rows, shared as WB.palette for the @ menu in message boxes (mentions.js).
//
// It offers two slots. palette.sources: { id, order, items() → [item] }, an item being { id, group, icon, label, hint,
// aside, words, run }: `words` is also matched, besides the label; `aside` (a time) sits at the end of the hint line
// and is never cut short. palette.actions: { id, order, items() → [{ id, label, hint, icon, run(palette) }] }, listed
// under Actions; `palette.whenView(view, run)` runs once that view is on screen. Views and chats are its own sources;
// each chat place (chat.places) also gives a New chat action, named by its `newLabel` or after its label.

(() => {
  const { html, Html, Icon } = WB.ui;
  const RECENT_STORE = 'workbench.palette.recent';
  const RECENT_SHOWN = 6;
  const GROUP_LIMIT = 8;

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

  // Which chat a match is in: its name, after its ticket when the name doesn't already say.
  function chatName(chat) {
    const title = chatTitle(chat);
    if (WB.CHAT_PLACES[chatKey(chat)] || title.startsWith('#')) return title;
    return `${chatWhere(chat)} · ${title}`;
  }

  function chats() {
    return [...(WB.state.chats || [])].sort((a, b) => b.createdAt - a.createdAt).map((chat) => ({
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
    return undefined;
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
    } catch (error) {
      WB.quiet(error, 'reading the palette\'s recent picks');
      return [];
    }
  }

  function remember(id) {
    localStorage.setItem(RECENT_STORE, JSON.stringify([id, ...recentIds().filter((other) => other !== id)].slice(0, 30)));
  }

  function perGroup(limit = GROUP_LIMIT) {
    const counts = {};
    return (item) => {
      counts[item.group] = (counts[item.group] || 0) + 1;
      return counts[item.group] <= limit;
    };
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

  // Drawing: the rows, under their group headings, with what's typed marked in each label.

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

  // The same rows as an HTML string, for code that isn't components.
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

  function Row({ item, index, active, query, onPick }) {
    return html`<div class=${`palette-item${item.html ? ' palette-said' : ''}${active ? ' active' : ''}`}
        data-index=${index} role="option" aria-selected=${String(active)} onClick=${() => onPick(index)}>
      <${Icon} name=${item.icon} />
      <span class="palette-text"><${Html} tag="span" class="palette-label" html=${labelHtml(item, query)} />${
        item.hint || item.aside ? html`<span class="palette-sub"><span class="palette-hint">${item.hint || ''}</span>${
          item.aside ? html`<span class="palette-aside">${item.aside}</span>` : null}</span>` : null}</span>
    </div>`;
  }

  // <Rows rows active typed onPick(index) note />: the list's insides, keyed by each row's id.
  function Rows({ rows, active, typed, onPick, note }) {
    const query = typed.trim().toLowerCase();
    const drawn = [];
    rows.forEach((item, index) => {
      if (item.group !== rows[index - 1]?.group) drawn.push(html`<div class="dd-header palette-group" key=${`group:${item.group}:${index}`}>${item.group}</div>`);
      drawn.push(html`<${Row} key=${item.id} item=${item} index=${index} active=${index === active} query=${query} onPick=${onPick} />`);
    });
    if (note) drawn.push(html`<div class="dd-empty palette-empty" key="note">${note}</div>`);
    return drawn;
  }

  WB.palette = { source, rank, rowsHtml, whenView, Rows, listFor, remember, perGroup, chatKey, chatIcon, chatName };
})();
