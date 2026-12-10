// @ mentions in a message to Claude, in any <textarea data-mentions>: type @ and a menu opens at the cursor with your
// repos, files in them (@repo/… or a few letters of a name), tickets and chats, found the command palette's way
// (WB.palette). Picking one puts its name in the text, coloured like a link, and Backspace takes it out whole. The
// message carries what each still-present mention stands for (chat.sending), which the server tells Claude
// (server/wb_mentions.py); in the chat it shows as a link (chat.userText).
// The colouring is a copy of the text drawn under the box, whose own text is see-through, so it stays a plain textarea.

(() => {
  const { html, render } = WB.ui;
  const GROUP_LIMIT = 6;
  const ASK_DELAY_MS = 150;
  const MENU_GAP = 6;
  const MENU_WIDTH = 460;
  const ROOM_ABOVE = 280;
  const ENDS_MENTION = '(?![\\w/#-]|\\.\\w)';
  const COPIED_STYLE = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'wordSpacing', 'lineHeight',
    'textIndent', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'];
  const valueProperty = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  // textarea -> { mirror, refs: Map(label -> ref), dismissed }. Mentions picked once are kept, so one that's typed out
  // again (or put back after a send that failed) still counts.
  const boxes = new WeakMap();
  let menu = null;
  let found = { query: null, repos: [], files: [], failed: null };
  let askTimer = null;
  let asked = 0;

  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chat';
  const repoName = (project) => project.split('/').pop();

  // The text cut into plain runs and mentions (any of `labels`, ending where a name can't go on).
  function pieces(text, labels) {
    if (!labels.length) return [{ text }];
    const pattern = new RegExp(`(?:${[...labels].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')})${ENDS_MENTION}`, 'g');
    const list = [];
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index > last) list.push({ text: text.slice(last, match.index) });
      list.push({ text: match[0], label: match[0] });
      last = match.index + match[0].length;
    }
    if (last < text.length) list.push({ text: text.slice(last) });
    return list;
  }

  // The box: its see-through text over a coloured copy

  function enhance(textarea) {
    if (boxes.has(textarea)) return;
    const mirror = document.createElement('div');
    mirror.className = 'mention-mirror';
    mirror.setAttribute('aria-hidden', 'true');
    textarea.before(mirror);
    if (getComputedStyle(textarea.parentElement).position === 'static') textarea.parentElement.style.position = 'relative';
    textarea.classList.add('has-mentions');
    boxes.set(textarea, { mirror, refs: new Map(), dismissed: null });
    // Code that empties or refills the box (after sending, say) redraws the copy too.
    Object.defineProperty(textarea, 'value', {
      configurable: true,
      get() { return valueProperty.get.call(this); },
      set(value) {
        valueProperty.set.call(this, value);
        draw(this);
      },
    });
    textarea.addEventListener('input', () => {
      draw(textarea);
      follow(textarea);
    });
    textarea.addEventListener('scroll', () => { mirror.scrollTop = textarea.scrollTop; });
    textarea.addEventListener('click', () => follow(textarea));
    textarea.addEventListener('keyup', (event) => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || (!menu && event.key.startsWith('Arrow'))) follow(textarea);
    });
    textarea.addEventListener('blur', closeMenu);
    textarea.addEventListener('focus', () => draw(textarea));
    new ResizeObserver(() => draw(textarea)).observe(textarea);
    draw(textarea);
  }

  function draw(textarea) {
    const box = boxes.get(textarea);
    if (!box) return;
    // Copied each time: one box can move between views that size its text differently (General's is larger).
    const style = getComputedStyle(textarea);
    COPIED_STYLE.forEach((name) => { box.mirror.style[name] = style[name]; });
    Object.assign(box.mirror.style, { left: `${textarea.offsetLeft}px`, top: `${textarea.offsetTop}px`,
                                      width: `${textarea.offsetWidth}px`, height: `${textarea.offsetHeight}px` });
    // The zero-width space keeps a last empty line as tall as the box's.
    render(html`${pieces(textarea.value, [...box.refs.keys()])
      .map((piece) => (piece.label ? html`<mark>${piece.text}</mark>` : piece.text))}​`, box.mirror);
    box.mirror.scrollTop = textarea.scrollTop;
  }

  // Backspace right after a mention takes all of it.
  function removeWholeMention(textarea) {
    const at = textarea.selectionStart;
    if (at !== textarea.selectionEnd) return false;
    const before = textarea.value.slice(0, at);
    const label = [...boxes.get(textarea).refs.keys()].find((name) => before.endsWith(name));
    if (!label) return false;
    textarea.setSelectionRange(at - label.length, at);
    replaceSelection(textarea, '');
    return true;
  }

  // Through the editing commands, so ⌘Z undoes it.
  function replaceSelection(textarea, text) {
    textarea.focus();
    const done = text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
    if (!done) {
      textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, 'end');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // The menu

  // The @word the cursor is at the end of, if any.
  function typedMention(textarea) {
    if (textarea.selectionStart !== textarea.selectionEnd) return null;
    const match = /(?:^|\s)@([^\s@]*)$/.exec(textarea.value.slice(0, textarea.selectionStart));
    return match && { start: textarea.selectionStart - match[1].length - 1, query: match[1] };
  }

  function follow(textarea) {
    const box = boxes.get(textarea);
    const typed = typedMention(textarea);
    if (box.dismissed !== typed?.start) box.dismissed = null;
    if (!typed || box.dismissed !== null || box.refs.has(`@${typed.query}`)) return closeMenu();
    if (menu?.textarea !== textarea) openMenu(textarea);
    menu.start = typed.start;
    if (menu.query !== typed.query) {
      menu.query = typed.query;
      menu.active = 0;
      askSoon(typed.query);
    }
    drawMenu();
  }

  function openMenu(textarea) {
    closeMenu();
    const element = document.createElement('div');
    element.className = 'palette mention-menu';
    element.addEventListener('mousedown', (event) => event.preventDefault());
    document.body.append(element);
    menu = { textarea, element, start: 0, query: null, rows: [], active: 0 };
  }

  function closeMenu() {
    clearTimeout(askTimer);
    if (!menu) return;
    render(null, menu.element);
    menu.element.remove();
    menu = null;
  }

  // Repos and files come from the server; what's shown stays until the next answer, so the list doesn't blink. Only
  // the answer to the latest ask is taken; one that fails shows no files rather than the last query's.
  function askSoon(query) {
    clearTimeout(askTimer);
    const mine = ++asked;
    if (found.query === query) return;
    askTimer = setTimeout(() => {
      const mentions = WB.resource(`palette mentions ${query}`, { url: `/api/mentions?q=${encodeURIComponent(query)}` });
      mentions.load().then(
        (answer) => { if (mine === asked) found = { query, repos: [], files: [], ...answer, failed: null }; },
        (error) => { if (mine === asked) found = { query, repos: found.repos, files: [], failed: error }; },
      ).then(() => { if (menu && mine === asked) drawMenu(true); });
    }, ASK_DELAY_MS);
  }

  function choices(query) {
    const typed = query.toLowerCase();
    const repos = found.repos.map((repo) => ({
      id: `repo:${repo.path}`, group: 'Repos', icon: 'folder', label: repo.name, hint: repo.project, aside: 'Tab for its files',
      ref: { kind: 'repo', label: `@${repo.name}`, path: repo.path },
    }));
    const files = found.query === query ? found.files.map((file) => ({
      id: `file:${file.path}`, group: 'Files', icon: 'file', label: `${file.repo}/${file.rel}`,
      ref: { kind: 'file', label: `@${file.repo}/${file.rel}`, path: file.path },
    })) : [];
    if (typed.includes('/')) return files;
    const tickets = WB.palette.source('tickets').map((item) => ({
      ...item, ref: { kind: 'ticket', label: `@${repoName(item.ticket.project)}#${item.ticket.iid}`,
                      projectId: item.ticket.projectId, iid: item.ticket.iid },
    }));
    const chats = WB.palette.source('chats').filter((item) => item.chat.id !== WB.activeChatId?.()).map((item) => ({
      ...item, ref: { kind: 'chat', label: `@chat/${slug(item.label)}`, chatId: item.chat.id },
    }));
    const matching = (list) => (typed ? list.map((item) => ({ item, rank: WB.palette.rank(item, typed) }))
      .filter((m) => m.rank >= 0).sort((a, b) => b.rank - a.rank).map((m) => m.item) : list);
    return [...matching(repos), ...files, ...matching(tickets), ...matching(chats)].filter(perGroup());
  }

  function perGroup() {
    const counts = {};
    return (item) => {
      counts[item.group] = (counts[item.group] || 0) + 1;
      return counts[item.group] <= GROUP_LIMIT;
    };
  }

  function emptyNote() {
    if (menu.rows.length) return '';
    if (found.query !== menu.query) return 'Looking…';
    if (found.failed) return `Couldn’t look just now: ${found.failed.message}`;
    return menu.query ? `Nothing matches “${menu.query}”` : 'Nothing to mention yet';
  }

  function Menu({ rows, active, query, note }) {
    return html`<div class="palette-list" role="listbox">
        <${WB.palette.Rows} rows=${rows} active=${active} typed=${query} note=${note} onPick=${(index) => choose(index, false)} />
      </div>
      <div class="palette-keys"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to mention</span>
        <span><kbd>Tab</kbd> into a repo</span><span><kbd>Esc</kbd> to close</span></div>`;
  }

  function drawMenu(keepSelection) {
    const was = keepSelection ? menu.rows[menu.active]?.id : null;
    menu.rows = choices(menu.query);
    const kept = was ? menu.rows.findIndex((item) => item.id === was) : -1;
    menu.active = kept >= 0 ? kept : Math.max(0, Math.min(menu.active, menu.rows.length - 1));
    render(html`<${Menu} rows=${menu.rows} active=${menu.active} query=${menu.query.replace(/^.*\//, '')} note=${emptyNote()} />`, menu.element);
    menu.element.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
    place();
  }

  function move(step) {
    menu.active = (menu.active + step + menu.rows.length) % menu.rows.length;
    drawMenu(false);
  }

  // Under the @ when the box is near the top of the window, else over it.
  function place() {
    const { mirror } = boxes.get(menu.textarea);
    render(html`${menu.textarea.value.slice(0, menu.start)}<span>​</span>`, mirror);
    mirror.scrollTop = menu.textarea.scrollTop;
    const at = mirror.lastElementChild.getBoundingClientRect();
    draw(menu.textarea);
    const width = Math.min(MENU_WIDTH, innerWidth - 2 * MENU_GAP);
    Object.assign(menu.element.style, {
      width: `${width}px`,
      left: `${Math.max(MENU_GAP, Math.min(at.left - 12, innerWidth - width - MENU_GAP))}px`,
      top: at.top < ROOM_ABOVE ? `${at.bottom + MENU_GAP}px` : '',
      bottom: at.top < ROOM_ABOVE ? '' : `${innerHeight - at.top + MENU_GAP}px`,
    });
  }

  // Enter puts the mention in; Tab on a repo goes on into its files instead.
  function choose(index, intoRepo) {
    const item = menu?.rows[index];
    if (!item) return;
    const { textarea, start } = menu;
    textarea.setSelectionRange(start, textarea.selectionStart);
    if (intoRepo && item.ref.kind === 'repo') return replaceSelection(textarea, `${item.ref.label}/`);
    const { refs } = boxes.get(textarea);
    let label = item.ref.label;
    for (let n = 2; refs.has(label) && refs.get(label).chatId !== item.ref.chatId; n += 1) label = `${item.ref.label}-${n}`;
    refs.set(label, { ...item.ref, label });
    closeMenu();
    replaceSelection(textarea, `${label} `);
  }

  document.addEventListener('keydown', (event) => {
    const textarea = event.target;
    if (!boxes.has(textarea) || event.isComposing) return;
    if (menu?.textarea === textarea) {
      const any = menu.rows.length > 0;
      if (any && (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n'))) move(1);
      else if (any && (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p'))) move(-1);
      else if (any && event.key === 'Enter' && !event.shiftKey) choose(menu.active, false);
      else if (any && event.key === 'Tab' && !event.shiftKey) choose(menu.active, true);
      else if (event.key === 'Escape') {
        boxes.get(textarea).dismissed = menu.start;
        closeMenu();
      } else return;
    } else if (!(event.key === 'Backspace' && !event.altKey && !event.metaKey && removeWholeMention(textarea))) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  document.addEventListener('focusin', (event) => {
    if (event.target.matches?.('textarea[data-mentions]')) enhance(event.target);
  });
  WB.on('ready', () => document.querySelectorAll('textarea[data-mentions]').forEach(enhance));

  // In the chat: each mention a link to what it stands for

  function linkHtml(ref) {
    const label = WB.esc(ref.label);
    if (ref.kind === 'file') return `<a class="mention-link file-link" href="#" data-file="${WB.esc(ref.path)}" title="${WB.esc(ref.path)}">${label}</a>`;
    if (ref.kind === 'repo') return `<a class="mention-link" href="${WB.esc(WB.vscodeUrl(ref.path))}" title="Open ${WB.esc(ref.path)} in VS Code">${label}</a>`;
    if (ref.kind === 'ticket') return `<a class="mention-link" href="#t/${Number(ref.projectId)}/${Number(ref.iid)}">${label}</a>`;
    return `<a class="mention-link" href="#" data-mention-chat="${WB.esc(ref.chatId)}">${label}</a>`;
  }

  document.addEventListener('click', (event) => {
    const link = event.target.closest('[data-mention-chat]');
    if (!link) return;
    event.preventDefault();
    const chat = WB.palette.source('chats').find((item) => item.chat.id === link.dataset.mentionChat);
    if (chat) chat.run();
    else WB.toast('That chat is gone.', 'error');
  });

  // The mentions still in the box, for sending.
  WB.fill('chat.sending', {
    id: 'mentions',
    refs(textarea) {
      const box = boxes.get(textarea);
      if (!box) return [];
      const labels = new Set(pieces(textarea.value, [...box.refs.keys()]).filter((piece) => piece.label).map((piece) => piece.label));
      return [...labels].map((label) => box.refs.get(label));
    },
  });

  // A sent message's text, escaped, with its mentions as links and its line breaks kept.
  WB.fill('chat.userText', {
    id: 'mentions',
    html(text, refs) {
      const byLabel = new Map((refs || []).map((ref) => [ref.label, ref]));
      return pieces(text || '', [...byLabel.keys()])
        .map((piece) => (piece.label ? linkHtml(byLabel.get(piece.label)) : WB.esc(piece.text).replaceAll('\n', '<br>'))).join('');
    },
  });
})();
