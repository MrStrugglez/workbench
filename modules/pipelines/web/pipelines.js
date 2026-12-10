// The Pipelines view, one project at a time (picked in the toolbar like the Board's, remembered): at #pipelines its
// default branch's health, what's running now and its recent pipelines by day, All or Mine (pipeline-list.js); at
// #pipelines/<project>/<id> one pipeline (pipeline-graph.js); Run pipeline. The projects are the Board's: those with
// tickets of yours and your clones. What it shows comes from WB.pipelines' pieces, so what was seen before draws at
// once while GitLab is asked again, and it's asked again every few seconds while something runs.

(() => {
  const { html, useState, useEffect, useResource, useEvent, Loaded, ActButton, Ago, Icon } = WB.ui;
  const WHO_KEY = 'workbench.pipelines.who';
  const PROJECT_KEY = 'workbench.pipelines.project';
  const G = () => WB.pipelineGraph;

  // #pipelines/<project, encoded>/<id> → { project, id }, else null.
  function address(hash) {
    const found = hash.match(/^pipelines\/([^/]+)\/(\d+)$/);
    return found ? { project: decodeURIComponent(found[1]), id: Number(found[2]) } : null;
  }

  function PipelinesView({ hash }) {
    const projects = WB.pipelines.projects();
    const state = useResource(projects);
    if (!state.data) return html`<${Loaded} resource=${projects} skeleton="rows" failed="Couldn't load your projects" class="ci-page" />`;
    if (!state.data.projects.length) return html`<${G().NoProjects} />`;
    return html`<${Page} projects=${state.data.projects} at=${address(hash)} />`;
  }

  function Page({ projects, at }) {
    const [remembered, choose] = WB.pipelines.useProject(PROJECT_KEY, projects, WB.selectedTicket?.()?.project);
    const project = at && projects.includes(at.project) ? at.project : remembered;
    const [who, setWho] = useState(localStorage.getItem(WHO_KEY) || 'all');
    const [filter, setFilter] = useState('');
    const list = WB.pipelines.list(project, who);
    const resource = at ? WB.pipelines.one(at.project, at.id) : list;
    const listed = useResource(list).data;

    useEffect(() => { if (listed?.me) G().setMe(listed.me); }, [listed?.me]);
    useEvent('pipeline-changed', () => resource.reload().catch((error) => WB.quiet(error, 'asking for pipelines again')));

    const pick = (value) => {
      choose(value);
      if (at) location.hash = '#pipelines';
    };
    const pickWho = (value) => {
      setWho(value);
      localStorage.setItem(WHO_KEY, value);
    };
    const run = () => WB.pipelineRun.open({ project, projects, ref: listed?.health?.branch || '',
      started: () => setTimeout(() => resource.reload().catch((error) => WB.quiet(error, 'asking for pipelines again')), 800) });
    return html`
      <div class="ci-bar">
        <${G().ProjectSelect} projects=${projects} value=${project} onChange=${pick} />
        ${at ? null : html`<div class="seg" role="group" aria-label="Whose pipelines">${[['all', 'All'], ['mine', 'Mine']].map(([key, label]) =>
          html`<button key=${key} data-ci-who=${key} class=${who === key ? 'on' : ''} onClick=${() => pickWho(key)}>${label}</button>`)}</div>`}
        <div class="spacer"></div>
        <${Note} resource=${resource} listing=${!at} />
        <button class="button primary" data-ci-run onClick=${run}><${Icon} name="plus" />Run pipeline</button>
        <${ActButton} class="icon-button" icon="refresh" title="Ask GitLab again" task=${() => resource.reload({ show: true })} />
      </div>
      <div class="ci-page">${at
        ? html`<${Detail} at=${at} resource=${resource} />`
        : html`<${Loaded} resource=${list} class="ci-wrap" skeleton="rows" failed="Couldn't load the pipelines">${(data) =>
          html`<${WB.pipelineList.List} data=${data} project=${project} who=${who} filter=${filter} setFilter=${setFilter} resource=${list} />`}<//>`}</div>`;
  }

  // When GitLab was last asked, and a live dot while something on the list runs.
  function Note({ resource, listing }) {
    const data = useResource(resource).data;
    const checked = WB.pipelines.checkedAt.value[resource.key];
    const running = listing && data?.pipelines?.some((p) => G().isRunning(p.status));
    return html`<span class="ci-bar-note">${running ? html`<span class="ci-live-dot"></span>` : null}${checked ? html`checked <${Ago} at=${checked} />` : null}</span>`;
  }

  function Detail({ at, resource }) {
    return html`<div class="ci-wrap">
      <div class="ci-crumb"><a href="#pipelines"><${Icon} name="back" /> ${at.project.split('/').pop()} pipelines</a></div>
      <${Loaded} resource=${resource} class="ci-detail" skeleton="cards" failed="Couldn't load the pipeline">${(detail) =>
        html`<${G().Pipeline} detail=${detail} resource=${resource} edit=${(fn) => resource.change(fn)} />`}<//></div>`;
  }

  WB.registerView('pipelines', { component: PipelinesView });
})();
