// Syntax colours for the diff, the way VS Code's Dark Modern (and Light Modern) theme colours them: flow keywords
// (if, return, await) apart from the rest (class, final, import), strings with their escapes and interpolations,
// comments, numbers, annotations, type names, function calls, constants and plain names. Line by line, carrying block
// comments and triple-quoted strings over to the next line. YAML has its own reader, in highlight-yaml.js.

(() => {
  const C_LIKE = 'abstract as assert async await break case catch class const continue default do else enum export extends false final finally for function get if implements import in interface is late let new null of on override part private protected public required return set static super switch this throw true try typedef var void while with yield';
  // Dart's colours are the analysis server's: flow keywords (async and in among them, import not), int and dynamic
  // as types, @override as a name, and the words it lets you use as names (on, of, get) coloured as names when they
  // are called or used as values (final override = …). A switch is flow as a statement but not as an expression; on
  // is flow in a try, not after mixin.
  const DART = {
    keywords: `${C_LIKE.replace(' override', '')} factory library mixin operator sealed show hide covariant external base when rethrow sync extension Function`,
    flow: 'if else for in while do switch case default break continue return throw rethrow try on catch finally assert yield await async sync when',
    flowIf: {
      switch: (before) => !/(=|=>|return|[(,:?[])\s*$/.test(before),
      on: (before) => /}\s*$/.test(before),
    },
    reserved: 'assert break case catch class const continue default do else enum extends false final finally for if in is new null rethrow return super switch this throw true try var void while with await yield when Function',
    types: 'int double bool dynamic',
    interpolate: { quotes: `'"`, names: true },
    slash: true, triple: true, raw: true, nameAnnotations: true, capsAreNames: true,
  };
  const LANGUAGES = {
    dart: DART,
    js: { keywords: `${C_LIKE} delete instanceof typeof undefined from`, slash: true, backtick: true, interpolate: { quotes: '`', marks: 'k' } },
    ts: { keywords: `${C_LIKE} delete instanceof typeof undefined from type readonly keyof declare namespace any string number boolean`, slash: true, backtick: true, interpolate: { quotes: '`', marks: 'k' } },
    kotlin: { keywords: `${C_LIKE} fun val object companion data sealed when inline suspend internal open lateinit`, slash: true, triple: true, interpolate: { quotes: '"', names: true } },
    swift: { keywords: `${C_LIKE} func struct protocol extension guard let var self Self nil inout mutating weak`, slash: true, triple: true },
    java: { keywords: `${C_LIKE} package synchronized volatile transient native throws instanceof`, slash: true },
    cpp: { keywords: `${C_LIKE} auto bool char double float int long namespace nullptr std struct template typename unsigned using virtual include define`, slash: true },
    python: { keywords: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self', hash: true, triple: true },
    css: { keywords: 'important media supports keyframes from to root', slash: true },
    json: { keywords: 'true false null' },
    csharp: { keywords: `${C_LIKE} base bool byte char checked decimal delegate double event explicit fixed float foreach goto implicit int internal lock long namespace object operator out params readonly ref sbyte sealed short sizeof stackalloc string struct typeof uint ulong unchecked unsafe ushort using virtual volatile record init where nameof value get set add remove partial global dynamic`, slash: true, capitalCalls: true },
    shell: { keywords: 'if then else elif fi for in do done case esac while function return export local set', hash: true },
  };
  const EXTENSIONS = {
    dart: 'dart', js: 'js', mjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', kt: 'kotlin', kts: 'kotlin', gradle: 'kotlin',
    swift: 'swift', java: 'java', cpp: 'cpp', cc: 'cpp', h: 'cpp', hpp: 'cpp', m: 'cpp', py: 'python', css: 'css',
    json: 'json', arb: 'json', cs: 'csharp', yaml: 'yaml', yml: 'yaml', sh: 'shell', bash: 'shell',
  };

  // Keywords that steer the flow show purple in VS Code; the others, and true/false/null/this, show blue.
  const FLOW = 'if else for foreach while do switch case default break continue return throw try catch finally await yield import export from package using include in when guard goto with elif except raise pass lambda then fi done esac';

  const words = (list) => new Set((list || '').split(' ').filter(Boolean));
  const tokenizers = new Map();
  function tokenizer(language) {
    if (!tokenizers.has(language)) {
      const spec = LANGUAGES[language];
      const comment = [spec.slash && '\\/\\/.*', spec.hash && '#.*'].filter(Boolean).join('|') || '(?!)';
      const prefix = spec.raw ? 'r?' : '';
      const quotes = spec.backtick ? '[\'"`]' : '[\'"]';
      tokenizers.set(language, {
        ...spec,
        regex: new RegExp(`(${comment})|(${spec.slash ? '\\/\\*' : '(?!)'})|(${spec.triple ? `${prefix}(?:'''|""")` : '(?!)'})|(${prefix}${quotes})|(@[A-Za-z_][\\w.]*)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)|(\\s+|.)`, 'y'),
        keywords: words(spec.keywords),
        flow: words(spec.flow || FLOW),
        reserved: spec.reserved && words(spec.reserved),
        types: words(spec.types),
      });
    }
    return tokenizers.get(language);
  }

  const span = (className, text) => `<span class="hl-${className}">${WB.esc(text)}</span>`;

  const DECLARES = /\b(class|record|struct|interface|enum|mixin|extension|typedef|new)\s+$/;
  // An opening bracket, maybe after type arguments that close where they open: Run(, OlpDown<TBody>(, but not the
  // List in Dictionary<string, List<int>>().
  function isCall(rest) {
    const match = /^\s*(<[\w\s,.?<>\[\]]*>\s*)?\(/.exec(rest);
    const generic = (match && match[1]) || '';
    return !!match && generic.split('<').length === generic.split('>').length;
  }

  function keywordClass(word, spec, before) {
    const test = spec.flowIf && spec.flowIf[word];
    if (test) return test(before) ? 'f' : 'k';
    return spec.flow.has(word) ? 'f' : 'k';
  }

  // A keyword, unless it's a member (x.of, ..on) or, where the language lets some keywords be names, one of those
  // called or used as a value (on<Event>(handler), extension.toLowerCase(), final override = …).
  function isKeyword(word, spec, before, rest) {
    if (!spec.keywords.has(word) || /(^|[^.])\.\.?$/.test(before)) return false;
    return !(spec.reserved && !spec.reserved.has(word) && (isCall(rest) || /^\s*([;,)\].]|=(?!>)|\?\.)/.test(rest)));
  }

  // A name is a keyword, a CONSTANT, a Type, a call (followed by an opening bracket, maybe after type arguments) or a
  // plain variable. A name just after class, record, new and the like is a type even before a bracket
  // (record Request(Guid UserId)). `previous` is the line before, for a keyword that starts a line.
  function wordClass(word, spec, text, start, after, previous) {
    const before = text.slice(Math.max(0, start - 40), start);
    const rest = text.slice(after, after + 120);
    if (isKeyword(word, spec, before, rest)) return keywordClass(word, spec, before.trim() ? before : previous);
    if (word === 'new' && /\.$/.test(before)) return 'm';
    if (spec.types.has(word)) return 't';
    if (/^[A-Z][A-Z0-9_]+$/.test(word) && !(spec.capsAreNames && isCall(rest))) return spec.capsAreNames ? 'v' : 'o';
    if (DECLARES.test(before)) return 't';
    const isCapital = /^_*[A-Z]/.test(word);
    if (isCall(rest)) return isCapital && !spec.capitalCalls ? 't' : 'm';
    if (!isCapital) return 'v';
    return spec.capitalCalls ? capitalName(before, rest) : 't';
  }

  // Where properties and parameters are capitalised too (C#), a capitalised name is a type when a name or generic
  // follows it (Guid userId, List<int>), or in a using or namespace line; after a dot it's a property, and after a
  // type or before a closing bracket, comma, = or : it's a value (Guid UserId, Run(UserId), { IsDown: true }).
  function capitalName(before, rest) {
    if (/^\s*(\??\s+[A-Za-z_@]|<|\[\]|\?[\s>,)])/.test(rest)) return 't';
    if (/^\s*(using|namespace)\b/.test(before)) return 't';
    if (/\.$/.test(before)) return 'v';
    if (/^\s*([),;=}\]]|:(?!:))/.test(rest) && !/\bwhere\s+$/.test(before)) return 'v';
    if (/[\w>\]?]\s+$/.test(before) && !/\b(return|in|is|as|await|throw|case|else|where)\s+$/.test(before)) return 'v';
    return 't';
  }

  // Dart's @override is a name like any other; @Deprecated('…') a type.
  function annotationHtml(token, spec) {
    if (!spec.nameAnnotations) return span('a', token);
    const name = token.slice(1);
    return span('v', '@') + span(/^[A-Z]/.test(name.split('.').pop()) ? 't' : 'v', name);
  }

  const interpolates = (spec, quote, raw) => !raw && !!spec.interpolate && spec.interpolate.quotes.includes(quote[0]);

  // Where a string's text that starts at `i` ends: just past its closing quote, or -1 if it runs past the line. An
  // interpolation inside it may hold quotes of its own ('${n == 1 ? 'book' : 'books'}').
  function stringEnd(text, i, quote, spec, raw) {
    while (i < text.length) {
      if (text.startsWith(quote, i)) return i + quote.length;
      if (text[i] === '\\' && !raw) i += 2;
      else if (text.startsWith('${', i) && interpolates(spec, quote, raw)) i = braceEnd(text, i + 2, spec);
      else i += 1;
    }
    return -1;
  }

  // Just past the } that closes a brace opened before `i`, or the line's end.
  function braceEnd(text, i, spec) {
    let depth = 1;
    while (i < text.length) {
      const char = text[i];
      if (char === '\'' || char === '"' || char === '`') {
        const end = stringEnd(text, i + 1, char, spec, false);
        if (end < 0) return text.length;
        i = end;
        continue;
      }
      if (char === '{') depth += 1;
      if (char === '}' && (depth -= 1) === 0) return i + 1;
      i += 1;
    }
    return text.length;
  }

  // A string's HTML, quotes and all: escapes (\n) in their own colour, and interpolations ($name, ${code}) coloured
  // as code, the way VS Code shows them (with JavaScript's ${ and } in blue).
  function stringHtml(text, quote, spec, raw) {
    const marks = (text) => (spec.interpolate.marks ? span(spec.interpolate.marks, text) : WB.esc(text));
    let html = '';
    let plain = '';
    const flush = () => {
      if (plain) html += span('s', plain);
      plain = '';
    };
    let i = 0;
    while (i < text.length) {
      const name = interpolates(spec, quote, raw) && spec.interpolate.names && /^\$([A-Za-z_]\w*)/.exec(text.slice(i));
      if (text[i] === '\\' && !raw && i + 1 < text.length) {
        flush();
        html += span('e', text.slice(i, i + 2));
        i += 2;
      } else if (text.startsWith('${', i) && interpolates(spec, quote, raw)) {
        flush();
        const end = braceEnd(text, i + 2, spec);
        const closed = text[end - 1] === '}';
        const code = codeHtml(text.slice(i + 2, closed ? end - 1 : end), spec, {});
        html += `${marks('${')}${code}${closed ? marks('}') : ''}`;
        i = end;
      } else if (name) {
        flush();
        html += marks('$') + span(name[1] === 'this' ? 'k' : 'v', name[1]);
        i += name[0].length;
      } else {
        plain += text[i];
        i += 1;
      }
    }
    flush();
    return html;
  }

  // One line's code as HTML, from where `state` (an open block comment or triple-quoted string, the line before) left
  // off.
  function codeHtml(text, spec, state) {
    const { regex } = spec;
    let html = '';
    let i = 0;
    while (i < text.length) {
      if (state.block) {
        const at = text.indexOf('*/', i);
        const stop = at < 0 ? text.length : at + 2;
        html += span('c', text.slice(i, stop));
        state.block = at < 0;
        i = stop;
        continue;
      }
      if (state.triple) {
        const { quote, raw } = state.triple;
        const end = stringEnd(text, i, quote, spec, raw);
        html += stringHtml(text.slice(i, end < 0 ? text.length : end), quote, spec, raw);
        if (end >= 0) state.triple = null;
        i = end < 0 ? text.length : end;
        continue;
      }
      regex.lastIndex = i;
      const match = regex.exec(text);
      if (!match) {
        html += WB.esc(text.slice(i));
        break;
      }
      const [token, comment, blockStart, triple, quote, annotation, number, word] = match;
      if (comment) html += span('c', token);
      else if (blockStart) {
        state.block = true;
        html += span('c', token);
      } else if (triple || quote) {
        const raw = token[0] === 'r';
        const mark = raw ? token.slice(1) : token;
        const end = stringEnd(text, i + token.length, mark, spec, raw);
        if (triple && end < 0) state.triple = { quote: mark, raw };
        html += stringHtml(text.slice(i, end < 0 ? text.length : end), mark, spec, raw);
        i = end < 0 ? text.length : end;
        continue;
      } else if (annotation) html += annotationHtml(token, spec);
      else if (number) html += span('n', token);
      else if (word) html += span(wordClass(word, spec, text, i, regex.lastIndex, state.previous || ''), token);
      else html += WB.esc(token);
      i += token.length || 1;
    }
    return html;
  }

  // A highlighter for one run of lines; `line(text)` returns the line as HTML.
  WB.highlighter = (path) => {
    const language = EXTENSIONS[(path.split('.').pop() || '').toLowerCase()];
    if (language === 'yaml') return WB.yamlHighlighter();
    if (!language) return { line: (text) => WB.esc(text) };
    const spec = tokenizer(language);
    const state = { block: false, triple: null };
    return {
      line(text) {
        const html = codeHtml(text, spec, state);
        state.previous = text;
        return html;
      },
    };
  };
})();
