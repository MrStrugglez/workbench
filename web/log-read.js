// A run's log as entries to draw (log-view.js), the way VS Code's debug console reads it, for every log at the side (the app's, a task's):
// colours kept (ANSI, 256-colour and true colour too), Android's `I/tag (pid): ` and iOS's `flutter: ` taken off the front of each line, and
// lines that belong together joined into one entry (docs/ticket-revamp/specs/run.md, rules 51 to 54):
//   box      a logger's box (┌ │ ├ └, as talker and logger draw them) without its frame: a title (its [kind], time and
//            message) and the lines under it
//   crash    Flutter's own ══╡ EXCEPTION CAUGHT BY … ╞══ report
//   group    lines in a row from one Android tag and level (a native stack trace, an E/flutter unhandled exception)
//   pubList  flutter pub's list of packages with newer versions
//   dotnet   .NET's `info: Category[14]` and the lines under it that start with six spaces
//   line     anything else
// Each line is { spans: [{ text, style }], plain }; an entry also has from (tool, app or device), level (E W I D V or ''),
// text (what the filter and Copy use), error, and quiet (Android's own debug and info lines, shown only when asked for).
// Stack frames are { frame } items, folded when drawn.
// WB.logRead(text) → entries.

(() => {
  const ESCAPE = /\x1b\[([0-9;?]*)([A-Za-z])/g;
  const LOGCAT = /^([VDIWEF])\/(.+?)\s*\(\s*\d+\):\s?(.*)$/;
  const IOS = /^flutter: (.*)$/;
  const FRAME = /^(#\d+\s+\S.*|<asynchronous suspension>|\s*at \S.*|\s*\.\.\. \d+ more)$/;
  const STACK_LABEL = /^(StackTrace|Stack trace|Stack):\s*(#0\s.*)$/i;
  const CRASH_START = /^═+╡\s*(.*?)\s*╞═*$/;
  const CRASH_END = /^═{8,}$/;
  const PACKAGE = /^ {2}\S+ \S+ \(\S+ available\)$/;
  const DOTNET = /^(info|warn|fail|crit|dbug|trce): (\S.*)$/;
  const DOTNET_LEVEL = { info: 'I', warn: 'W', fail: 'E', crit: 'E', dbug: 'D', trce: 'D' };
  const QUIET = ['D', 'V', 'I'];
  const TOOL_ERROR = /(^|\s)(error|fatal)\b|FAILURE|Exception\b|\bfailed\b|^Gradle task .* failed/i;
  const TOOL_WARNING = /\bwarning\b/i;
  const NOT_ERROR = /\b0 (errors?|failures?)\b/i;
  const RED = ['1', '9', '160', '196', '197', '203', '#ff7b72', '#ffa198'];
  // The 16 standard colours, as a dark terminal (GitHub's) shows them; past 16, xterm's 256.
  const BASE = ['#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4',
    '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc'];
  const CUBE = [0, 95, 135, 175, 215, 255];

  function xterm(n) {
    if (n < 16) return BASE[n];
    if (n >= 232) {
      const grey = 8 + (n - 232) * 10;
      return `rgb(${grey},${grey},${grey})`;
    }
    const i = n - 16;
    return `rgb(${CUBE[Math.floor(i / 36)]},${CUBE[Math.floor(i / 6) % 6]},${CUBE[i % 6]})`;
  }

  // Reads one SGR code list into the style ({ fg, bg, b, dim, i, u }); answers the new style.
  function nextStyle(style, codes) {
    const next = { ...style };
    const list = (codes || '0').split(';').map(Number);
    for (let i = 0; i < list.length; i += 1) {
      const code = list[i];
      if (code === 0) Object.keys(next).forEach((key) => delete next[key]);
      else if (code === 1) next.b = true;
      else if (code === 2) next.dim = true;
      else if (code === 3) next.i = true;
      else if (code === 4) next.u = true;
      else if (code === 22) {
        delete next.b;
        delete next.dim;
      } else if (code === 23) delete next.i;
      else if (code === 24) delete next.u;
      else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
        const n = code >= 90 ? code - 82 : code - 30;
        next.fg = BASE[n];
        next.fgCode = String(n);
      } else if (code === 39) {
        delete next.fg;
        delete next.fgCode;
      } else if (code >= 40 && code <= 47) next.bg = BASE[code - 40];
      else if (code >= 100 && code <= 107) next.bg = BASE[code - 92];
      else if (code === 49) delete next.bg;
      else if (code === 38 || code === 48) {
        const key = code === 38 ? 'fg' : 'bg';
        if (list[i + 1] === 5) {
          next[key] = xterm(list[i + 2] || 0);
          if (key === 'fg') next.fgCode = String(list[i + 2] || 0);
          i += 2;
        } else if (list[i + 1] === 2) {
          next[key] = `rgb(${list[i + 2] || 0},${list[i + 3] || 0},${list[i + 4] || 0})`;
          if (key === 'fg') next.fgCode = next.fg;
          i += 4;
        }
      }
    }
    return next;
  }

  // What's left once a terminal is done with the line: the last part a carriage return didn't wipe.
  const settle = (text) => text.split('\r').map((part) => part.replace(/\x1b\[0?K/g, '')).reverse().find((part) => part.trim()) || '';

  // A line's text as coloured spans, and in plain words.
  function colour(text) {
    const spans = [];
    let style = {};
    let last = 0;
    const chunk = (part) => {
      if (part) spans.push({ text: part, style });
    };
    for (const match of text.matchAll(ESCAPE)) {
      chunk(text.slice(last, match.index));
      last = match.index + match[0].length;
      if (match[2] === 'm') style = nextStyle(style, match[1]);
    }
    chunk(text.slice(last));
    return { spans, plain: spans.map((span) => span.text).join('') };
  }

  // The line without its first n characters (a box's frame).
  function drop({ spans }, n) {
    const out = [];
    let left = n;
    for (const span of spans) {
      if (left >= span.text.length) {
        left -= span.text.length;
        continue;
      }
      out.push({ ...span, text: span.text.slice(left) });
      left = 0;
    }
    return { spans: out, plain: out.map((span) => span.text).join('') };
  }

  // One raw line → { from, level, tag, spans, plain }.
  function readLine(raw) {
    const text = settle(raw);
    const bare = text.replace(ESCAPE, '');
    const logcat = bare.match(LOGCAT);
    if (logcat) {
      const [, level, tag] = logcat;
      const prefix = text.indexOf(':', text.indexOf('(')) + 1;
      const body = colour(text.slice(prefix).replace(/^ /, ''));
      return { from: tag.trim() === 'flutter' ? 'app' : 'device', level, tag: tag.trim(), ...body };
    }
    const ios = bare.match(IOS);
    if (ios) return { from: 'app', level: 'I', tag: 'flutter', ...colour(text.replace(/^(\x1b\[[0-9;]*m)*flutter: /, '')) };
    const line = colour(text);
    const level = TOOL_ERROR.test(line.plain) && !NOT_ERROR.test(line.plain) ? 'E' : TOOL_WARNING.test(line.plain) ? 'W' : '';
    return { from: 'tool', level, tag: '', ...line };
  }

  // A box's first line: "[kind] | 15:08:31 130ms | the message", or "[kind] [POST] url", or just words.
  function titleOf(line) {
    const kind = line.plain.match(/^\s*\[([\w .-]+)\]\s*\|?\s*/);
    const rest = kind ? drop(line, kind[0].length) : line;
    const time = rest.plain.match(/^(\d\d:\d\d:\d\d(?:[.,]\d+)?(?: \d+ms)?)\s*\|\s*/);
    return { kind: kind?.[1] || '', time: time?.[1] || '', ...(time ? drop(rest, time[0].length) : rest) };
  }

  // A line that may be a stack frame: "StackTrace: #0 …" splits into its label and the frame.
  function bodyItems(line) {
    const plain = line.plain.trimEnd();
    if (FRAME.test(plain)) return [{ frame: plain.trim() }];
    const labelled = plain.match(STACK_LABEL);
    if (labelled) return [{ spans: [{ text: `${labelled[1]}:`, style: {} }], plain: `${labelled[1]}:` }, { frame: labelled[2] }];
    return [line];
  }

  const textOf = (items) => items.map((item) => item.frame ?? item.plain).join('\n');
  const redColour = (line) => RED.includes(line.spans.find((span) => span.style.fgCode)?.style.fgCode);
  const SAD = /error|exception|fail|fatal|crash/i;

  // Takes a line into the open box; false when the line isn't part of a box (the box ended without its └).
  function inBox(box, line, plain) {
    const bar = plain.indexOf('│');
    if (/^\s*└/.test(plain)) box.closed = true;
    else if (/^\s*├/.test(plain)) box.items.push({ divider: true });
    else if (/^\s*│/.test(plain)) {
      const inside = drop(line, bar + (plain[bar + 1] === ' ' ? 2 : 1));
      if (!box.title) box.title = titleOf(inside);
      else box.items.push(...bodyItems(inside));
    } else return false;
    return true;
  }

  function parseLog(text) {
    const blocks = [];
    let box = null;
    let crash = null;
    let last = null;
    const push = (block) => {
      blocks.push(block);
      last = block;
      return block;
    };

    for (const raw of text.split('\n')) {
      const line = readLine(raw);
      const plain = line.plain.trimEnd();
      if (!plain.trim()) {
        if (!box && !crash) last = null;
        continue;
      }

      if (crash && line.from !== 'device') {
        if (CRASH_END.test(plain)) crash = null;
        else crash.items.push(...bodyItems(line));
        continue;
      }
      if (box?.closed) box = null;
      if (box && line.from === box.from) {
        if (inBox(box, line, plain)) continue;
        box = null;
      }
      if (line.from !== 'tool' && /^\s*┌/.test(plain)) {
        const tone = line.spans.find((span) => span.style.fg)?.style.fg || '';
        box = push({ kind: 'box', from: line.from, level: line.level, tone, red: redColour(line), title: null, items: [] });
        continue;
      }
      const crashStart = plain.match(CRASH_START);
      if (crashStart && line.from !== 'device') {
        crash = push({ kind: 'crash', from: line.from, level: 'E', title: crashStart[1], items: [] });
        continue;
      }
      const dotnet = line.from === 'tool' && plain.match(DOTNET);
      if (dotnet) {
        push({ kind: 'dotnet', from: 'tool', level: DOTNET_LEVEL[dotnet[1]], tag: dotnet[2], items: [line] });
        continue;
      }
      if (last?.kind === 'dotnet' && line.from === 'tool' && /^ {6}/.test(line.plain)) {
        last.items.push(...bodyItems(line));
        continue;
      }
      if (line.from === 'tool' && PACKAGE.test(plain)) {
        if (last?.kind === 'pubList') last.items.push(line);
        else push({ kind: 'pubList', from: 'tool', level: '', items: [line] });
        continue;
      }
      if (line.from !== 'tool' && (line.from === 'device' || line.level === 'E')) {
        if (last?.kind === 'group' && last.tag === line.tag && last.level === line.level && last.from === line.from) last.items.push(...bodyItems(line));
        else push({ kind: 'group', from: line.from, level: line.level, tag: line.tag, items: bodyItems(line) });
        continue;
      }
      push({ kind: 'line', from: line.from, level: line.level, tag: line.tag, items: [line] });
    }

    for (const block of blocks) {
      const title = block.title && typeof block.title === 'object' ? block.title : null;
      block.text = [title ? `[${title.kind}] ${title.time} ${title.plain}` : block.title || '', textOf(block.items)].filter(Boolean).join('\n');
      block.error = block.level === 'E' || block.kind === 'crash'
        || (block.kind === 'box' && (block.red || SAD.test(title?.kind || '')));
      block.quiet = block.from === 'device' && QUIET.includes(block.level);
    }
    return blocks;
  }

  WB.logRead = parseLog;
})();
