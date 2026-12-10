// A job's log, drawn as it streams in: colours (ANSI), GitLab's sections folded like on GitLab (the runner's setup
// ones always closed) and its phases named plainly (GitLab's own title on hover), line numbers, the line where it went wrong marked with Ask Claude beside it, find, and following
// the end while you're at the bottom. Newer runners put `<time> <stream><O|E><+| >` before each line: '+' continues
// the line before, E is stderr. Each section's head says how it went (✓, or ✕ when the error is in it), how long it
// took (slow ones marked) and, folded, how many lines it holds. When a failed job's log has no error-looking line, the
// last line its script printed (where it stopped) is marked instead, so Ask Claude always sits at the failure.
// WB.jobLog.view(element, { failed, onAsk(line) }) → { add(text, done), reset(), find(term, step), jumpToError(), foldAll(closed),
// anyOpen(), sections(), lines(), text() }.

(() => {
  const STAMP = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) [0-9a-f]{2}([OE])([+ ])/;
  const MARK = /section_(start|end):(\d+):([\w.-]+?)(\[[^\]\r\n]*\])?(?=section_(?:start|end):|[^\w.\-[]|$)\r?(?:\x1b\[0K)?/g;
  const ANSI = /\x1b\[([0-9;?]*)([A-Za-z])/g;
  // The runner's phases in plain words; any other section keeps the title the job gave it.
  const PHASES = [
    [/^prepare_executor$/, 'Start the runner'], [/^prepare_script$/, 'Prepare the machine'], [/^get_sources$/, 'Fetch the code'],
    [/^resolve_secrets$/, 'Fetch secrets'], [/^restore_cache$/, 'Restore the cache'], [/^download_artifacts$/, 'Download artifacts'],
    [/^step_script$/, 'Your script'], [/^after_script$/, 'After script'], [/^archive_cache/, 'Save the cache'],
    [/^upload_artifacts/, 'Upload artifacts'], [/^cleanup_/, 'Clean up'],
  ];
  const SETUP = /^(prepare_executor|prepare_script|get_sources|restore_cache|download_artifacts|archive_cache|upload_artifacts|cleanup_|resolve_secrets)/;
  const ERROR = /(^|[\s:[(])(error|fatal|failed|failure|exception|panic|traceback|denied|not found|cannot|could not|unable to)\b|ERR!|✕|✖|\bFAIL\b|exit (code|status) [1-9]/i;
  const NOT_ERROR = /^(ERROR: )?Job failed|\b0 (failed|errors?|failures?)\b|--fail|Cleaning up|Uploading artifacts/i;
  // A line that says error outright beats one that only sounds wrong ("could not", "denied"); a warning is neither.
  const STRONG = /(^|[\s:[(])(error|fatal|exception|panic|traceback)\b|ERR!|✕|✖|\bFAIL\b/i;
  const WARNING = /\bwarn(ing)?\b/i;
  const COLOURS_ONLY = /^(\x1b\[[0-9;]*m)+\r?$/;

  // The text of a line, in plain words (what find and Ask Claude use) and as coloured parts ({ text, style: [class] }).
  function colour(text) {
    const parts = [];
    let plain = '';
    let style = [];
    let last = 0;
    const chunk = (part) => {
      if (!part) return;
      plain += part;
      parts.push({ text: part, style });
    };
    for (const match of text.matchAll(ANSI)) {
      chunk(text.slice(last, match.index));
      last = match.index + match[0].length;
      if (match[2] === 'm') style = nextStyle(style, match[1]);
    }
    chunk(text.slice(last));
    return { parts, plain };
  }

  // An element with a class and children (elements or text); the log is built from these, never from HTML.
  function el(tag, className, ...children) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.append(...children.filter((child) => child != null));
    return element;
  }

  // A line's coloured parts as nodes.
  const coloured = (parts) => parts.map((part) => (part.style.length ? el('span', part.style.join(' '), part.text) : document.createTextNode(part.text)));

  function svg(className, path) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('class', className);
    icon.setAttribute('aria-hidden', 'true');
    if (path.startsWith('#')) {
      const use = document.createElementNS(ns, 'use');
      use.setAttribute('href', path);
      icon.append(use);
    } else {
      icon.setAttribute('viewBox', '0 0 16 16');
      const line = document.createElementNS(ns, 'path');
      line.setAttribute('d', path);
      icon.append(line);
    }
    return icon;
  }

  function nextStyle(style, codes) {
    const next = new Set(style);
    const list = (codes || '0').split(';').map(Number);
    for (let i = 0; i < list.length; i += 1) {
      const code = list[i];
      if (code === 0) next.clear();
      else if (code === 1) next.add('jl-b');
      else if (code === 3) next.add('jl-i');
      else if (code === 4) next.add('jl-u');
      else if (code === 22) next.delete('jl-b');
      else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97) || code === 39) {
        [...next].filter((c) => c.startsWith('jl-fg')).forEach((c) => next.delete(c));
        if (code !== 39) next.add(`jl-fg${code}`);
      } else if ((code >= 40 && code <= 47) || code === 49) {
        [...next].filter((c) => c.startsWith('jl-bg')).forEach((c) => next.delete(c));
        if (code !== 49) next.add(`jl-bg${code}`);
      } else if (code === 38 || code === 48) {
        i += list[i + 1] === 5 ? 2 : 4;
      }
    }
    return [...next];
  }

  // What's left of a line once the terminal is done with it: the last part a carriage return didn't wipe.
  const settle = (text) => text.split('\r').map((part) => part.replace(/\x1b\[0?K/g, '')).reverse().find((part) => part.trim()) || '';

  // One logical line → its marks (sections starting or ending) and what's shown.
  function parseLine(raw) {
    const marks = [];
    const rest = raw.replace(MARK, (whole, kind, at, name, options) => {
      marks.push({ kind, at: Number(at), name: name.trim(), collapsed: /collapsed=true/.test(options || '') });
      return '';
    });
    return { marks, ...colour(settle(rest)) };
  }

  const fmtSeconds = (seconds) => (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`);
  const SLOW_SECONDS = 30;

  function view(element, { failed, onAsk }) {
    const state = { pending: null, number: 0, stack: [], sections: [], errorRow: null, errorSection: null, weakRow: null, weakSection: null, lastRow: null, done: false, found: [], foundAt: -1 };
    element.classList.add('jl');
    const root = el('div', 'jl-lines');
    element.replaceChildren(root);
    const target = () => state.stack[state.stack.length - 1]?.body || root;
    const atBottom = () => element.scrollHeight - element.scrollTop - element.clientHeight < 40;

    function startSection(mark, title) {
      const closed = mark.collapsed || SETUP.test(mark.name);
      state.number += 1;
      const depth = state.stack.length;
      const phase = PHASES.find(([name]) => name.test(mark.name));
      const original = title.plain.trim() || mark.name;
      const shown = phase ? [phase[1]] : title.parts.length ? coloured(title.parts) : [mark.name];
      const name = el('span', 'jl-title', ...shown);
      if (phase) name.title = original;
      const head = el('div', 'jl-row jl-head', el('span', 'jl-n', String(state.number)),
        el('span', 'jl-text', svg('jl-caret', 'M6 4l4 4-4 4'), el('span', 'jl-sec'), name, el('span', 'jl-count')), el('span', 'jl-time'));
      head.dataset.jlToggle = '';
      head.dataset.plain = original;
      head.style.setProperty('--d', depth);
      const body = el('div', 'jl-body');
      body.style.setProperty('--d', depth + 1);
      const section = el('div', `jl-section${closed ? ' closed' : ''}`, head, body);
      target().append(section);
      const entry = { name: mark.name, at: mark.at, element: section, body };
      state.stack.push(entry);
      state.sections.push(entry);
    }

    function endSection(mark) {
      const index = state.stack.map((s) => s.name).lastIndexOf(mark.name);
      if (index < 0) return;
      const entry = state.stack[index];
      const seconds = Math.max(0, mark.at - entry.at);
      const time = entry.element.querySelector('.jl-time');
      time.textContent = fmtSeconds(seconds);
      time.classList.toggle('jl-slow', seconds >= SLOW_SECONDS);
      const sign = entry.element.querySelector('.jl-sec');
      if (!sign.textContent) {
        sign.className = 'jl-sec jl-sec-ok';
        sign.textContent = '✓';
      }
      const count = entry.body.querySelectorAll('.jl-row').length;
      entry.element.querySelector('.jl-count').textContent = count ? `${count.toLocaleString()} line${count === 1 ? '' : 's'}` : '';
      state.stack.length = index;
    }

    function addRow(line, stderr) {
      state.number += 1;
      const row = el('div', `jl-row${stderr ? ' jl-err' : ''}${line.plain.startsWith('$ ') ? ' jl-cmd' : ''}`,
        el('span', 'jl-n', String(state.number)), el('span', 'jl-text', ...(line.parts.length ? coloured(line.parts) : [' '])));
      row.dataset.plain = line.plain;
      target().append(row);
      const section = state.stack[state.stack.length - 1]?.name || '';
      if (failed && !SETUP.test(section) && line.plain.trim() && !NOT_ERROR.test(line.plain.trim())) state.lastRow = row;
      const plain = line.plain.trim();
      if (!failed || SETUP.test(section) || !ERROR.test(plain) || NOT_ERROR.test(plain) || (WARNING.test(plain) && !/\berror\b/i.test(plain))) return;
      const kind = STRONG.test(plain) ? 'error' : 'weak';
      if (state[`${kind}Section`] !== section || !state[`${kind}Row`]) {
        state[`${kind}Row`] = row;
        state[`${kind}Section`] = section;
      }
    }

    function flush(logical) {
      if (!logical) return;
      const line = parseLine(logical.text);
      let titled = false;
      for (const mark of line.marks) {
        if (mark.kind === 'start') {
          startSection(mark, line);
          titled = true;
        } else {
          endSection(mark);
        }
      }
      // A line that only resets the colours (how runners end a log) shows nothing.
      const bare = !line.plain.trim() && COLOURS_ONLY.test(logical.text);
      if (!titled && !bare && (line.plain.trim() || !line.marks.length)) addRow(line, logical.stderr);
    }

    // Only the last section with an error-looking line counts, at its first such line: earlier noise is often harmless.
    // Without one, once the whole log is in, the line where the script stopped.
    const failureRow = () => state.errorRow || state.weakRow || (state.done ? state.lastRow : null);

    function markError() {
      element.querySelectorAll('.jl-error').forEach((row) => {
        row.classList.remove('jl-error');
        row.querySelector('.jl-ask')?.remove();
      });
      const row = failureRow();
      if (!row || !onAsk) return;
      const words = row === state.errorRow || row === state.weakRow ? ['Ask Claude about this error', 'Send Claude this line and the 40 before it']
        : ['Ask Claude why it stopped here', 'No error line was found: this is the last thing the script printed. Sends Claude it and the 40 lines before'];
      row.classList.add('jl-error');
      const ask = el('button', 'jl-ask', svg('icon', '#i-sparkle'));
      ask.dataset.jlAsk = '';
      ask.title = `${words[0]}: ${words[1]}`;
      ask.setAttribute('aria-label', words[0]);
      row.append(ask);
      let parent = row.parentElement.closest('.jl-section');
      while (parent) {
        parent.classList.remove('closed');
        const sign = parent.querySelector(':scope > .jl-head .jl-sec');
        sign.className = 'jl-sec jl-sec-bad';
        sign.textContent = '✕';
        parent = parent.parentElement.closest('.jl-section');
      }
    }

    function add(text, done) {
      const follow = atBottom();
      // A line without its newline yet waits for the next part.
      const lines = ((state.held || '') + text).split('\n');
      state.held = lines.pop();
      if (done && state.held) lines.push(state.held);
      if (done) state.held = '';
      for (const rawLine of lines) {
        // Some traces come with a marker's closing \r turned into a line break: its leftover erase code is no line.
        if (/^\x1b\[0?K$/.test(rawLine)) continue;
        const stamp = rawLine.match(STAMP);
        const body = stamp ? rawLine.slice(stamp[0].length) : rawLine;
        if (stamp && stamp[3] === '+' && state.pending) {
          state.pending.text += body;
        } else {
          flush(state.pending);
          state.pending = { text: body, stderr: stamp?.[2] === 'E' };
        }
      }
      if (done) {
        flush(state.pending);
        state.pending = null;
        state.done = true;
      }
      markError();
      if (follow) element.scrollTop = element.scrollHeight;
    }

    function reset() {
      Object.assign(state, { pending: null, held: '', number: 0, stack: [], sections: [], errorRow: null, errorSection: null, weakRow: null, weakSection: null, lastRow: null, done: false, found: [], foundAt: -1 });
      root.replaceChildren();
    }

    function reveal(row) {
      let parent = row.closest('.jl-section');
      while (parent) {
        parent.classList.remove('closed');
        parent = parent.parentElement.closest('.jl-section');
      }
      row.scrollIntoView({ block: 'center' });
    }

    // Each Enter goes to the next line with the words (step -1: the one before); answers "n of m".
    function find(term, step = 1) {
      const wanted = term.trim().toLowerCase();
      element.querySelectorAll('.jl-found').forEach((row) => row.classList.remove('jl-found', 'jl-here'));
      if (!wanted) {
        state.found = [];
        return '';
      }
      if (state.term !== wanted) {
        state.term = wanted;
        state.foundAt = -1;
      }
      state.found = [...element.querySelectorAll('.jl-row')].filter((row) => (row.dataset.plain || row.textContent).toLowerCase().includes(wanted));
      state.found.forEach((row) => row.classList.add('jl-found'));
      if (!state.found.length) return 'No match';
      const count = state.found.length;
      state.foundAt = state.foundAt < 0 ? (step > 0 ? 0 : count - 1) : (state.foundAt + step + count) % count;
      state.found[state.foundAt].classList.add('jl-here');
      reveal(state.found[state.foundAt]);
      return `${state.foundAt + 1} of ${state.found.length}`;
    }

    function jumpToError() {
      const row = failureRow();
      if (row) reveal(row);
      return Boolean(row);
    }

    element.addEventListener('click', (event) => {
      if (event.target.closest('[data-jl-ask]')) {
        onAsk?.(failureRow().dataset.plain, event.target.closest('[data-jl-ask]'));
        return;
      }
      const head = event.target.closest('[data-jl-toggle]');
      if (head) head.parentElement.classList.toggle('closed');
    });

    const text = () => [...element.querySelectorAll('.jl-row')].map((row) => row.dataset.plain ?? row.querySelector('.jl-text').textContent).join('\n');

    // Every section folded (closed true) or open; the failing line stays in sight either way.
    function foldAll(closed) {
      state.sections.forEach((entry) => entry.element.classList.toggle('closed', closed));
      if (closed) markError();
    }
    const anyOpen = () => state.sections.some((entry) => !entry.element.classList.contains('closed'));

    return {
      add, reset, find, jumpToError, text, foldAll, anyOpen, lines: () => state.number, sections: () => state.sections.length,
      hasError: () => Boolean(failureRow()), errorText: () => failureRow()?.dataset.plain || '',
    };
  }

  WB.jobLog = { view, parseLine, settle };
})();
