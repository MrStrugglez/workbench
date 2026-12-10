// Run and Tasks on the new ticket page: their tabs, and the old Run tab as both their screens until phases 7 and 8 build them.
// While the app runs, its tab also has Reload and Log.

(() => {
  const { html, useResource, Chips, ActButton } = WB.ui;
  const T = WB.tickets;
  const A = WB.appRun;

  const runsHere = (data, ws) => (ws?.folder ? A.runsIn(data, ws.folder) : []);
  const clock = (time) => new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  function useRunTab({ ws }) {
    const data = useResource(A.run).data;
    if (!ws) return {};
    if (ws.merged) return { fact: 'Not running', detail: 'merged', off: 'The ticket is merged' };
    const off = T.offUntilStarted(ws);
    const app = ws.folder ? A.appIn(data, ws.folder) : null;
    if (app?.state === 'starting') return { fact: 'Starting', tone: 'busy', detail: app.deviceName };
    if (app?.state === 'running') return { fact: app.deviceName, tone: 'ok', detail: app.config };
    if (app?.state === 'failed') return { fact: "Didn't start", tone: 'bad', detail: app.config, off };
    return { fact: 'Not running', detail: app?.config || 'choose a device', off };
  }

  // Beside the tab, so a reload never needs the screen.
  function Beside({ ws }) {
    const { data } = useResource(A.run);
    const app = ws?.folder ? A.appIn(data, ws.folder) : null;
    if (!A.isLive(app)) return null;
    return html`<span class="ar-beside">
      ${app.state === 'running' ? html`<${ActButton} class="button small" icon="refresh" title="Hot reload (R)" task=${() => A.send('reload')}>Reload<//>` : null}
      <button type="button" class="button small" title="The app's log (L)" onClick=${() => A.openLog(ws.folder, app.id)}>Log</button></span>`;
  }

  const TASK_STATES = { done: ['Passed', 'ok'], failed: ['Failed', 'bad'], stopped: ['Stopped', null] };

  function useTasksTab({ ws }) {
    const task = runsHere(useResource(A.run).data, ws).find((run) => run.kind === 'task');
    if (!ws) return {};
    const off = T.offUntilStarted(ws);
    if (!task) return { fact: 'None run', off };
    if (!A.isLive(task)) {
      const [word, tone] = TASK_STATES[task.state] || [task.state, null];
      return { fact: task.ended && task.state !== 'stopped' ? `${word} ${clock(task.ended)}` : word, tone, detail: A.taskName(task.label) };
    }
    const steps = task.steps || [];
    const now = steps.indexOf(task.step);
    if (steps.length < 2 || now < 0) return { fact: 'Running', tone: 'busy', detail: A.taskName(task.label) };
    return { fact: `Step ${now + 1} of ${steps.length}`, tone: 'busy',
             detail: html`<${Chips} label="Steps" items=${steps.map((step, n) => ({ name: A.taskName(step), state: n < now ? 'done' : n === now ? 'run' : 'wait' }))} />` };
  }

  const appHere = () => {
    const folder = WB.state.workspace?.folder;
    return folder ? A.appIn(A.run.get().data, folder) : null;
  };
  const send = (what) => {
    if (appHere()?.state === 'running') A.send(what).catch((error) => WB.toast(WB.esc(error.message), 'error'));
  };

  WB.fill('ticket.panels', { id: 'run', order: 40, label: 'Run', press: 'd', size: 'full', screen: A.RunTab, beside: Beside, useTab: useRunTab });
  WB.fill('ticket.panels', { id: 'tasks', order: 60, label: 'Tasks', press: 't', size: 'full', screen: A.RunTab, useTab: useTasksTab });
  WB.fill('ticket.keys', { id: 'run', order: 60, keys: [
    { press: 'r', beside: true, label: 'Hot reload', run: () => send('reload') },
    { press: 'R', beside: true, show: '⇧R', label: 'Hot restart', run: () => send('restart') },
    { press: 'l', beside: true, label: "The app's log", run: () => { if (WB.state.workspace?.folder) A.openLog(WB.state.workspace.folder); } },
  ] });
})();
