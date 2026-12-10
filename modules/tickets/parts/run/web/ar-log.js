// The run's log drawn from its blocks (ar-parse.js) the way VS Code's debug console shows it: the page's own background,
// each line in the colour the app gave it (made dark or light enough to read on this theme, as VS Code's minimum
// contrast does). A logger's box loses its frame: its [kind] and message on one line, the time quietly on the right and the lines under it, in
// its colour, held together by a thin rule. An Android tag shows once for its lines, a stack trace shows its first
// frames with the rest folded, Flutter's exception report is red, and flutter pub's long package list is one folded line.
// URLs, GUIDs and file locations are marked: a click copies one (⌘-click opens a URL). Each entry has a copy button
// (an error also a sparkle that asks Claude why it happens, in the ticket's chat),
// and a right-click offers what it holds (menu(event, block), from ar-drawer.js).
// A.LogBlocks({ blocks: [{ block, index }], menu, run (its id, for asking) }), A.tokensOf(text), A.copyText(text, what).

(() => {
  const { html, useState, signal } = WB.ui;
  const A = WB.appRun;
  const FRAMES_SHOWN = 3;
  const ASYNC = '<asynchronous suspension>';
  const LIBRARY = /\((dart:|package:flutter\/)|^at (android\.|androidx\.|java\.|javax\.|kotlin\.|com\.android\.|dalvik\.)/;
  const KEY = /^([A-Z][\w ]{0,24}):(\s.*)$/;
  const TOKEN = /(https?:\/\/[^\s'"<>`]+[^\s'"<>`.,;:)\]}])|\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b|((?:package:|\blib\/|\btest\/)[\w./-]+\.dart(?::\d+(?::\d+)?)?)/gi;
  const KINDS = ['url', 'guid', 'file'];
  const MIN_CONTRAST = 4.5;

  // The theme, so colours are made readable against the right background.
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  const dark = signal(scheme.matches);
  scheme.addEventListener('change', (event) => { dark.value = event.matches; });

  const known = new Map();
  const channels = (colour) => (colour.startsWith('#') ? [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) : colour.match(/\d+/g).map(Number));
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };

  // The colour moved toward black (light theme) or white (dark) until it reads well on the page.
  function readable(colour) {
    const night = dark.value;
    const key = `${night}${colour}`;
    if (known.has(key)) return known.get(key);
    const ground = night ? [13, 17, 23] : [255, 255, 255];
    const toward = night ? [255, 255, 255] : [0, 0, 0];
    let rgb = channels(colour);
    for (let step = 0; step < 12 && contrast(rgb, ground) < MIN_CONTRAST; step += 1) rgb = rgb.map((c, i) => Math.round(c + (toward[i] - c) * 0.15));
    const out = `rgb(${rgb.join(',')})`;
    known.set(key, out);
    return out;
  }

  function css(style) {
    const out = {};
    if (style.fg) out.color = readable(style.fg);
    if (style.bg) out.background = `color-mix(in srgb, ${style.bg} 28%, transparent)`;
    if (style.b) out.fontWeight = 700;
    if (style.dim) out.opacity = 0.7;
    if (style.i) out.fontStyle = 'italic';
    if (style.u) out.textDecoration = 'underline';
    return out;
  }

  // Every URL, GUID and file location in the text, in order, each once.
  function tokensOf(text) {
    const found = [];
    for (const match of text.matchAll(TOKEN)) {
      const kind = KINDS[[1, 2, 3].find((i) => match[i]) - 1];
      if (!found.some((token) => token.text === match[0])) found.push({ kind, text: match[0] });
    }
    return found;
  }

  // Text with its tokens marked.
  function Marked({ text }) {
    const out = [];
    let last = 0;
    for (const match of text.matchAll(TOKEN)) {
      if (match.index > last) out.push(text.slice(last, match.index));
      const kind = KINDS[[1, 2, 3].find((i) => match[i]) - 1];
      out.push(html`<span class=${`arl-token arl-tk-${kind}`} data-copy=${match[0]} data-kind=${kind}
        title=${kind === 'url' ? 'Click to copy · ⌘-click to open' : 'Click to copy'}>${match[0]}</span>`);
      last = match.index + match[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  function Spans({ spans }) {
    return spans.map((span) => (Object.keys(span.style).length
      ? html`<span style=${css(span.style)}><${Marked} text=${span.text} /></span>` : html`<${Marked} text=${span.text} />`));
  }

  // A line under a box's title: in the box's colour, a leading "Key:" a little quieter; other colours are kept.
  function CardLine({ line, tone }) {
    const oneTone = line.spans.every((span) => !span.style.fg || span.style.fg === tone);
    if (!oneTone) return html`<div class="arl-line"><${Spans} spans=${line.spans} /></div>`;
    const key = line.plain.match(KEY);
    return html`<div class="arl-line">${key ? html`<span class="arl-key">${key[1]}:</span><${Marked} text=${key[2]} />` : html`<${Marked} text=${line.plain} />`}</div>`;
  }

  // Frames in a row, the first few shown; "N more frames" opens the rest.
  function Stack({ frames }) {
    const [open, setOpen] = useState(false);
    const real = frames.filter((frame) => frame !== ASYNC);
    const shown = open ? frames : real.slice(0, FRAMES_SHOWN);
    const hidden = real.length - FRAMES_SHOWN;
    return html`<div class="arl-stack">
      ${shown.map((frame) => html`<${Frame} frame=${frame} />`)}
      ${hidden > 0 ? html`<button type="button" class="arl-more" onClick=${() => setOpen(!open)}>
        ${open ? 'Fewer frames' : `${hidden} more frame${hidden === 1 ? '' : 's'}`}</button>` : null}
    </div>`;
  }

  function Frame({ frame }) {
    if (frame === ASYNC) return html`<div class="arl-frame arl-async">async gap</div>`;
    const cut = frame.lastIndexOf('(');
    const name = cut > 0 ? frame.slice(0, cut) : frame;
    const where = cut > 0 ? frame.slice(cut) : '';
    return html`<div class=${`arl-frame${LIBRARY.test(frame) ? ' arl-lib' : ''}`}>${name}<span class="arl-where"><${Marked} text=${where} /></span></div>`;
  }

  // A block's lines, consecutive frames joined into one Stack.
  function Items({ items, tone, card }) {
    const out = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.frame != null) {
        const frames = [];
        while (i < items.length && items[i].frame != null) frames.push(items[i++].frame);
        i -= 1;
        out.push(html`<${Stack} key=${`s${i}`} frames=${frames} />`);
      } else if (item.divider) {
        out.push(html`<hr key=${i} class="arl-divider" />`);
      } else {
        out.push(card ? html`<${CardLine} key=${i} line=${item} tone=${tone} />`
          : html`<div key=${i} class="arl-line"><${Spans} spans=${item.spans} /></div>`);
      }
    }
    return out;
  }

  function Box({ block }) {
    const title = block.title || { kind: '', time: '', spans: [], plain: '' };
    const style = block.tone ? { '--arl-tone': readable(block.tone) } : null;
    return html`<div class=${`arl-box${block.items.length ? '' : ' arl-flat'}`} style=${style}>
      <div class="arl-box-head">
        ${title.kind ? html`<span class="arl-kind">[${title.kind}]</span>` : null}
        <span class="arl-msg"><${Marked} text=${title.plain} /></span>
        ${title.time ? html`<span class="arl-time">${title.time}</span>` : null}
      </div>
      ${block.items.length ? html`<div class="arl-box-body"><${Items} items=${block.items} tone=${block.tone} card /></div>` : null}
    </div>`;
  }

  function Crash({ block }) {
    return html`<div class="arl-box arl-crash">
      <div class="arl-box-head"><span class="arl-kind">[Flutter]</span><span class="arl-msg">${sentence(block.title)}</span></div>
      <div class="arl-box-body"><${Items} items=${block.items} card /></div>
    </div>`;
  }

  // "EXCEPTION CAUGHT BY WIDGETS LIBRARY" → "Exception caught by widgets library".
  const sentence = (text) => (text === text.toUpperCase() ? text.charAt(0) + text.slice(1).toLowerCase() : text);

  function Group({ block }) {
    return html`<div class=${`arl-group arl-lv-${block.level}`}>
      <span class="arl-tag" title=${`${block.level}/${block.tag}`}><b>${block.level}</b>${block.tag}</span>
      <div class="arl-group-body"><${Items} items=${block.items} /></div>
    </div>`;
  }

  function Packages({ block }) {
    const [open, setOpen] = useState(false);
    const count = block.items.length;
    return html`<div class="arl-packages">
      <button type="button" class="arl-more" aria-expanded=${open ? 'true' : 'false'} onClick=${() => setOpen(!open)}>
        ${open ? 'Hide' : 'Show'} the ${count} package${count === 1 ? '' : 's'} with newer versions</button>
      ${open ? html`<div class="arl-package-list">${block.items.map((line) => html`<div>${line.plain.trim()}</div>`)}</div>` : null}
    </div>`;
  }

  function Line({ block }) {
    const line = block.items[0];
    const kind = line.plain.startsWith('$ ') ? ' arl-cmd' : line.plain.startsWith('✓') ? ' arl-ok' : line.plain.startsWith('▶ ') ? ' arl-task' : '';
    return html`<div class=${`arl-row arl-from-${block.from}${block.level ? ` arl-lv-${block.level}` : ''}${kind}`}>
      <${Spans} spans=${line.spans} /></div>`;
  }

  const PARTS = { box: Box, crash: Crash, group: Group, packages: Packages, line: Line };

  function copyText(text, what) {
    navigator.clipboard.writeText(text).then(() => WB.toast(`Copied ${what}.`), () => WB.toast("Couldn't copy to the clipboard.", 'error'));
  }

  // One entry: its part, a copy button on hover, and its own menu on right-click.
  function Entry({ block, menu, run }) {
    const Part = PARTS[block.kind];
    return html`<div class=${`arl-entry arl-k-${block.kind}${block.error ? ' arl-error' : ''}`} onContextMenu=${(event) => menu(event, block)}>
      <${Part} block=${block} />
      <span class="arl-tools">
        ${block.error ? html`<button type="button" class="arl-ask" title="Ask Claude why this happens (in the ticket's chat)"
          aria-label="Ask Claude about this error" onClick=${ask(block, run)}><${WB.ui.Icon} name="sparkle" /></button>` : null}
        <button type="button" class="arl-copy" title="Copy this entry" aria-label="Copy this entry"
          onClick=${() => copyText(block.text, 'the entry')}><${WB.ui.Icon} name="copy" /></button>
      </span>
    </div>`;
  }

  // Sends the entry to the run's ticket's chat.
  const ask = (block, run) => (event) => WB.act(event.currentTarget, () => A.ask(block.text, run));

  function LogBlocks({ blocks, menu, run }) {
    return blocks.map(({ block, index }) => html`<${Entry} key=${index} block=${block} menu=${menu} run=${run} />`);
  }

  // A click on a marked URL, GUID or file location copies it (unless you were selecting text); ⌘-click opens a URL.
  function onTokenClick(event) {
    const token = event.target.closest('.arl-token');
    if (!token || String(window.getSelection())) return;
    if (token.dataset.kind === 'url' && (event.metaKey || event.ctrlKey)) {
      window.open(token.dataset.copy, '_blank', 'noopener');
      return;
    }
    copyText(token.dataset.copy, { url: 'the URL', guid: 'the GUID', file: 'the file location' }[token.dataset.kind]);
  }

  Object.assign(A, { LogBlocks, tokensOf, copyText, onTokenClick });
})();
