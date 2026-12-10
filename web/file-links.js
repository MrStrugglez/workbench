// File links in Claude's replies and tool calls (made by WB.markdown, or by the chat for a tool's file). Images and
// Markdown open in a preview; anything else, or a link to a line, opens in VS Code at that line. ⌘-click always opens
// VS Code, ⌥-click shows the file in Finder, and a right-click offers all of these and copying the path. A relative
// path is taken from the nearest [data-file-root] (the chat's repo, or a previewed Markdown file's folder), and the
// file is fetched for the chat in the nearest [data-session], so files Claude used outside the repo still preview.

(() => {
  const { html, Html, Loaded } = WB.ui;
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

  function showInFinder(path) {
    WB.api('/api/file/reveal', { path })
      .then((result) => result.gone && WB.toast(`${WB.esc(baseName(path))} isn't there any more; showing the folder it was in.`))
      .catch((error) => WB.toast(WB.esc(error.message), 'error'));
  }

  function copyPath(path) {
    navigator.clipboard.writeText(path)
      .then(() => WB.toast('Path copied.'))
      .catch(() => WB.toast("Couldn't copy to the clipboard.", 'error'));
  }

  // A Markdown file's text, or a readable reason it couldn't be had (the server answers JSON, or a page may not).
  async function fileText(url, signal) {
    const response = await fetch(url, { cache: 'no-store', signal });
    const text = await response.text();
    if (response.ok) return text;
    let message = '';
    try {
      message = JSON.parse(text).error;
    } catch (error) {
      WB.quiet(error, 'reading why a file preview failed');
    }
    throw Object.assign(new Error(message || `Couldn't load it (the server answered ${response.status}).`), { kind: response.status === 404 ? 'notfound' : 'refused' });
  }

  function Preview({ path, url }) {
    if (IMAGE.test(path)) return html`<div class="markdown file-preview-image"><img src=${url} alt=${baseName(path)} /></div>`;
    const file = WB.resource(`core file ${url}`, { load: (signal) => fileText(url, signal), fresh: 0 });
    return html`<${Loaded} resource=${file} skeleton="text" failed="Couldn't show this file">
      ${(text) => html`<${Html} class="markdown file-preview-md" html=${WB.markdown(text)} />`}<//>`;
  }

  function preview(path, session) {
    const url = `/api/chat/file?id=${encodeURIComponent(session || '')}&path=${encodeURIComponent(path)}`;
    const dialog = WB.dialog({
      title: baseName(path), wide: true, bare: true,
      body: `<div class="file-preview-bar"><code class="muted small" title="${WB.esc(path)}">${WB.esc(path.replace(/^\/Users\/[^/]+/, '~'))}</code>
          <button type="button" class="button small" data-finder="${WB.esc(path)}">${WB.icon('folder')} Show in Finder</button>
          <a class="button small" href="${WB.esc(WB.vscodeUrl(path))}">${WB.icon('external')} Open in VS Code</a></div>
        <div class="file-preview" data-file-root="${WB.esc(folderOf(path))}" data-session="${WB.esc(session || '')}"></div>`,
    });
    dialog.element.querySelector('[data-finder]').addEventListener('click', () => showInFinder(path));
    WB.mountInDialog(dialog, dialog.element.querySelector('.file-preview'), Preview, { path, url }, 'the file preview');
  }

  function linkTarget(link) {
    const { line, column } = link.dataset;
    const path = absolute(link);
    return { path, line, column, session: link.closest('[data-session]')?.dataset.session,
      previewable: IMAGE.test(path) || (MARKDOWN.test(path) && !line) };
  }

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a.file-link');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const { path, line, column, session, previewable } = linkTarget(link);
    if (event.altKey) return showInFinder(path);
    if (previewable && !event.metaKey) return preview(path, session);
    location.href = WB.vscodeUrl(path, line, column);
  });

  document.addEventListener('contextmenu', (event) => {
    const link = event.target.closest('a.file-link');
    if (!link) return;
    event.preventDefault();
    const { path, line, column, session, previewable } = linkTarget(link);
    WB.menu(link, [
      ...(previewable ? [{ label: 'Preview', icon: 'image', run: () => preview(path, session) }] : []),
      { label: 'Open in VS Code', hint: line ? `At line ${line}` : '⌘-click', icon: 'external', run: () => { location.href = WB.vscodeUrl(path, line, column); } },
      { label: 'Show in Finder', hint: '⌥-click', icon: 'folder', run: () => showInFinder(path) },
      '-',
      { label: 'Copy path', hint: path.replace(/^\/Users\/[^/]+/, '~'), icon: 'copy', run: () => copyPath(path) },
    ], { x: event.clientX, y: event.clientY });
  });
})();
