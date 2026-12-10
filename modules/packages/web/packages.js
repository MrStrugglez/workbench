// The Packages view, one project at a time (the Pipelines view's projects, picked in the toolbar and remembered): its
// packages (type, newest version with its install line to copy, when and by which pipeline; open one for its versions,
// each with its files, install line and Delete) and its container images (docker pull to copy; open one for its tags:
// size, age, digest, Delete). Deleting names exactly what goes. A project seen before draws at once while GitLab is
// asked again; Ask GitLab again asks past the server's cache, for the open tags and files too.

(() => {
  const { html, useState, useEffect, useResource, Loaded, ActButton, Ago } = WB.ui;
  const PROJECT_KEY = 'workbench.packages.project';
  const TYPES = { nuget: '.net', generic: null, composer: 'php', golang: 'go', rubygems: 'gem', terraform_module: 'tf' };
  const G = () => WB.pipelineGraph;
  // Projects whose next ask goes past the server's cache; the tags and files lists open now.
  const askFresh = new Set();
  const openLists = new Set();

  const registry = (project) => WB.resource(`packages list ${project}`, {
    load: (abort) => WB.api(`/api/packages?project=${encodeURIComponent(project)}${askFresh.delete(project) ? '&refresh=1' : ''}`, undefined, { signal: abort }),
  });
  const tagsOf = (project, repo) => WB.resource(`packages tags ${project} ${repo}`, { url: `/api/packages/tags?project=${encodeURIComponent(project)}&repo=${repo}` });
  const filesOf = (project, id) => WB.resource(`packages files ${project} ${id}`, { url: `/api/packages/files?project=${encodeURIComponent(project)}&id=${id}` });

  function refresh(project) {
    askFresh.add(project);
    return Promise.all([registry(project).reload({ show: true }), ...[...openLists].map((list) => list.reload({ show: true }))]);
  }

  function size(bytes) {
    if (bytes == null) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1048576).toFixed(1)} MB`;
  }

  // The line that installs a version, by package type; null for types with no one obvious line.
  function installLine(pkg, version, host) {
    const api = `https://${host}/api/v4/projects/${pkg.projectId}/packages`;
    const scope = pkg.name.startsWith('@') ? pkg.name.split('/')[0] : '';
    const maven = pkg.name.split('/');
    return {
      npm: `${scope ? `npm config set ${scope}:registry ${api}/npm/ && ` : ''}npm install ${pkg.name}@${version}`,
      pypi: `pip install ${pkg.name}==${version} --index-url ${api}/pypi/simple`,
      maven: `<dependency><groupId>${maven.slice(0, -1).join('.')}</groupId><artifactId>${maven[maven.length - 1]}</artifactId><version>${version}</version></dependency>`,
      nuget: `dotnet add package ${pkg.name} --version ${version} --source ${api}/nuget/index.json`,
      composer: `composer require ${pkg.name}:${version}`,
      generic: `curl --header "PRIVATE-TOKEN: $GITLAB_TOKEN" -O ${api}/generic/${pkg.name}/${version}/<file>`,
      helm: `helm install ${pkg.name} --version ${version} --repo ${api}/helm/stable`,
      golang: `go get ${pkg.name}@${version}`,
      rubygems: `gem install ${pkg.name} -v ${version} --source ${api}/rubygems`,
    }[pkg.type] || null;
  }

  // The view: a toolbar (the project, remembered; Ask GitLab again) over the project's registry.

  function PackagesView() {
    const projects = WB.pipelines.projects();
    const state = useResource(projects);
    if (!state.data) return html`<${Loaded} resource=${projects} skeleton="rows" failed="Couldn't load your projects" class="ci-page" />`;
    if (!state.data.projects.length) return html`<${G().NoProjects} />`;
    return html`<${Page} projects=${state.data.projects} />`;
  }

  function Page({ projects }) {
    const [project, choose] = WB.pipelines.useProject(PROJECT_KEY, projects);
    return html`<div class="ci-bar"><${G().ProjectSelect} projects=${projects} value=${project} onChange=${choose} /><div class="spacer"></div>
        <${ActButton} class="icon-button" icon="refresh" title="Ask GitLab again" task=${() => refresh(project)} /></div>
      <div class="ci-page"><${Loaded} resource=${registry(project)} class="ci-wrap" skeleton="rows" failed="Couldn't look through the registry">${(data) =>
        html`<${Registry} data=${data} project=${project} />`}<//></div>`;
  }

  function Registry({ data, project }) {
    const found = data.found.find((f) => f.project === project);
    if (!found) {
      return html`<div class="ci-calm"><p><b>${project.split('/').pop()}</b> has no packages or container images.</p>
        <p class="small">Packages a pipeline publishes to GitLab's registry show up here.</p></div>`;
    }
    return html`
      ${found.packages.length ? html`<div class="ci-h">Packages <span class="ci-h-n">${found.packages.length}</span></div>
        <div class="pk-list">${found.packages.map((pkg) => html`<${Package} key=${`${pkg.type}:${pkg.name}`} found=${found} pkg=${pkg} host=${data.host} />`)}</div>` : null}
      ${found.images.length ? html`<div class="ci-h">Container images <span class="ci-h-n">${found.images.length}</span></div>
        <div class="pk-list">${found.images.map((image) => html`<${Image} key=${image.id} found=${found} image=${image} />`)}</div>` : null}`;
  }

  function TypeTile({ type }) {
    const label = type in TYPES ? TYPES[type] : type;
    return html`<span class="pk-type" title=${type}>${label ? label.slice(0, 5) : html`<${G().Glyph} name="box" />`}</span>`;
  }

  // Copies `text`; the snippet's own button says Copied for a moment, other buttons a toast.
  function CopyButton({ text, snippet, class: className, title, children }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
      if (!copied) return undefined;
      const timer = setTimeout(() => setCopied(false), 1500);
      return () => clearTimeout(timer);
    }, [copied]);
    const copy = (event) => {
      event.stopPropagation();
      navigator.clipboard.writeText(text).then(() => (snippet ? setCopied(true) : WB.toast('Copied.')),
        () => WB.dialog({ title: 'Copy this', body: `<pre class="code">${WB.esc(text)}</pre>` }));
    };
    if (snippet) {
      return html`<button class=${`pk-copy${copied ? ' pk-done' : ''}`} onClick=${copy}>${copied
        ? html`<${WB.ui.Icon} name="check" />Copied` : html`<${G().Glyph} name="copy" />Copy`}</button>`;
    }
    return html`<button class=${className} title=${title} onClick=${copy}><${G().Glyph} name="copy" />${children}</button>`;
  }

  function Snippet({ line }) {
    if (!line) return html`<span></span>`;
    return html`<div class="pk-snippet" onClick=${(event) => event.stopPropagation()}><code title=${line}>${line}</code><${CopyButton} text=${line} snippet=${true} /></div>`;
  }

  const PipelineLink = ({ project, id }) => (id ? html`<a href=${`#pipelines/${encodeURIComponent(project)}/${id}`} title="The pipeline that built it">#${id}</a>` : null);

  function Package({ found, pkg, host }) {
    const [open, setOpen] = useState(false);
    const latest = pkg.versions[0];
    const count = pkg.versions.length;
    const by = latest.pipelineId ? html` by <${PipelineLink} project=${found.project} id=${latest.pipelineId} />${latest.ref ? html` on <${G().RefChip} name=${latest.ref} />` : null}`
      : latest.by ? ` by ${latest.by}` : null;
    const toggle = (event) => { if (!event.target.closest('a, button')) setOpen(!open); };
    return html`<div class=${`pk-item${open ? ' open' : ''}`}>
      <div class="pk-row" onClick=${toggle}><${TypeTile} type=${pkg.type} />
        <div class="pk-main"><div class="pk-name"><span title=${pkg.name}>${pkg.name}</span><span class="pk-ver">${latest.version}</span></div>
          <div class="pk-sub">${pkg.type === 'generic' ? 'generic · ' : ''}${count} version${count === 1 ? '' : 's'} · published <${Ago} at=${latest.at} />${by}</div></div>
        <${Snippet} line=${installLine(pkg, latest.version, host)} />
        <span class="pk-caret"><${G().Glyph} name="chev" /></span></div>
      ${open ? html`<div class="pk-versions"><div class="pk-vrow pk-vhead"><span>Version</span><span>Published</span><span>Built by</span><span></span></div>
        ${pkg.versions.map((v) => html`<${Version} key=${v.id} found=${found} pkg=${pkg} version=${v} host=${host} />`)}</div>` : null}</div>`;
  }

  // A tags or files list, asked again by Ask GitLab again while it's open.
  function useOpenList(resource) {
    useEffect(() => {
      openLists.add(resource);
      return () => openLists.delete(resource);
    }, [resource]);
  }

  function Version({ found, pkg, version, host }) {
    const [showFiles, setShowFiles] = useState(false);
    const line = installLine(pkg, version.version, host);
    const what = `${pkg.name} ${version.version}`;
    const remove = () => confirmDelete({ what, project: found.project, tag: false,
      run: () => WB.api('/api/packages/delete', { project: found.project, kind: 'version', id: version.id }) });
    return html`<div class="pk-vrow"><span class="pk-v">${version.version}</span><span class="muted"><${Ago} at=${version.at} /></span>
      <span>${version.pipelineId ? html`<${PipelineLink} project=${found.project} id=${version.pipelineId} />${version.ref ? html` · <${G().Sha} sha=${version.ref} />` : null}` : version.by || ''}</span>
      <span class="pk-acts">
        <button class="button small" onClick=${() => setShowFiles(!showFiles)}>${showFiles ? 'Hide files' : 'Files'}</button>
        ${line ? html`<${CopyButton} class="button small" text=${line} title=${line}>Install line<//>` : null}
        <button class="button small ci-danger" onClick=${remove}>Delete</button></span>
      ${showFiles ? html`<${Files} project=${found.project} id=${version.id} />` : null}
    </div>`;
  }

  function Files({ project, id }) {
    const resource = filesOf(project, id);
    useOpenList(resource);
    return html`<${Loaded} resource=${resource} class="pk-files" skeleton="line" failed="Couldn't list the files">${({ files }) => (files.length
      ? files.map((f) => html`<div class="pk-file" key=${f.id}><a href=${f.url} target="_blank" rel="noopener">${f.name}</a>
          <span class="muted">${size(f.size)}</span>${f.sha256 ? html`<span class="ci-sha" title=${`sha256 ${f.sha256}`}>${f.sha256.slice(0, 12)}</span>` : null}</div>`)
      : html`<span class="muted">No files.</span>`)}<//>`;
  }

  function Image({ found, image }) {
    const [open, setOpen] = useState(false);
    const toggle = (event) => { if (!event.target.closest('a, button')) setOpen(!open); };
    return html`<div class=${`pk-item${open ? ' open' : ''}`}>
      <div class="pk-row" onClick=${toggle}><span class="pk-type"><${G().Glyph} name="layers" /></span>
        <div class="pk-main"><div class="pk-name"><span title=${image.path}>${image.path}</span></div>
          <div class="pk-sub">${image.tags} tag${image.tags === 1 ? '' : 's'}${image.at ? html` · made <${Ago} at=${image.at} />` : null}</div></div>
        <${Snippet} line=${image.location ? `docker pull ${image.location}` : ''} />
        <span class="pk-caret"><${G().Glyph} name="chev" /></span></div>
      ${open ? html`<${Tags} found=${found} image=${image} />` : null}</div>`;
  }

  function Tags({ found, image }) {
    const resource = tagsOf(found.project, image.id);
    useOpenList(resource);
    return html`<${Loaded} resource=${resource} class="pk-versions" skeleton="line" failed="Couldn't list the tags">${({ tags, more }) => (!tags.length
      ? html`<p class="muted ci-pad">No tags.</p>`
      : html`<div class="pk-vrow pk-vhead"><span>Tag</span><span>Pushed</span><span>Size · digest</span><span></span></div>
        ${tags.map((tag) => html`<${Tag} key=${tag.name} found=${found} image=${image} tag=${tag} resource=${resource} />`)}
        ${more ? html`<div class="pk-more">And ${more} older tag${more === 1 ? '' : 's'}: see them on GitLab.</div>` : null}`)}<//>`;
  }

  function Tag({ found, image, tag, resource }) {
    const pull = `docker pull ${tag.location || `${image.location}:${tag.name}`}`;
    const remove = () => confirmDelete({ what: `${image.path}:${tag.name}`, project: found.project, tag: true, also: resource,
      run: () => WB.api('/api/packages/delete', { project: found.project, kind: 'tag', repo: image.id, tag: tag.name }) });
    return html`<div class="pk-vrow"><span class="pk-v" title=${tag.name}>${tag.name}</span><span class="muted">${tag.at ? html`<${Ago} at=${tag.at} />` : null}</span>
      <span class="muted">${size(tag.size)}${tag.digest ? html` · <span class="ci-sha" title=${tag.digest}>${tag.digest.replace('sha256:', '').slice(0, 12)}</span>` : null}</span>
      <span class="pk-acts"><${CopyButton} class="button small" text=${pull} title=${pull}>docker pull<//>
        <button class="button small ci-danger" onClick=${remove}>Delete</button></span></div>`;
  }

  // Asks first, naming exactly what goes; once gone, the registry (and the tags it was in) are asked again.
  function confirmDelete({ what, project, tag, also, run }) {
    WB.dialog({
      title: `Delete ${what}?`,
      body: `<p>Deletes <code>${WB.esc(what)}</code> from ${WB.esc(project)}'s ${tag ? 'container registry' : 'package registry'} on GitLab, for everyone.</p>
        <p class="muted small">${tag ? 'Anything that pulls this tag will fail until it is pushed again.' : 'Anything that installs this version will fail. It can only come back by publishing it again.'}</p>`,
      actions: [{
        label: 'Delete',
        busyLabel: 'Deleting…',
        danger: true,
        run: async () => {
          await run();
          WB.toast(`Deleted <code>${WB.esc(what)}</code>.`);
          askFresh.add(project);
          await Promise.all([registry(project).reload(), also?.reload()].filter(Boolean).map((asked) => asked.catch((error) => WB.quiet(error, 'asking the registry again'))));
        },
      }],
    });
  }

  WB.registerView('packages', { component: PackagesView });
})();
