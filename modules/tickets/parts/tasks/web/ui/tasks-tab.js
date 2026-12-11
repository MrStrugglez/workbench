// Tasks' tab in the ticket's top bar (docs/ticket-revamp/specs/page.md, "Shows"): the live run, else the latest: "None run", "Step 2 of 5"
// with the steps as chips, "Passed 14:02" or "Failed 14:02", "Stopped"; the task's name under it. T opens the screen.

(() => {
  const { html, useResource, Chips } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const U = T.tasksUi;
  const W = WB.tasksWords;
  const TONE = { done: 'ok', failed: 'bad', running: 'busy' };

  function useTab({ ticket, ws }) {
    const runs = useResource(S.runs(ticket)).data?.runs || [];
    if (!ws) return {};
    const run = runs.find(S.live) || runs[0];
    if (!run) return { fact: 'None run' };
    const name = W.tabName(run.label);
    if (S.live(run)) {
      const steps = run.steps || [];
      if (steps.length < 2) return { fact: 'Running', tone: 'busy', detail: name };
      return { fact: `Step ${(run.now ?? 0) + 1} of ${steps.length}`, tone: 'busy', detail: html`<${Chips} label=${name} items=${W.chips(run)} />` };
    }
    const word = W.stateWord(run);
    return { fact: run.state === 'stopped' ? word : `${word} ${W.clock(run.ended || run.started)}`, tone: TONE[run.state], detail: name };
  }

  WB.fill('ticket.panels', { id: 'tasks', order: 60, label: 'Tasks', press: 't', screen: U.Screen, useTab });
})();
