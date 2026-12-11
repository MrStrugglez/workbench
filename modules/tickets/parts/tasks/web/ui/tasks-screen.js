// The Tasks screen (docs/ticket-revamp/specs/tasks.md): finding and running first; Change tasks, a task's steps and what saving changes are
// pages of it, one back at a time (Back or Escape), and your changes stay while you go back and forth. Running asks first where the server
// says so: the question shows under the pressed button, and the log opens on the new run.

(() => {
  const { html, useResource, useEscape, Loaded } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const E = T.tasksEdit;
  const U = T.tasksUi;
  const D = WB.tasksDraft;
  const PAGE_ESCAPE = 35;

  function Screen({ ticket }) {
    const screen = S.screen(ticket);
    const page = E.page(ticket).value;
    const draft = E.draft(ticket).value;
    const running = U.useRunning(ticket);
    useResource(S.runs(ticket));
    useEscape(page !== 'list' ? PAGE_ESCAPE : null, () => E.back(ticket));
    return html`<div class="tk-screen">
      <${Loaded} resource=${screen} skeleton="rows">${(data) => {
        if (page === 'list' || !data.where.folder || data.file?.error) {
          return html`<${U.List} ticket=${ticket} data=${data} runTask=${running.runTask} edited=${D.changed(draft)} />`;
        }
        if (page === 'change') return html`<${U.Change} ticket=${ticket} data=${data} />`;
        if (page === 'save') return html`<${U.Save} ticket=${ticket} data=${data} />`;
        return html`<${U.Edit} ticket=${ticket} data=${data} />`;
      }}<//>
      ${running.asking && page === 'list' ? html`<${U.Ask} question=${running.asking.question} anchor=${running.asking.anchor} yes=${running.yes} no=${running.no} />` : null}</div>`;
  }

  U.Screen = Screen;
})();
