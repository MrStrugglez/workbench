// Starting things by hand: Run pipeline (a project, a branch or tag, variables) and running a manual job with
// variables. Both dialogs share the variables' rows (a component in the dialog, gone with it). WB.pipelineRun.open({
// project, projects, ref, started? }) opens the pipeline it started (or calls started(pipeline) instead);
// playWith({ project, id, name, stage, done }) asks, naming the job, before it runs it (a manual job is often a deploy).

(() => {
  const { html, useState, Icon } = WB.ui;
  let nextRow = 1;

  // The rows' inputs aren't held by the component: the dialog's action reads them when pressed.
  function Variables({ label }) {
    const [rows, setRows] = useState([0]);
    return html`<div class="ci-vars"><p class="muted small">${label}</p><div class="ci-var-rows">${rows.map((row) => html`
      <div class="ci-var" key=${row}><input class="form-control" name="key" placeholder="NAME" spellcheck="false" autocomplete="off" />
        <input class="form-control" name="value" placeholder="value" spellcheck="false" autocomplete="off" />
        <button class="icon-button" title="Remove" onClick=${() => setRows(rows.filter((r) => r !== row))}><${Icon} name="x" /></button></div>`)}</div>
      <button class="link-button" onClick=${() => setRows([...rows, nextRow++])}>+ Add a variable</button></div>`;
  }

  function readVariables(element) {
    return [...element.querySelectorAll('.ci-var')].map((row) => ({
      key: row.querySelector('[name="key"]').value.trim(),
      value: row.querySelector('[name="value"]').value,
    })).filter((v) => v.key || v.value);
  }

  // Draws the rows into the dialog's place for them, and takes them out once the dialog has closed.
  function mountVariables(handle, label) {
    const place = handle.element.querySelector('[data-ci-vars]');
    const stop = WB.ui.mount(place, Variables, { label }, 'the variables');
    const watcher = new MutationObserver(() => {
      if (handle.element.isConnected) return;
      watcher.disconnect();
      stop();
    });
    watcher.observe(document.body, { childList: true });
  }

  function open({ project, projects = [project], ref = '', started: onStarted }) {
    const choices = projects.filter(Boolean);
    const handle = WB.dialog({
      title: 'Run a pipeline',
      body: `<label class="ci-field"${choices.length < 2 ? ' hidden' : ''}><span class="muted small">Project</span>
          <select class="form-control" name="project">${choices.map((p) => `<option${p === project ? ' selected' : ''}>${WB.esc(p)}</option>`).join('')}</select></label>
        <label class="ci-field"><span class="muted small">Branch or tag</span>
          <input class="form-control" name="ref" value="${WB.esc(ref)}" placeholder="main" spellcheck="false" autocomplete="off"></label>
        <div data-ci-vars></div>`,
      actions: [{
        label: 'Run pipeline',
        busyLabel: 'Starting…',
        primary: true,
        run: async ({ element }) => {
          const chosen = element.querySelector('[name="project"]').value;
          const started = await WB.api('/api/pipelines/run', {
            project: chosen, ref: element.querySelector('[name="ref"]').value.trim(), variables: readVariables(element),
          });
          WB.toast(`Started pipeline #${started.id} on <code>${WB.esc(started.ref)}</code>. You'll hear when it ends.`);
          WB.emit('pipeline-changed');
          WB.emit('pipelines-watching');
          if (onStarted) onStarted(started);
          else location.hash = `#pipelines/${encodeURIComponent(chosen)}/${started.id}`;
        },
      }],
    });
    mountVariables(handle, 'Variables');
    handle.element.querySelector('[name="ref"]').focus();
  }

  function playWith({ project, id, name, stage, done }) {
    const handle = WB.dialog({
      title: `Run ${name}?`,
      body: `<p>Runs the manual job <b>${WB.esc(name)}</b>${stage ? ` (stage ${WB.esc(stage)})` : ''} in ${WB.esc(project)}.</p>
        <div data-ci-vars></div>`,
      actions: [{
        label: 'Run job',
        busyLabel: 'Starting…',
        primary: true,
        run: async ({ element }) => {
          await WB.api('/api/pipelines/act', { project, kind: 'job', id, action: 'play', variables: readVariables(element) });
          WB.toast(`Started ${WB.esc(name)}.`);
          WB.emit('pipeline-changed');
          done?.();
        },
      }],
    });
    mountVariables(handle, 'Variables, if it needs any');
  }

  WB.pipelineRun = { open, playWith, mountVariables, readVariables };
})();
