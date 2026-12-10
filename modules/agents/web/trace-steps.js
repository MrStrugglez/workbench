// A trace's turns, folded: each with the tool calls it made, how long they took and which failed, and subagents as
// their own blue cards at the call that started them. Chats are green and subagents blue, as on the map. A file step
// opens the file beside the trace.

(() => {
  const { html, Icon } = WB.ui;
  const A = WB.agents;

  const STATUS = {
    done: ['✓', 'Finished'], working: ['', 'Working'], interrupted: ['■', 'Stopped by you'], stopped: ['–', 'Ended without a reply'],
  };

  const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
  const MARKDOWN = /\.(md|markdown|mdx)$/i;
  const FileGlyph = ({ path }) => html`<span class=${`file-glyph fg-${IMAGE.test(path) ? 'img' : MARKDOWN.test(path) ? 'md' : 'txt'}`} aria-hidden="true"></span>`;
  Object.assign(A, { IMAGE, MARKDOWN, FileGlyph });

  const calls = (steps) => steps.filter((s) => s.id).length;
  const stamp = (at) => new Date(at).toLocaleString();
  const Chevron = ({ open }) => html`<span class=${`chev${open ? '' : ' collapsed'}`}><${Icon} name="chevron" /></span>`;
  const When = ({ at, took }) => html`<span class="tr-time" title=${stamp(at)}>${A.clock(at)}</span><span class="tr-dur">${took}</span>`;
  // Steps without a call id (a reply, a compaction) are keyed by where they sit.
  const stepKey = (step, i) => step.id || `${step.kind}-${step.at}-${i}`;

  // Everything a step list needs from the trace around it.
  //   ctx: { sessionId, subOpen, toggleSub(stepId, open), preview(path) }
  function Steps({ steps, ctx, none }) {
    if (!steps.length) return html`<div class="tr-step muted">${none}</div>`;
    return steps.map((step, i) => html`<${Step} key=${stepKey(step, i)} step=${step} ctx=${ctx} />`);
  }

  function Step({ step, ctx }) {
    if (step.kind === 'compact') return html`<div class="tr-step tr-note">${step.label}</div>`;
    if (step.kind === 'write') {
      return html`<div class="tr-step tr-reply" title=${step.label}><span class="tr-kind k-write"></span><span class="tr-label">${step.label}</span></div>`;
    }
    const sub = step.subagent;
    const took = step.end != null ? A.duration(step.end - step.at) : '';
    const error = step.error ? html`<pre class="tr-error">${step.error}</pre>` : null;
    if (sub) return html`<${SubCard} step=${step} sub=${sub} took=${took} error=${error} ctx=${ctx} />`;
    const mark = step.running ? html`<span class="spinner"></span>` : step.error ? html`<span class="tr-x">✕</span>`
      : step.interrupted ? html`<span class="muted">■</span>` : null;
    const label = step.file
      ? html`<button type="button" class="tr-label tr-file" title=${`Preview ${step.file}`} onClick=${() => ctx.preview(step.file)}><${FileGlyph} path=${step.file} />${step.label}</button>`
      : html`<span class="tr-label" title=${step.label}>${step.label}</span>`;
    return html`<div class=${`tr-step${step.error ? ' failed' : ''}`}>
      <span class="tr-kind k-${step.kind}" title=${step.name || step.kind}></span>
      ${label}
      <span class="tr-step-mark">${mark}</span>
      <${When} at=${step.at} took=${took} />
    </div>${error}`;
  }

  // A subagent inside a chat's trace: its own blue card, so it's clear where it starts and ends.
  function SubCard({ step, sub, took, error, ctx }) {
    const open = ctx.subOpen[step.id] ?? sub.status === 'working';
    const count = calls(sub.steps);
    const failed = sub.steps.filter((s) => s.error).length + A.subFailures(sub.steps);
    const status = sub.status === 'working' ? html`<span class="spinner"></span>`
      : failed ? html`<span class="tr-badge bad">${failed} failed</span>` : sub.status === 'done' ? html`<span class="tr-ok">✓</span>` : null;
    return html`<div class=${`tr-subcard${open ? ' open' : ''}${sub.status === 'working' ? ' tr-live' : ''}`}>
      <button type="button" class="tr-subcard-head" aria-expanded=${open ? 'true' : 'false'} onClick=${() => ctx.toggleSub(step.id, !open)}>
        <${Chevron} open=${open} />
        <${A.Orb} kind="sub" mood=${sub.status === 'working' ? 'tool' : 'idle'} id=${`${ctx.sessionId}/${sub.id}`} />
        <span class="kind-tag k-sub">${sub.type || 'Subagent'}</span>
        <span class="tr-subcard-title" title=${sub.title || ''}>${sub.title || 'Subagent'}</span>
        <span class="tr-badge">${A.plural(count, 'call')}</span>
        ${status}
        <${When} at=${step.at} took=${took} />
      </button>
      ${error}
      ${open ? html`<div class="tr-subcard-body"><${Steps} steps=${sub.steps} ctx=${ctx} none="No tool calls yet." />
        <a class="tr-subcard-open" href=${`#agents/${ctx.sessionId}/${sub.id}`}>Open this subagent on its own →</a></div>` : null}
    </div>`;
  }

  A.Turn = function Turn({ turn, open, onToggle, ctx }) {
    const [mark, word] = STATUS[turn.status] || STATUS.stopped;
    const failures = turn.failures + A.subFailures(turn.steps);
    const count = calls(turn.steps);
    return html`<div class=${`tr-turn st-${turn.status}${failures ? ' has-fail' : ''}`}>
      <button type="button" class="tr-turn-head" aria-expanded=${open ? 'true' : 'false'} onClick=${onToggle}>
        <${Chevron} open=${open} />
        <span class=${`tr-mark st-${turn.status}`} title=${word}>${turn.status === 'working' ? html`<span class="spinner"></span>` : mark}</span>
        <span class="tr-prompt" title=${turn.prompt || ''}>${turn.prompt || html`<span class="muted">Carried on</span>`}</span>
        ${failures ? html`<span class="tr-badge bad">${failures} failed</span>` : null}
        <span class="tr-badge">${A.plural(count, 'call')}</span>
        <${When} at=${turn.at} took=${A.duration(turn.end - turn.at)} />
      </button>
      ${open ? html`<div class="tr-steps">${turn.prompt ? html`<div class="tr-ask">${turn.prompt}</div>` : null}<${Steps} steps=${turn.steps} ctx=${ctx} none="No tool calls." /></div>` : null}
    </div>`;
  };
})();
