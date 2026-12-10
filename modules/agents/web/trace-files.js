// Previewing files the agent used: click a file step (or pick from Files) to see it beside the trace. Markdown is
// rendered, images shown (click one to view it full-window), anything else as plain text. It's the file as it is
// now, not as it was at that step. Escape closes it.

(() => {
  const { html, useEffect, Loaded, Html, Icon } = WB.ui;
  const A = WB.agents;

  const baseName = (path) => path.split('/').pop();
  const home = (path) => path.replace(/^\/Users\/[^/]+/, '~');

  // Every file in the trace (subagents' too), with how often it was read and changed, images and markdown first.
  A.traceFiles = (trace) => {
    const files = new Map();
    const walk = (steps) => {
      for (const step of steps) {
        if (step.file) {
          const entry = files.get(step.file) || { path: step.file, reads: 0, edits: 0, at: 0 };
          if (step.name === 'Read') entry.reads += 1;
          else entry.edits += 1;
          entry.at = Math.max(entry.at, step.at);
          files.set(step.file, entry);
        }
        if (step.subagent) walk(step.subagent.steps);
      }
    };
    for (const turn of trace?.turns || []) walk(turn.steps);
    const rank = (path) => (A.IMAGE.test(path) ? 0 : A.MARKDOWN.test(path) ? 1 : 2);
    return [...files.values()].sort((a, b) => rank(a.path) - rank(b.path) || b.at - a.at);
  };

  const touched = (entry) => [entry.reads ? `read ${entry.reads}×` : '', entry.edits ? `changed ${entry.edits}×` : ''].filter(Boolean).join(' · ');

  const fileUrl = ({ id, sub }, path) => `/api/agents/file?id=${encodeURIComponent(id)}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}&path=${encodeURIComponent(path)}`;

  // The file comes back as it is, not as JSON; a refusal does come as JSON, or as whatever the server could say.
  async function readFile(url, signal) {
    let response;
    try {
      response = await fetch(url, { cache: 'no-store', signal });
    } catch (error) {
      if (signal.aborted) throw Object.assign(new Error('Stopped.'), { kind: 'aborted' });
      throw Object.assign(new Error("Workbench's server isn't answering."), { kind: 'offline' });
    }
    const text = await response.text();
    if (response.ok) return { text };
    let message = `Workbench answered ${response.status} ${response.statusText}`.trim();
    try {
      message = JSON.parse(text).error || message;
    } catch (error) {
      WB.quiet(error, 'reading why a file preview failed');
    }
    throw Object.assign(new Error(message), { kind: response.status === 404 ? 'notfound' : 'broken' });
  }

  function FileBody({ chosen, path }) {
    const url = fileUrl(chosen, path);
    if (A.IMAGE.test(path)) return html`<div class="markdown pv-image"><img src=${url} alt=${baseName(path)} /></div>`;
    const file = WB.resource(`agents file ${chosen.id}/${chosen.sub || ''} ${path}`, { load: (signal) => readFile(url, signal) });
    return html`<${Loaded} resource=${file} skeleton="text" failed="Couldn't open the file">
      ${({ text }) => (A.MARKDOWN.test(path) ? html`<${Html} class="markdown pv-md" html=${WB.markdown(text)} />` : html`<pre class="pv-code">${text}</pre>`)}
    <//>`;
  }

  const Close = ({ onClose }) => html`<button type="button" class="icon-button" title="Close (Esc)" onClick=${onClose}><${Icon} name="x" /></button>`;

  function FileList({ files, onShow, onClose }) {
    return html`<div class="pv-head"><div class="pv-title"><strong>Files</strong><span class="muted small">${files.length} this agent used</span></div>
        <${Close} onClose=${onClose} /></div>
      <div class="pv-body pv-list">${files.length ? files.map((f) => html`<button key=${f.path} type="button" class="pv-file" title=${f.path} onClick=${() => onShow(f.path)}>
        <${A.FileGlyph} path=${f.path} /><span class="pv-file-name">${baseName(f.path)}</span>
        <span class="pv-file-dir">${home(f.path.slice(0, -baseName(f.path).length))}</span>
        <span class="pv-file-use">${touched(f)}</span></button>`) : html`<p class="empty">No files yet.</p>`}</div>`;
  }

  function FileView({ chosen, path, entry, onList, onClose }) {
    return html`<div class="pv-head">
        <button type="button" class="icon-button" title="All files" onClick=${onList}><${Icon} name="back" /></button>
        <div class="pv-title"><${A.FileGlyph} path=${path} /><strong title=${path}>${baseName(path)}</strong>
          <span class="muted small" title=${path}>${home(path)}${entry ? ` · ${touched(entry)}` : ''}</span></div>
        <a class="icon-button" href=${`vscode://file${encodeURI(path)}`} title="Open in VS Code"><${Icon} name="external" /></a>
        <${Close} onClose=${onClose} />
      </div><div class="pv-body"><${FileBody} key=${path} chosen=${chosen} path=${path} /></div>`;
  }

  // preview: { list: true } or { path }; onPreview(next | null).
  A.Preview = function Preview({ chosen, trace, preview, onPreview }) {
    const close = () => onPreview(null);
    useEffect(() => {
      const onKey = (event) => {
        if (event.key === 'Escape' && !document.querySelector('.viewer')) close();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, []);
    const files = A.traceFiles(trace);
    return html`<aside class="ag-preview" id="ag-preview">${preview.path
      ? html`<${FileView} chosen=${chosen} path=${preview.path} entry=${files.find((f) => f.path === preview.path)}
          onList=${() => onPreview({ list: true })} onClose=${close} />`
      : html`<${FileList} files=${files} onShow=${(path) => onPreview({ path })} onClose=${close} />`}</aside>`;
  };
})();
