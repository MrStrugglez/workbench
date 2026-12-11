// The merge request's title and description: read, in boxes (yours or Claude's draft), or beside what someone else made of them; and the form
// for a ticket that has a branch and no merge request yet.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useState, Arm, GitLabLink, Html, Icon, PublicButton } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const W = M.words;
  const DRAFTS = 'Reads the changes and writes a title and a description in the boxes. Nobody sees them until you press the purple button.';
  const focusOn = (what) => requestAnimationFrame(() => document.querySelector(`.mq [data-mr="${what}"]`)?.focus());
  // The focus was on something that went away, or a second press fell on what's behind it.
  const isAdrift = () => document.activeElement === document.body || document.activeElement.matches('.tf-screen');
  // A public button that takes the place of another, or comes in under the pointer, waits this long: a double press mustn't reach it.
  const ARMED_MS = 600;
  // Whether what's shown for `what` has been there long enough to be pressed.
  function useArmed(what) {
    const [armed, setArmed] = useState(null);
    useEffect(() => {
      const timer = setTimeout(() => setArmed(what), ARMED_MS);
      return () => clearTimeout(timer);
    }, [what]);
    return armed === what;
  }
  const PILLS = { opened: ['Open', 'mr-merge'], merged: ['Merged', 'mr-merge'], closed: ['Closed', 'x'], locked: ['Merging', 'mr-merge'] };

  function Title({ page }) {
    const [name, icon] = page.draft && page.state === 'opened' ? ['Draft', 'mr-merge'] : PILLS[page.state] || PILLS.opened;
    const copy = () => navigator.clipboard.writeText(page.sourceBranch).then(() => WB.toast('Branch name copied'), () => WB.toast('It couldn’t be copied', 'error'));
    return html`<header class="mq-header"><div class="mq-name"><h1>${page.title}</h1><${GitLabLink} href=${page.webUrl} name=${`!${page.iid}`} /></div>
      <div class="mq-by"><span class=${`mq-pill is-${page.draft && page.state === 'opened' ? 'draft' : page.state}`}><${Icon} name=${icon} />${name}</span><b>${page.author}</b>
        <code class="mq-branch" title=${page.sourceBranch}>${page.sourceBranch}</code><span aria-label="into">→</span><code>${page.targetBranch}</code>
        <button type="button" class="tt-quiet" title="Copy the branch’s name" aria-label="Copy the branch’s name" onClick=${copy}><${Icon} name="copy" /></button></div></header>`;
  }

  // As GitLab draws it. One that's drawn long folds, so what blocks the merge stays in sight.
  function Drawn({ page }) {
    const [whole, setWhole] = useState(false);
    const [isLong, setLong] = useState(false);
    const box = useRef(null);
    const drawn = page.html ?? WB.markdown(page.description);
    useLayoutEffect(() => {
      const text = box.current.firstElementChild;
      if (!text) return undefined;
      text.querySelectorAll('img[data-src]').forEach((image) => { image.src = image.dataset.src; });
      text.querySelectorAll('a[href]:not([href^="#"])').forEach((link) => Object.assign(link, { target: '_blank', rel: 'noopener' }));
      const measure = () => { if (text.offsetHeight) setLong(W.folds(text.offsetHeight / parseFloat(getComputedStyle(text).lineHeight))); };
      const watcher = new ResizeObserver(measure);
      watcher.observe(text);
      measure();
      return () => watcher.disconnect();
    }, [drawn]);
    if (!page.description.trim()) return html`<div ref=${box} class="muted">No description.</div>`;
    const count = W.lines(page.description);
    return html`<div ref=${box} class=${`mq-drawn${isLong && !whole ? ' is-folded' : ''}`} style=${{ '--lines': W.FOLD_TO }} inert=${isLong && !whole}><${Html} class="markdown tt-md" html=${drawn} /></div>
      ${isLong ? html`<button type="button" class="link-button" aria-expanded=${whole ? 'true' : 'false'} data-mr="fold" onClick=${() => setWhole(!whole)}>${whole ? 'Show less' : W.folds(count) ? `Show all ${count} lines` : 'Show all of it'}</button>` : null}`;
  }

  function Boxes({ sheet, form }) {
    const input = useRef(null);
    const busy = Boolean(sheet.doing.value.text || sheet.doing.value.make);
    T.text.useFull(input, form.description);
    return html`<label class="mq-label">Title<input class="form-control" data-mr="title" readonly=${busy} value=${form.title} onInput=${(event) => sheet.write('title', event.currentTarget.value)} /></label>
      <label class="mq-label">Description<textarea class="form-control" data-mr="description" ref=${input} readonly=${busy} value=${form.description} onInput=${(event) => sheet.write('description', event.currentTarget.value)}></textarea></label>`;
  }

  const Reading = ({ sheet }) => html`<div class="mq-form is-claude"><div class="mq-who" role="status"><${T.GloopDot} /><b>Claude is reading the changes…</b><span class="spacer"></span>
    <button type="button" class="button" data-mr="stop" onClick=${() => { sheet.stopDraft(); focusOn('draft'); }}>Stop</button></div></div>`;
  const Whose = () => html`<div class="mq-who"><span><b>Claude’s draft.</b> Change what you like. Nobody sees it until you press the purple button.</span></div>`;
  const Trouble = ({ words }) => (words ? html`<div class="error-text small" role="alert">${words}</div>` : null);
  const Now = ({ text, open }) => html`<details class="mq-now" open=${open}><summary>What GitLab has now</summary><b>${text.title}</b><pre>${text.description || 'No description.'}</pre></details>`;

  function Clash({ sheet, form }) {
    return html`<div class="mq-clash" role="alert"><p>Someone changed the text on GitLab since you started. Nothing was saved, and yours is still in the boxes.</p><${Now} text=${form.clash} open />
      <div class="mq-do"><button type="button" class="button" data-mr="mine" onClick=${() => { sheet.useMine(); focusOn('title'); }}>Keep mine, to save over it</button><button type="button" class="button" onClick=${() => { sheet.useTheirs(); focusOn('edit'); }}>Use GitLab’s</button></div></div>`;
  }

  function Editing({ sheet, form, page }) {
    const off = sheet.unreached.value || Boolean(form.clash) || !form.title.trim();
    const save = async () => { if (await sheet.saveText() && T.selectedKey.peek() === sheet.key) focusOn('edit'); };
    const cancel = () => { sheet.cancelText(); focusOn(sheet.form.peek() ? 'title' : 'edit'); };
    return html`<div class=${`mq-form${form.claude ? ' is-claude' : ''}`}>${form.claude ? html`<${Whose} />` : null}<${Boxes} sheet=${sheet} form=${form} />
      ${form.clash ? html`<${Clash} sheet=${sheet} form=${form} />` : form.claude ? html`<${Now} text=${{ title: page.title, description: page.description }} />` : null}
      <div class="mq-do"><${PublicButton} class="is-outlined" task=${save} act=${`mr text ${sheet.key}`} busy="Saving…" disabled=${off} data-mr="save">Save to GitLab<//>
        <button type="button" class="button" disabled=${sheet.doing.value.text} data-mr="cancel" onClick=${cancel}>${form.claude ? 'Throw away' : 'Cancel'}</button>
        ${form.claude || !page.commits ? null : html`<${Arm} job="draft" about="the title and description" line=${DRAFTS} disabled=${Boolean(sheet.doing.value.text)} task=${sheet.draft} data-mr="draft" />`}</div>
      <${Trouble} words=${sheet.trouble.value.text} /></div>`;
  }

  function Description({ sheet, page }) {
    const form = sheet.form.value;
    if (sheet.drafting.value) return html`<${Reading} sheet=${sheet} />`;
    if (form && page.state === 'opened') return html`<${Editing} sheet=${sheet} form=${form} page=${page} />`;
    const edit = () => { sheet.edit(); focusOn('title'); };
    return html`<section class="mq-text"><div class="mq-h"><h2>Description</h2><span class="spacer"></span>${page.state === 'opened' ? html`
        <button type="button" class="tt-quiet" data-mr="edit" onClick=${edit}>Edit</button>${page.commits ? html`<${Arm} job="draft" quiet about="the title and description" line=${DRAFTS} task=${sheet.draft} data-mr="draft" />` : null}` : null}</div>
      <${Drawn} key=${page.description} page=${page} /></section>`;
  }

  // A branch without a merge request
  function New({ sheet, page }) {
    const form = sheet.form.value || { title: page.title, description: page.description };
    const why = W.notMade(page, form.title);
    const made = sheet.made.value;
    return html`<div class="mq-new">${page.closed ? html`<p class="mq-closed">!${page.closed.iid} was closed without merging <${GitLabLink} href=${page.closed.webUrl} name=${`!${page.closed.iid}`} /></p>` : null}
      <h1>No merge request yet</h1><p>Make one from <code>${page.branch}</code> into <code>${page.target}</code></p>
      ${sheet.drafting.value ? html`<${Reading} sheet=${sheet} />` : html`<div class=${`mq-form${form.claude ? ' is-claude' : ''}`}>${form.claude ? html`<${Whose} />` : null}<${Boxes} sheet=${sheet} form=${form} />
        <div class="mq-do"><${PublicButton} task=${sheet.make} act=${`mr make ${sheet.key}`} busy="Creating…" disabled=${sheet.unreached.value || Boolean(why)} data-mr="make">${made ? 'Try again' : W.makes(page)}<//>
          ${form.claude ? html`<button type="button" class="button" onClick=${() => sheet.cancelText()}>Throw away</button>`
            : page.commits ? html`<${Arm} job="draft" about="the title and description" line=${DRAFTS} disabled=${Boolean(sheet.doing.value.make)} task=${sheet.draft} data-mr="draft" />` : null}</div>
        ${why ? html`<p class="mq-warns">${why} ${(page.toPull || !page.commits) && T.frame.can('git') ? html`<button type="button" class="link-button" onClick=${() => T.frame.show('git')}>Open Git</button>` : null}</p>` : null}
        <${Trouble} words=${sheet.trouble.value.make} /></div>`}
      <p class="muted">${page.files ? `Your ${W.plural(page.files, 'uncommitted file')} won’t be in it. ` : ''}Nobody is asked to review it until you assign someone.</p></div>`;
  }

  function NoBranch({ ticket, close, page }) {
    const start = () => { close(); WB.openChat({ key: WB.ticketKey(ticket) }); };
    return html`<div class="mq-new is-empty">${page.closed ? html`<p class="mq-closed">!${page.closed.iid} was closed without merging <${GitLabLink} href=${page.closed.webUrl} name=${`!${page.closed.iid}`} /></p>` : null}
      <h1>No merge request yet</h1><p>Starting the ticket makes its branch and its merge request.</p><button type="button" class="button primary" onClick=${start}>Go to the ways to start</button></div>`;
  }

  Object.assign(M, { Title, Description, New, NoBranch, focusOn, isAdrift, useArmed, ARMED_MS });
})();
