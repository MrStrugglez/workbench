// WB.markdown: Claude's replies and review comments drawn from Markdown, escaped first; links to files in a repo
// (opened by file-links.js) and code blocks with a Copy button. Its HTML goes on the page through WB.ui.Html.

(() => {
  // A small Markdown renderer for Claude's replies and review comments: code fences (with a Copy button; ```suggestion
  // shows as a suggested change), headings, lists, tables, paragraphs, inline code, bold and links. Everything is escaped first.
  WB.markdown = (text) => String(text ?? '')
    .split(/(```[^\n]*\n[\s\S]*?(?:\n```|$))/g)
    .map((part) => {
      const fence = /^```([^\n]*)\n([\s\S]*?)(?:\n```)?$/.exec(part);
      if (!fence) return blocks(part);
      if (fence[1].trim() === 'suggestion') {
        return `<div class="suggestion"><div class="suggestion-head">Suggested change</div><pre>${WB.esc(fence[2])}</pre></div>`;
      }
      return `<div class="code-block"><pre class="code"><code>${WB.esc(fence[2])}</code></pre>`
        + `<button type="button" class="icon-button code-copy" data-copy-code title="Copy">${WB.icon('copy')}</button></div>`;
    })
    .join('');

  // A code block's Copy button copies the block as written, and shows a tick for a moment.
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-code]');
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.parentElement.querySelector('code').textContent);
      const icon = button.querySelector('use');
      icon.setAttribute('href', '#i-check');
      button.classList.add('copied');
      setTimeout(() => { icon.setAttribute('href', '#i-copy'); button.classList.remove('copied'); }, 1500);
    } catch {
      WB.toast("Couldn't copy to the clipboard.", 'error');
    }
  });

  function blocks(text) {
    const html = [];
    let list = null;
    let paragraph = [];
    const flushParagraph = () => {
      if (paragraph.length) html.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (list) html.push(`<${list.tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${list.tag}>`);
      list = null;
    };

    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (isTableRow(line) && isTableDivider(lines[index + 1])) {
        flushParagraph();
        flushList();
        const aligns = tableAligns(lines[index + 1]);
        const rows = [line];
        for (index += 2; index < lines.length && isTableRow(lines[index]); index += 1) rows.push(lines[index]);
        index -= 1;
        html.push(table(rows, aligns));
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (heading) {
        flushParagraph();
        flushList();
        html.push(`<h4>${inline(heading[2])}</h4>`);
      } else if (bullet || numbered) {
        flushParagraph();
        const tag = bullet ? 'ul' : 'ol';
        if (list && list.tag !== tag) flushList();
        list = list || { tag, items: [] };
        list.items.push((bullet || numbered)[1]);
      } else if (!line.trim()) {
        flushParagraph();
        flushList();
      } else {
        flushList();
        paragraph.push(line);
      }
    }
    flushParagraph();
    flushList();
    return html.join('');
  }

  // Tables: a header row, a |---|:--:| divider, then rows. Cells keep their inline formatting.
  const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line || '');
  const isTableDivider = (line) => /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(line || '');
  const cells = (row) => row.trim().slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));

  function tableAligns(divider) {
    return cells(divider).map((cell) => {
      if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
      return cell.endsWith(':') ? 'right' : '';
    });
  }

  function table([head, ...body], aligns) {
    const cell = (tag, text, column) => `<${tag}${aligns[column] ? ` style="text-align:${aligns[column]}"` : ''}>${inline(text)}</${tag}>`;
    const row = (line, tag) => `<tr>${cells(line).map((text, column) => cell(tag, text, column)).join('')}</tr>`;
    return `<div class="table-wrap"><table><thead>${row(head, 'th')}</thead><tbody>${body.map((line) => row(line, 'td')).join('')}</tbody></table></div>`;
  }

  // Links and images are set aside first, so a code span in a link's text isn't made a second link inside it.
  function inline(text) {
    const kept = [];
    const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
    const html = WB.esc(text)
      .replace(/!\[([^\]]*)\]\(((?:\/api\/upload\?|https?:\/\/)[^)\s]+)\)/g, (match, alt, src) => keep(`<img src="${src}" alt="${alt}">`))
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        (match, label, href) => keep(`<a href="${href}" target="_blank" rel="noopener">${spans(label, false)}</a>`))
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, target) => {
        const link = fileLink(target, spans(label, false));
        return link ? keep(link) : match;
      });
    return spans(html, true).replace(/\u0000(\d+)\u0000/g, (match, index) => kept[index]);
  }

  function spans(html, linkPaths) {
    return html
      .replace(/`([^`]+)`/g, (match, code) => (linkPaths && FILE_REF.test(code) && fileLink(code, `<code>${code}</code>`)) || `<code>${code}</code>`)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  // A link to a file in the repo ("src/app.ts", "src/app.ts:42", "src/app.ts#L42-L50", "/abs/path.md"), which
  // file-links.js opens: images and Markdown in a preview, anything else in VS Code at that line.
  const FILE_TARGET = /^(?:file:\/\/)?([^#:?]*[./][^#:?]*?)(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::(\d+))?(?:-\d+)?)?$/;
  const FILE_REF = /^[\w.~@/-]*\/[\w.@-]+\.[A-Za-z]\w{0,7}(?::\d+(?::\d+)?(?:-\d+)?|#L\d+(?:-L?\d+)?)?$|^[\w.@-]+\.[A-Za-z]\w{0,7}(?::\d+|#L\d+)/;

  function fileLink(target, label) {
    const found = FILE_TARGET.exec(target);
    if (!found || /^[a-z][\w+.-]*:/i.test(target.replace(/^file:\/\//, '')) || /^(\.|\.\.)$/.test(found[1])) return null;
    const line = found[2] || found[3] || '';
    const title = `${found[1]}${line ? `:${line}` : ''}`;
    return `<a class="file-link" href="#" data-file="${found[1]}" data-line="${line}" data-column="${found[4] || ''}" title="${title}">${label}</a>`;
  }
})();
