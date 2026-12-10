// The description on the ticket's screen, a part at a time: read, edited in a box, beside a draft, or with two texts to choose from after
// someone else changed it on GitLab too. Also the description written from a pasted email. What the buttons do is in state/ticket-*.js.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useResource, useMemo, Html, Arm } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const W = T.words;
  const look = (key, what) => document.querySelector(`.tt [data-part="${CSS.escape(key)}"] ${what}`);
  // After a press the focus goes on where the work is, once that's drawn.
  const focusOn = (key, ...whats) => requestAnimationFrame(() => whats.map((what) => look(key, what)).find(Boolean)?.focus());
  const readAgain = (key) => focusOn(key, '[data-edit]');

  // As GitLab draws it. Until GitLab has drawn a new text, and where it can't, Workbench does.
  function Markdown({ sheet, text, class: className = '' }) {
    const known = sheet.htmlOf(text);
    const asked = useResource(known === undefined && text.trim() ? sheet.drawing(text) : null);
    const drawn = known ?? asked.data;
    const box = useRef(null);
    useLayoutEffect(() => {
      box.current.querySelectorAll('img[data-src]').forEach((image) => { image.src = image.dataset.src; });
      box.current.querySelectorAll('a[href]:not([href^="#"])').forEach((link) => Object.assign(link, { target: '_blank', rel: 'noopener' }));
    }, [drawn, text]);
    return html`<div ref=${box}><${Html} class=${`markdown tt-md ${className}`} html=${drawn ?? WB.markdown(W.plain(text))} /></div>`;
  }

  function Dot({ busy }) {
    const drawn = useMemo(() => WB.gloop.html(busy ? 'working' : 'ready', { size: 14 }), [busy]);
    return html`<${Html} tag="span" class="mt-gloop" html=${drawn} />`;
  }
  const Who = ({ busy, children }) => html`<div class="tt-who" role="status"><${Dot} busy=${busy} /><span>${children}</span></div>`;

  // As high as its text, so only the page scrolls.
  function useFull(input, text) {
    const fit = (element) => {
      const scroller = element.closest('.tf-body, .tf-centre');
      const top = scroller?.scrollTop;
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight + 2}px`;
      if (scroller) scroller.scrollTop = top;
    };
    useLayoutEffect(() => fit(input.current), [text]);
    useLayoutEffect(() => {
      const element = input.current;
      let width = element.offsetWidth;
      const size = new ResizeObserver(() => requestAnimationFrame(() => {
        if (element.offsetWidth === width) return;
        width = element.offsetWidth;
        fit(element);
      }));
      size.observe(element);
      return () => size.disconnect();
    }, []);
  }

  function Editing({ sheet, part }) {
    const input = useRef(null);
    const text = sheet.boxes.value[part.key];
    useFull(input, text);
    const done = () => { sheet.done(part.key); readAgain(part.key); };
    const cancel = () => { sheet.cancel(part.key); readAgain(part.key); };
    return html`<textarea class="form-control" ref=${input} aria-label=${W.nameOf(part)} spellcheck="true" value=${text} onInput=${(event) => sheet.write(part.key, event.currentTarget.value)}></textarea>
      <div class="tt-acts"><button type="button" class="button primary" data-done onClick=${done}>Done</button><button type="button" class="tt-quiet" data-cancel onClick=${cancel}>Cancel</button>
        <span class="muted small">Markdown, as on GitLab</span></div>`;
  }

  function Draft({ sheet, part }) {
    const draft = sheet.drafts.value[part.key];
    const { key } = part;
    const typed = (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      sheet.change(key);
    };
    return html`<${Who}>${draft.mine ? 'Your text, as it is now' : 'Claude’s draft. Not used until you keep it.'}<//>
      <${Markdown} sheet=${sheet} text=${draft.mine ? part.body : draft.text} />
      <div class="tt-acts" key="decide"><button type="button" class="button primary" data-keep onClick=${() => { sheet.keep(key); readAgain(key); }}>Keep</button>
        <button type="button" class="button" data-drop onClick=${() => { sheet.drop(key); readAgain(key); }}>Throw away</button>
        ${part.body ? html`<button type="button" class="tt-quiet" data-mine onClick=${() => sheet.look(key, !draft.mine)}>${draft.mine ? 'Show the draft' : 'Show my text'}</button>` : null}
        <input class="form-control" value=${draft.wish || ''} placeholder="Ask for a change, then Return" aria-label=${`Ask Claude to change the draft of ${W.nameOf(part)}`}
          onInput=${(event) => sheet.wish(key, event.currentTarget.value)} onKeyDown=${typed} /></div>`;
  }

  function Writing({ sheet, part }) {
    const draft = sheet.drafts.value[part.key];
    const stop = () => { sheet.stop(part.key); readAgain(part.key); };
    return html`<${Who} busy=${true}>${draft ? 'Claude is changing the draft…' : 'Claude is writing…'}<//>
      ${draft || part.body ? html`<${Markdown} sheet=${sheet} text=${draft ? draft.text : part.body} class="is-waiting" />` : null}
      <div class="tt-acts" key="stop"><button type="button" class="button" data-stop onClick=${stop}>Stop</button></div>`;
  }

  function Clash({ sheet, part }) {
    const { yours, theirs } = part.clash;
    const side = (name, title, text, words) => html`<div class="tt-side" data-side=${name}><h4>${title}</h4>${text === null ? html`<p class="muted">Taken out.</p>` : html`<${Markdown} sheet=${sheet} text=${text} />`}
      <div class="tt-acts"><button type="button" class="button" onClick=${() => { sheet.choose(part.key, name); readAgain(part.key); }}>${words}</button></div></div>`;
    return html`<p class="tt-clash-why">Someone changed this on GitLab too. Choose which stays; you can edit it after.</p>
      <div class="tt-sides">${side('yours', 'Yours', yours, 'Use mine')}${side('theirs', 'On GitLab', theirs, 'Use GitLab’s')}</div>`;
  }

  function Reading({ sheet, part, readOnly, plain }) {
    const name = W.nameOf(part);
    const edit = () => { sheet.edit(part.key); focusOn(part.key, 'textarea'); };
    const draft = () => { sheet.draft(part.key); focusOn(part.key, '[data-stop]'); };
    const off = sheet.saving.value;
    return html`<h3 class="tt-h">${part.heading || (readOnly ? null : html`<span class="muted">${name}</span>`)}<span class="spacer"></span>
        ${readOnly ? null : html`<button type="button" class="tt-quiet" data-edit aria-label=${`${part.body ? 'Edit' : 'Write'} ${name}`} disabled=${off} onClick=${edit}>${part.body ? 'Edit' : 'Write'}</button>
          ${plain ? null : html`<${Arm} job="draft" quiet about=${name} disabled=${off} task=${draft}
            line=${part.body ? 'Writes this section again. Your text stays until you keep the new one.' : 'Writes this section. It’s not used until you keep it.'} />`}`}</h3>
      ${part.body ? html`<${Markdown} sheet=${sheet} text=${part.body} />` : part.level === 1 ? null : html`<span class="muted small">Nothing here yet.</span>`}`;
  }

  function Part({ sheet, part, readOnly, isEmail }) {
    const { key } = part;
    const isOff = readOnly && part.kind !== 'testing';
    const heading = part.heading ? html`<h3 class="tt-h">${part.heading}</h3>` : null;
    const framed = (look1, body) => html`<section class=${`tt-part ${look1}`} data-part=${key} aria-label=${W.nameOf(part)}>${heading}${body}</section>`;
    if (part.clash) return framed('is-clash', html`<${Clash} sheet=${sheet} part=${part} />`);
    if (key in sheet.boxes.value) return framed('is-edited', html`<${Editing} sheet=${sheet} part=${part} />`);
    if (key in sheet.going.value) return framed('is-draft', html`<${Writing} sheet=${sheet} part=${part} />`);
    if (key in sheet.drafts.value) return framed('is-draft', html`<${Draft} sheet=${sheet} part=${part} />`);
    if (part.kind === 'fold') return html`<section class="tt-part" data-part=${key} aria-label=${part.heading}><${Markdown} sheet=${sheet} text=${part.body} /></section>`;
    const edit = (event) => {
      if (isOff || sheet.saving.value || event.target.closest('button, a, summary, input')) return;
      sheet.edit(key);
      focusOn(key, 'textarea');
    };
    return html`<section class=${`tt-part${part.body || part.level === 1 ? '' : ' is-empty'}`} data-part=${key} aria-label=${W.nameOf(part)} onDblClick=${edit}>
      <${Reading} sheet=${sheet} part=${part} readOnly=${isOff} plain=${isEmail} /></section>`;
  }

  // The testing steps when there are none yet
  const STEPS_LINE = 'Writes the testing steps. They’re not used until you keep them.';
  const testingKey = (sheet) => sheet.parts().find((part) => part.kind === 'testing')?.key;
  const writeSteps = (sheet) => { sheet.writeTesting(); focusOn(testingKey(sheet), 'textarea'); };
  const draftSteps = (sheet) => { sheet.draftTesting(); focusOn(testingKey(sheet), '[data-stop]'); };

  const NoTesting = ({ sheet }) => html`<section class="tt-part is-empty" data-testing aria-label="Testing"><h3 class="tt-h">Testing<span class="spacer"></span>
      <button type="button" class="tt-quiet" aria-label="Write the testing steps" disabled=${sheet.saving.value} onClick=${() => writeSteps(sheet)}>Write</button>
      <${Arm} job="draft" quiet about="the testing steps" line=${STEPS_LINE} disabled=${sheet.saving.value} task=${() => draftSteps(sheet)} /></h3>
    <span class="muted small">Not in the description yet. It goes at the bottom.</span></section>`;

  // A description from a pasted email
  function Version({ sheet }) {
    const version = sheet.version.value;
    const head = useRef(null);
    useEffect(() => { if (document.activeElement === document.body) head.current?.querySelector('button')?.focus({ preventScroll: true }); }, [Boolean(version)]);
    if (!version) {
      return html`<section class="tt-version" data-version ref=${head}><div class="tt-who" role="status"><${Dot} busy=${true} /><b>Claude is reading the email…</b><span class="spacer"></span>
        <button type="button" class="button" key="stop" data-stop onClick=${() => sheet.stop('version')}>Stop</button></div></section>`;
    }
    const shown = version.sections.filter((section) => section.kind !== 'fold');
    const email = sheet.parts()[0];
    return html`<section class="tt-version" data-version ref=${head}><div class="tt-who"><${Dot} /><b>${version.email ? 'The email, as it is now' : 'Claude’s version'}</b><span class="spacer"></span>
        <button type="button" class="tt-quiet" key="look" onClick=${() => sheet.lookVersion(!version.email)}>${version.email ? 'Show Claude’s version' : 'Show the email'}</button>
        <button type="button" class="button" key="drop" data-drop onClick=${sheet.dropVersion}>Throw away</button>
        <button type="button" class="button primary" key="keep" data-keep onClick=${sheet.keepVersion}>Keep</button></div>
      ${version.email ? html`<${Markdown} sheet=${sheet} text=${email.body} />`
        : html`${shown.map((section) => html`<div key=${section.key}><h3 class="tt-h">${section.heading}</h3><${Markdown} sheet=${sheet} text=${section.body} /></div>`)}
          <p class="muted small">${version.missing ? `The testing steps are missing: ${version.missing} ` : ''}The whole email stays at the bottom of the description, folded.</p>`}</section>`;
  }

  // Above the sections: ✍️ for all of them at once
  function Whole({ sheet, page, parts }) {
    const off = sheet.saving.value;
    if (page.isEmail && parts.length === 1 && !parts[0].heading && !sheet.boxes.value[parts[0].key]) {
      return html`<div class="tt-whole"><span>This is a pasted email.</span><span class="spacer"></span><span class="tt-mail"><${Arm} job="draft" about="a clear description" disabled=${off} task=${() => sheet.draftVersion()}
        line="Writes a clear description from the email. The email stays at the bottom, folded." /><small class="muted">You read it before anything is saved.</small></span></div>`;
    }
    const busy = parts.some((part) => part.key in sheet.drafts.value || part.key in sheet.going.value);
    return html`<div class="tt-whole"><span class="spacer"></span>${busy || parts.filter((part) => part.kind !== 'fold').length < 2 ? null : html`<span class="muted">The whole description</span><${Arm} job="draft" about="the whole description" disabled=${off}
      task=${() => sheet.draftAll()} line="Writes every section again. Your text stays until you keep the new one." />`}</div>`;
  }

  function Description({ sheet, page, readOnly, finishing }) {
    const parts = sheet.parts();
    if (sheet.version.value || 'version' in sheet.going.value) return html`<${Version} sheet=${sheet} />`;
    const isEmail = page.isEmail && parts.length === 1 && !parts[0].heading;
    return html`${readOnly ? null : html`<${Whole} sheet=${sheet} page=${page} parts=${parts} />`}
      ${parts.map((part) => html`<${Part} key=${part.key} sheet=${sheet} part=${part} readOnly=${readOnly} isEmail=${isEmail} />`)}
      ${finishing || isEmail || parts.some((part) => part.kind === 'testing') ? null : html`<${NoTesting} sheet=${sheet} />`}`;
  }

  T.text = { Description, Markdown, writeSteps, draftSteps, STEPS_LINE, useFull };
})();
