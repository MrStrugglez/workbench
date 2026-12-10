// Syntax colours for YAML (pubspec.yaml, analysis_options.yaml, CI files), the way VS Code's YAML grammar and its
// Modern themes colour them: keys as tags, plain and single-quoted values orange in dark and blue in light,
// double-quoted strings, true/false/null, numbers, comments, anchors, aliases, tags, and the lines of a | or > block
// as one string.

(() => {
  const span = (className, text) => `<span class="hl-${className}">${WB.esc(text)}</span>`;

  const QUOTED = `"(?:\\\\.|[^"\\\\])*"?|'(?:''|[^'])*'?`;
  // A key: quoted, or plain up to the first colon that a space or the line's end follows.
  const KEY = new RegExp(`^(${QUOTED}|[^\\s#'"\\[\\]{},&*!|>%@\`][^#]*?)(\\s*:)(?=\\s|$)`);
  const CONSTANT = /^(true|True|TRUE|false|False|FALSE|null|Null|NULL|~)$/;
  const NUMBER = /^[-+]?(\d[\d_]*(\.\d*)?([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|0x[0-9a-fA-F]+|0o[0-7]+|\.(inf|Inf|INF)|\.(nan|NaN|NAN))$/;
  // Inside [ ] and { }, a plain value stops at a comma, a bracket or a key's colon; outside, only at a comment.
  const VALUE = (flow) => new RegExp(`(\\s+)|(#.*)|(${QUOTED})|([&*])([^\\s,\\[\\]{}]+)|(![^\\s,\\[\\]{}]*)|([|>][-+1-9]*)(?=\\s*(?:#.*)?$)|([\\[\\]{},]|:(?=\\s|$|[,\\]}]))|(${flow ? '[^\\s,\\[\\]{}#][^,\\[\\]{}]*?(?=\\s*(?:[,\\[\\]{}]|:(?:\\s|$|[,\\]}])|\\s#|$))' : '.+?(?=\\s+#|\\s*$)'})`, 'y');
  const VALUES = [VALUE(false), VALUE(true)];

  const scalarClass = (text) => (CONSTANT.test(text) ? 'k' : NUMBER.test(text) ? 'n' : 'u');

  // A value (the part after a key's colon, or a list item) as HTML; a | or > starts a block, which `block` notes.
  function valueHtml(text, block) {
    let html = '';
    let depth = 0;
    let i = 0;
    while (i < text.length) {
      const regex = VALUES[depth > 0 ? 1 : 0];
      regex.lastIndex = i;
      const match = regex.exec(text);
      if (!match) {
        html += span('u', text.slice(i));
        break;
      }
      const [token, space, comment, quoted, mark, name, tag, blockStart, punctuation, plain] = match;
      const isKey = /^\s*:(\s|$|[,\]}])/.test(text.slice(regex.lastIndex));
      if (space) html += token;
      else if (comment) html += span('c', token);
      else if (quoted) html += span(isKey ? 'y' : token[0] === '\'' ? 'u' : 's', token);
      else if (mark) html += span('f', mark) + span('v', name);
      else if (tag) html += span('k', token);
      else if (blockStart) {
        block.open = true;
        html += span('f', token);
      } else if (punctuation) {
        depth += /[[{]/.test(token) ? 1 : /[\]}]/.test(token) ? -1 : 0;
        html += WB.esc(token);
      } else if (plain) html += span(isKey ? 'y' : scalarClass(plain), token);
      i += token.length || 1;
    }
    return html;
  }

  // A line: its indent, any list dashes, then a key and its value, or just a value. Lines more indented than the
  // one that opened a block (and empty ones) are the block's text.
  WB.yamlHighlighter = () => {
    const block = { open: false, indent: -1 };
    return {
      line(text) {
        const indent = /^ */.exec(text)[0].length;
        if (block.indent >= 0 && (indent > block.indent || !text.trim())) return span('u', text);
        block.indent = -1;
        if (/^(---|\.\.\.)(\s|$)/.test(text)) return WB.esc(text.slice(0, 3)) + valueHtml(text.slice(3), block);
        const [lead] = /^\s*(-(\s+|$))*/.exec(text);
        const rest = text.slice(lead.length);
        const key = /^#/.test(rest) ? null : KEY.exec(rest);
        const html = key
          ? WB.esc(lead) + span('y', key[1]) + WB.esc(key[2]) + valueHtml(rest.slice(key[0].length), block)
          : WB.esc(lead) + valueHtml(rest, block);
        if (block.open) block.indent = indent;
        block.open = false;
        return html;
      },
    };
  };
})();
