// Settings' window, drawn (settings.js owns what's in it and what happens): the sections down the left, and the page
// of the one on show. Core's pages are components; a module's part is HTML from its fill (see settings.js), drawn
// through KeptHtml, which keeps what you've typed but not saved in it when that part is drawn again, and each part
// on its own, so one redrawing leaves the others' forms alone.

(() => {
  const { html, h, Icon, Skeleton, ErrorPanel, useLayoutEffect, useRef } = WB.ui;
  const MODES = [['default', 'Your default mode'], ['auto', 'Auto'], ['acceptEdits', 'Accept edits'], ['plan', 'Plan']];

  const sizeText = (bytes) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

  // Typed-but-unsaved: fields whose value isn't what they were drawn with, by where they are.
  const FIELDS = 'input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea';

  function typed(root) {
    const found = new Map();
    root.querySelectorAll(FIELDS).forEach((field, index) => {
      if (field.value === field.defaultValue) return;
      found.set(`${field.name}|${field.className}|${index}`, {
        value: field.value, drawn: field.defaultValue, focused: document.activeElement === field,
        start: field.selectionStart, end: field.selectionEnd,
      });
    });
    return found;
  }

  function restore(root, kept) {
    root.querySelectorAll(FIELDS).forEach((field, index) => {
      const was = kept.get(`${field.name}|${field.className}|${index}`);
      if (!was || field.defaultValue !== was.drawn) return;
      field.value = was.value;
      if (!was.focused) return;
      field.focus();
      field.setSelectionRange?.(was.start, was.end);
    });
  }

  // HTML from a fill, redrawn only when it changed, keeping what you typed in it.
  function KeptHtml({ html: made, class: className }) {
    const element = useRef(null);
    const last = useRef(made);
    const kept = useRef(null);
    if (element.current && made !== last.current) kept.current = typed(element.current);
    last.current = made;
    useLayoutEffect(() => {
      if (kept.current?.size) restore(element.current, kept.current);
      kept.current = null;
    }, [made]);
    return h('div', { ref: element, class: className, dangerouslySetInnerHTML: { __html: made } });
  }

  // The rows modules add to one of core's sections, each in its own part.
  const Rows = ({ parts }) => parts.map(({ key, made }) => (made ? html`<${KeptHtml} key=${key} class="set-part" html=${made} />` : null));

  function Row({ title, text, tag = 'div', children }) {
    return h(tag, { class: 'set-row' }, html`<span class="set-text"><strong>${title}</strong>${text ? html`<span>${text}</span>` : null}</span>
      <span class="set-control">${children}</span>`);
  }

  const Switch = ({ attrs, on }) => html`<input type="checkbox" ...${attrs} checked=${on} /><span class="switch" aria-hidden="true"></span>`;

  function Notifications({ rows }) {
    return html`<h4>Notifications</h4>
      <div class="set-group">
        <${Rows} parts=${rows('notifications')} />
        <${Row} tag="label" title="Mac notifications" text="When Claude finishes or needs you while Workbench isn't in front.">
          <${Switch} attrs=${{ 'data-toggle': 'notify' }} on=${localStorage.getItem('workbench.notify') !== 'off'} /><//>
      </div>`;
  }

  function Told({ view }) {
    if (!view.scopes) return html`<${Skeleton} kind="rows" />`;
    const { every, scopes } = view.scopes;
    const part = (key, label, text, edited, chip) => html`<${Row} key=${key}
        title=${html`${label}${chip ? html` <span class="chip small">${chip}</span>` : null}${edited ? html` <span class="set-tag">Rewritten</span>` : null}`} text=${text}>
      <button class="button small" data-told=${key}>Rewrite…</button><//>`;
    return html`<p class="set-note">A chat is told what every chat is told, then its kind's part, then facts like its ticket.</p>
      <div class="set-group">
        ${part(every.part, every.label, every.purpose, every.edited)}
        ${scopes.map((s) => part(s.scope, s.label, s.purpose, s.edited, s.access))}
      </div>`;
  }

  function Chats({ view, rows, loadScopes }) {
    const open = view.open.has('told');
    if (open && !view.scopes) loadScopes();
    return html`<h4>Chats</h4>
      <div class="set-group">
        <${Row} tag="label" title="New chats start in" text="Change one chat's mode from its header.">
          <select data-mode value=${WB.newChatMode()}>${MODES.map(([value, label]) => html`<option key=${value} value=${value}>${label}</option>`)}</select><//>
        <${Rows} parts=${rows('chats')} />
      </div>
      <details class="set-fold" data-fold="told" open=${open}><summary>Advanced: what chats are told</summary>${open ? html`<${Told} view=${view} />` : null}</details>`;
  }

  // Modules → one module (a part sits under its parent, whose name its own starts with): its switch, what it does, why it isn't running, and what it keeps.
  function ModuleRow({ module: m }) {
    const trouble = m.state === 'failed' ? html`<span class="set-tag bad">Didn't load</span>`
      : m.state === 'blocked' ? html`<span class="set-tag">Waiting on another</span>` : null;
    return html`<label class=${`set-row${m.parent ? ' set-part' : ''}`}>
      <span class="set-text"><strong>${m.title} ${trouble}</strong><span>${m.about}</span>
        ${m.why ? html`<span class=${m.state === 'failed' ? 'error-text' : ''}>${m.why}</span>` : null}
        ${m.keeps.length ? html`<span class="set-keeps">Keeps ${m.keeps.map((k, index) => html`${index ? ', ' : ''}<code>${k.path}</code> (${sizeText(k.size)})`)}</span>` : null}</span>
      <span class="set-control"><${Switch} attrs=${{ 'data-module': m.name }} on=${m.savedOn} /></span>
    </label>`;
  }

  function Modules({ view, retry }) {
    if (view.modulesError && !view.modules) return html`<h4>Modules</h4><${ErrorPanel} error=${view.modulesError} title="Couldn't list the modules" retry=${retry} />`;
    if (!view.modules) return html`<h4>Modules</h4><${Skeleton} kind="rows" />`;
    const { modules, restartNeeded, leftBehind } = view.modules;
    return html`<h4>Modules</h4>
      <p class="set-note">Each part of Workbench beyond its core can be turned off, and what it keeps stays. A change is
        used from the next restart.</p>
      ${restartNeeded ? html`<div class="set-group"><${Row} title="Restart to apply" text="Modules were turned on or off since the server started.">
        <button class="button small primary" data-restart>Restart server</button><//></div>` : null}
      <div class="set-group">
        ${modules.map((m) => html`<${ModuleRow} key=${m.name} module=${m} />`)}
        ${modules.length ? null : html`<div class="set-row muted small">None installed: only Workbench's core is running.</div>`}
      </div>
      ${leftBehind.length ? html`<h5 class="set-head">Left behind</h5>
        <p class="set-note">Data of modules that are off or gone. Nothing is deleted with a module; it stays until you move it to the Trash.</p>
        <div class="set-group">${leftBehind.map((item) => html`<${Row} key=${item.path} title=${html`<code>${item.path}</code>`}
          text=${`From ${item.title}${item.installed ? ' (off)' : ' (removed)'} · ${sizeText(item.size)}`}>
          <button class="button small" data-trash=${item.module} data-trash-path=${item.path}>Move to Trash</button><//>`)}</div>` : null}`;
  }

  const CORE_PAGES = { notifications: Notifications, chats: Chats, modules: Modules };

  // The page on show: waiting for the settings, failed to get them, a section's own part, or one of core's.
  function Page({ view, own, rows, retry, loadScopes, retryModules }) {
    if (!view.config) {
      return view.failed ? html`<${ErrorPanel} error=${view.failed} title="Couldn't load the settings" retry=${retry} />` : html`<${Skeleton} kind="rows" />`;
    }
    if (own) return html`<${KeptHtml} key=${view.section} class="html-part" html=${own()} />`;
    const Core = CORE_PAGES[view.section];
    return html`<${Core} view=${view} rows=${rows} loadScopes=${loadScopes} retry=${retryModules} />`;
  }

  function Body({ view, sections, alerts, ...page }) {
    return html`<nav class="settings-nav">${sections.map((s) => html`<button type="button" key=${s.id} data-section=${s.id} class=${s.id === view.section ? 'on' : null}>
        <${Icon} name=${s.icon} /><span>${s.label}</span><span class="settings-nav-alert" data-alert=${s.id} hidden=${!alerts[s.id]}></span></button>`)}
        <button type="button" class="settings-quit" data-quit title="Stops Workbench's server and closes the window"><${Icon} name="power" /><span>Quit Workbench</span></button></nav>
      <div class="settings-page" data-page><${Page} view=${view} ...${page} /></div>`;
  }

  WB.settingsPages = { Body };
})();
