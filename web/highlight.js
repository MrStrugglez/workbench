// Syntax colours for the diff, the way VS Code's Dark Modern (and Light Modern) theme colours them: flow keywords
// (if, return, import) apart from the rest (class, final, var), strings, comments, numbers, annotations, type names,
// function calls, constants and plain names. Line by line, carrying block comments and triple-quoted strings over to
// the next line.

(() => {
  const C_LIKE = 'abstract as assert async await break case catch class const continue default do else enum export extends false final finally for function get if implements import in interface is late let new null of on override part private protected public required return set static super switch this throw true try typedef var void while with yield';
  const LANGUAGES = {
    dart: { keywords: `${C_LIKE} dynamic factory library mixin operator sealed show hide covariant external base when`, slash: true, triple: true },
    js: { keywords: `${C_LIKE} delete instanceof typeof undefined from`, slash: true, backtick: true },
    ts: { keywords: `${C_LIKE} delete instanceof typeof undefined from type readonly keyof declare namespace any string number boolean`, slash: true, backtick: true },
    kotlin: { keywords: `${C_LIKE} fun val object companion data sealed when inline suspend internal open lateinit`, slash: true, triple: true },
    swift: { keywords: `${C_LIKE} func struct protocol extension guard let var self Self nil inout mutating weak`, slash: true, triple: true },
    java: { keywords: `${C_LIKE} package synchronized volatile transient native throws instanceof`, slash: true },
    cpp: { keywords: `${C_LIKE} auto bool char double float int long namespace nullptr std struct template typename unsigned using virtual include define`, slash: true },
    python: { keywords: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self', hash: true, triple: true },
    css: { keywords: 'important media supports keyframes from to root', slash: true },
    json: { keywords: 'true false null' },
    yaml: { keywords: 'true false null yes no', hash: true },
    csharp: { keywords: `${C_LIKE} base bool byte char checked decimal delegate double event explicit fixed float foreach goto implicit int internal lock long namespace object operator out params readonly ref sbyte sealed short sizeof stackalloc string struct typeof uint ulong unchecked unsafe ushort using virtual volatile record init where nameof value get set add remove partial global dynamic`, slash: true, capitalCalls: true },
    shell: { keywords: 'if then else elif fi for in do done case esac while function return export local set', hash: true },
  };
  const EXTENSIONS = {
    dart: 'dart', js: 'js', mjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', kt: 'kotlin', kts: 'kotlin', gradle: 'kotlin',
    swift: 'swift', java: 'java', cpp: 'cpp', cc: 'cpp', h: 'cpp', hpp: 'cpp', m: 'cpp', py: 'python', css: 'css',
    json: 'json', arb: 'json', cs: 'csharp', yaml: 'yaml', yml: 'yaml', sh: 'shell', bash: 'shell',
  };

  // Keywords that steer the flow show purple in VS Code; the others, and true/false/null/this, show blue.
  const FLOW = new Set('if else for foreach while do switch case default break continue return throw try catch finally await yield import export from package using include in when guard goto with elif except raise pass lambda then fi done esac'.split(' '));
  const keywordClass = (word) => (FLOW.has(word) ? 'f' : 'k');

  const tokenizers = new Map();
  function tokenizer(language) {
    if (!tokenizers.has(language)) {
      const spec = LANGUAGES[language];
      const comment = [spec.slash && '\\/\\/.*', spec.hash && '#.*'].filter(Boolean).join('|') || '(?!)';
      const strings = ["'(?:\\\\.|[^'\\\\])*'?", '"(?:\\\\.|[^"\\\\])*"?', spec.backtick && '`(?:\\\\.|[^`\\\\])*`?'].filter(Boolean).join('|');
      tokenizers.set(language, {
        regex: new RegExp(`(${comment})|(${spec.slash ? '\\/\\*' : '(?!)'})|(${spec.triple ? "'''|\"\"\"" : '(?!)'})|(${strings})|(@[A-Za-z_][\\w.]*)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)|(\\s+|.)`, 'y'),
        keywords: new Set(spec.keywords.split(' ')),
        capitalCalls: !!spec.capitalCalls,
      });
    }
    return tokenizers.get(language);
  }

  const span = (className, text) => `<span class="hl-${className}">${WB.esc(text)}</span>`;

  const DECLARES = /\b(class|record|struct|interface|enum|mixin|extension|typedef|new)\s+$/;

  // A name is a keyword, a CONSTANT, a Type, a call (followed by an opening bracket) or a plain variable. A name just
  // after class, record, new and the like is a type even before a bracket (record Request(Guid UserId)).
  function wordClass(word, spec, text, start, after) {
    if (spec.keywords.has(word)) return keywordClass(word);
    if (/^[A-Z][A-Z0-9_]+$/.test(word)) return 'o';
    const before = text.slice(Math.max(0, start - 40), start);
    const rest = text.slice(after, after + 40);
    if (DECLARES.test(before)) return 't';
    const isCapital = /^[A-Z]/.test(word);
    if (/^\s*\(/.test(rest)) return isCapital && !spec.capitalCalls ? 't' : 'm';
    if (!isCapital) return 'v';
    return spec.capitalCalls ? capitalName(before, rest) : 't';
  }

  // Where properties and parameters are capitalised too (C#), a capitalised name is a type when a name or generic
  // follows it (Guid userId, List<int>), or in a using or namespace line; after a dot it's a property, and after a
  // type or before a closing bracket, comma or = it's a value (Guid UserId, Run(UserId)).
  function capitalName(before, rest) {
    if (/^\s*(\??\s+[A-Za-z_@]|<|\[\]|\?[\s>,)])/.test(rest)) return 't';
    if (/^\s*(using|namespace)\b/.test(before)) return 't';
    if (/\.$/.test(before)) return 'v';
    if (/^\s*[),;=}\]]/.test(rest)) return 'v';
    if (/[\w>\]?]\s+$/.test(before) && !/\b(return|in|is|as|await|throw|case|else)\s+$/.test(before)) return 'v';
    return 't';
  }

  // A highlighter for one run of lines; `line(text)` returns the line as HTML.
  WB.highlighter = (path) => {
    const language = EXTENSIONS[(path.split('.').pop() || '').toLowerCase()];
    if (!language) return { line: (text) => WB.esc(text) };
    const spec = tokenizer(language);
    const { regex } = spec;
    const state = { block: false, triple: null };

    return {
      line(text) {
        let html = '';
        let i = 0;
        while (i < text.length) {
          if (state.block || state.triple) {
            const end = state.block ? '*/' : state.triple;
            const at = text.indexOf(end, i);
            const stop = at < 0 ? text.length : at + end.length;
            html += span(state.block ? 'c' : 's', text.slice(i, stop));
            if (at >= 0) {
              state.block = false;
              state.triple = null;
            }
            i = stop;
            continue;
          }
          regex.lastIndex = i;
          const match = regex.exec(text);
          if (!match) {
            html += WB.esc(text.slice(i));
            break;
          }
          const [token, comment, blockStart, triple, string, annotation, number, word] = match;
          if (comment) html += span('c', token);
          else if (blockStart) {
            state.block = true;
            html += span('c', token);
          } else if (triple) {
            state.triple = triple;
            html += span('s', token);
          } else if (string) html += span('s', token);
          else if (annotation) html += span('a', token);
          else if (number) html += span('n', token);
          else if (word) html += span(wordClass(word, spec, text, i, regex.lastIndex), token);
          else html += WB.esc(token);
          i += token.length || 1;
        }
        return html;
      },
    };
  };
})();
