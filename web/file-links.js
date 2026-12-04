// File links in Claude's replies and tool calls (made by WB.markdown, or by the chat for a tool's file). Images and
// Markdown open in a preview; anything else, or a link to a line, opens in VS Code at that line. A relative path is
// taken from the nearest [data-file-root] (the chat's repo, or a previewed Markdown file's folder), and the file is
// fetched for the chat in the nearest [data-session], so files Claude used outside the repo still preview.

(() => {
  const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
  const MARKDOWN = /\.(md|markdown|mdx)$/i;

  const baseName = (path) => path.split('/').pop();
  const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));

  function absolute(link) {
    const file = link.dataset.file;
    const root = link.closest('[data-file-root]')?.dataset.fileRoot || WB.state.workspace?.repo || '';
    if (file.startsWith('~/')) return (root.match(/^\/Users\/[^/]+/)?.[0] || '~') + file.slice(1);
    if (file.startsWith('/') || !root) return file;
    const parts = `${root}/${file}`.split('/');
    return parts.reduce((path, part) => (part === '..' ? path.slice(0, -1) : part === '.' ? path : [...path, part]), []).join('/');
  }

  WB.vscodeUrl = (path, line, column) => `vscode://file${encodeURI(path)}${line ? `:${line}${column ? `:${column}` : ''}` : ''}`;

  function preview(path, session) {
    const url = `/api/chat/file?id=${encodeURIComponent(session || '')}&path=${encodeURIComponent(path)}`;
    const dialog = WB.dialog({
      title: baseName(path), wide: true, bare: true,
      body: `<div class="file-preview-bar"><code class="muted small" title="${WB.esc(path)}">${WB.esc(path.replace(/^\/Users\/[^/]+/, '~'))}</code>
          <a class="button small" href="${WB.esc(WB.vscodeUrl(path))}">${WB.icon('external')} Open in VS Code</a></div>
        <div class="file-preview" data-file-root="${WB.esc(folderOf(path))}" data-session="${WB.esc(session || '')}">
          <p class="dash-calm"><span class="spinner"></span> Loading…</p></div>`,
    });
    const body = dialog.element.querySelector('.file-preview');
    if (IMAGE.test(path)) {
      body.innerHTML = `<div class="markdown file-preview-image"><img src="${WB.esc(url)}" alt="${WB.esc(baseName(path))}"></div>`;
      return;
    }
    fetch(url, { cache: 'no-store' })
      .then(async (response) => {
        const text = await response.text();
        body.innerHTML = response.ok
          ? `<div class="markdown file-preview-md">${WB.markdown(text)}</div>`
          : `<p class="empty">${WB.esc(JSON.parse(text).error || 'Could not load it.')}</p>`;
      })
      .catch((error) => { body.innerHTML = `<p class="empty error-text">${WB.esc(error.message)}</p>`; });
  }

  // ⌘-click always goes to VS Code, even for an image or Markdown file.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a.file-link');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const path = absolute(link);
    const { line, column } = link.dataset;
    const previewable = IMAGE.test(path) || (MARKDOWN.test(path) && !line);
    if (previewable && !event.metaKey) return preview(path, link.closest('[data-session]')?.dataset.session);
    location.href = WB.vscodeUrl(path, line, column);
  });
})();
