// A job, in a drawer from the right over whatever page opened it: its top (job-head.js) and its log (job-log.js), which
// a failed job opens at the failing line with Ask Claude beside it. The log sits under a dark bar (line count, Jump to
// error, find with next / previous, fold all, Copy, Raw) and streams every few seconds while the job runs; the drawer
// asks for the job and the start of its log side by side. WB.jobDrawer.open({ project, id }), close(); it emits
// 'pipeline-changed' after an action, or when the job ends, so the page under it looks again.

(() => {
  const { html, useState, useRef, useEffect, useResource, useEvery, StaleNote } = WB.ui;
  const EVERY_MS = 3000;
  const RUNNING = ['created', 'pending', 'preparing', 'waiting_for_resource', 'running', 'scheduled', 'canceling'];
  const FINAL = ['success', 'failed', 'canceled', 'skipped'];
  let shown = null;

  function open({ project, id }) {
    close();
    const element = document.createElement('div');
    element.className = 'jd';
    document.body.append(element);
    const stop = WB.ui.mount(element, JobDrawer, { project, id: Number(id) }, 'the job drawer');
    shown = { element, stop };
  }

  function close() {
    if (!shown) return;
    shown.stop();
    shown.element.remove();
    shown = null;
  }

  // Only a job that's over (not one waiting to be played) has a log that won't change, which the server may keep.
  const askLog = (project, id, from, done) => WB.api(`/api/pipelines/log?project=${encodeURIComponent(project)}&id=${id}&from=${from}${done ? '&done=1' : ''}`);

  function JobDrawer({ project, id }) {
    const resource = WB.pipelines.job(project, id);
    const state = useResource(resource);
    const [, setTick] = useState(0);
    const log = useRef(null);
    const status = state.data?.job.status;
    const was = useRef(null);

    useEffect(() => {
      const onKey = (event) => {
        if (event.key === 'Escape' && !document.querySelector('.backdrop')) close();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => {
      if (was.current && RUNNING.includes(was.current) && status && !RUNNING.includes(status)) WB.emit('pipeline-changed');
      was.current = status;
    }, [status]);

    // Sent to the ticket's chat (or a general chat); the drawer closes once a chat opened.
    const ask = async (what, extra = {}) => {
      if (await WB.pipelineGraph.askClaude({ project, id, what, ...extra })) close();
    };
    const { Head, Extra } = WB.jobDrawer;
    return html`<div class="jd-scrim" onClick=${close}></div><aside class="jd-panel" role="dialog" aria-label="Job">
      <${Head} state=${state} project=${project} id=${id} resource=${resource} log=${log.current} ask=${ask} close=${close} />
      <div class="jd-body">
        ${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => resource.reload({ show: true })} />` : null}
        ${state.data ? html`<${Extra} data=${state.data} ask=${ask} />` : html`<div class="jd-extra" hidden></div>`}
        <${Log} project=${project} id=${id} data=${state.data} logRef=${log} ask=${ask} changed=${() => setTick((n) => n + 1)} />
      </div></aside>`;
  }

  // A fresh log view when the job is first known, and when its status changes to failed (to mark the error) or to
  // running again (it starts over).
  function useGeneration(status) {
    const seen = useRef({ n: 0, status: undefined });
    if (status && status !== seen.current.status) {
      if (seen.current.status !== undefined && (status === 'failed' || RUNNING.includes(status))) seen.current.n += 1;
      seen.current.status = status;
    }
    return seen.current.n;
  }

  function Log({ project, id, data, logRef, ask, changed }) {
    const job = data?.job;
    const generation = useGeneration(job?.status);
    const place = useRef(null);
    const input = useRef(null);
    const io = useRef({ next: 0, busy: false, again: false, early: null, view: null, jumped: false });
    const latest = useRef(data);
    latest.current = data;
    const [cut, setCut] = useState(false);
    const [failure, setFailure] = useState(null);
    const [found, setFound] = useState('');

    async function pull() {
      const now = io.current;
      if (!now.view) return;
      if (now.busy) {
        now.again = true;
        return;
      }
      now.busy = true;
      const view = now.view;
      const { job: current, tests } = latest.current;
      const done = FINAL.includes(current.status);
      const asked = now.early || askLog(project, id, now.next, done);
      now.early = null;
      try {
        const part = await asked;
        if (view !== now.view) return;
        if (part.reset && now.next) view.reset();
        if (part.cut) setCut(true);
        now.next = part.next;
        view.add(part.text, done);
        if (!now.jumped && done && current.status === 'failed' && !tests.length && view.jumpToError()) now.jumped = true;
        setFailure(null);
        changed();
      } catch (error) {
        if (error.kind !== 'aborted') setFailure(error);
      } finally {
        now.busy = false;
        if (now.again) {
          now.again = false;
          pull();
        }
      }
    }

    // The start of the log is asked for at once, beside the job.
    useEffect(() => {
      io.current.early = askLog(project, id, 0, false);
      io.current.early.catch((error) => WB.quiet(error, 'asking for the start of the log'));
    }, []);

    useEffect(() => {
      if (!job) return;
      const view = WB.jobLog.view(place.current, { failed: job.status === 'failed', onAsk: (line, button) => WB.act(button, () => ask('error', { line })) });
      Object.assign(io.current, { view, next: 0, jumped: false });
      logRef.current = view;
      changed();
    }, [generation, Boolean(job)]);

    useEffect(() => {
      if (job) pull();
    }, [generation, job?.status]);

    useEvery(job && RUNNING.includes(job.status) ? EVERY_MS : null, pull);

    const view = io.current.view;
    const lines = view?.lines() || 0;
    const find = (step) => setFound(view ? view.find(input.current.value, step) : '');
    const onFind = (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      find(event.shiftKey ? -1 : 1);
    };
    return html`
      <div class="jd-logbar">
        <span class="jd-logname">Log</span><${LogInfo} lines=${lines} running=${job && RUNNING.includes(job.status)} failure=${failure} retry=${pull} />
        <div class="spacer"></div>
        <${LogButtons} view=${view} job=${job} input=${input} find=${find} onFind=${onFind} found=${found} changed=${changed} />
      </div>
      ${cut ? html`<p class="jd-cut">The log is long: only its end is shown. Raw has all of it.</p>` : null}
      <div class="jd-log" key=${generation} ref=${place} onClick=${changed}></div>`;
  }

  function LogInfo({ lines, running, failure, retry }) {
    if (failure) {
      return html`<span class="jd-loginfo" title=${failure.message}>couldn't load the log · <button class="link-button small" onClick=${retry}>Retry</button></span>`;
    }
    return html`<span class="jd-loginfo">${lines ? `${lines.toLocaleString()} line${lines === 1 ? '' : 's'}` : running ? 'waiting for output…' : 'empty'}</span>`;
  }

  function LogButtons({ view, job, input, find, onFind, found, changed }) {
    const { Glyph } = WB.pipelineGraph;
    const anyOpen = view?.anyOpen();
    const copy = (event) => {
      const button = event.currentTarget;
      navigator.clipboard.writeText(view?.text() || '').then(() => WB.toast('Copied the log.'), () => WB.toast("Couldn't copy the log.", 'error'));
      button.blur();
    };
    return html`
      <button class="jd-logbtn jd-err" hidden=${!view?.hasError()} onClick=${() => { view?.jumpToError(); changed(); }}><${Glyph} name="down" />Jump to error</button>
      <label class="jd-find"><${Glyph} name="search" /><input type="search" placeholder="Find" aria-label="Find in the log" ref=${input} onKeyDown=${onFind} /><small>${found}</small>
        <button class="jd-logbtn jd-icon" title="Previous" onClick=${(event) => { event.preventDefault(); find(-1); }}><${Glyph} name="up" /></button><button
          class="jd-logbtn jd-icon" title="Next (Enter)" onClick=${(event) => { event.preventDefault(); find(1); }}><${Glyph} name="down" /></button></label>
      <button class="jd-logbtn" hidden=${!view?.sections()} title=${anyOpen ? 'Fold every section' : 'Open every section'}
        onClick=${() => { view?.foldAll(view.anyOpen()); changed(); }}><${Glyph} name=${anyOpen ? 'up' : 'down'} />${anyOpen ? 'Collapse all' : 'Expand all'}</button>
      <button class="jd-logbtn" title="Copy the whole log" onClick=${copy}><${Glyph} name="copy" />Copy</button>
      <a class="jd-logbtn" hidden=${!job?.webUrl} href=${job?.webUrl ? `${job.webUrl}/raw` : null} target="_blank" rel="noopener" title="The raw log on GitLab"><${Glyph} name="ext" />Raw</a>`;
  }

  Object.assign(WB.jobDrawer, { open, close });
})();
