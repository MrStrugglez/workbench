// The chat log: what you sent, Claude's replies and thoughts, its tool calls with their results, notices, and the
// block it's writing now (chat-events.js keeps the list; prompts and questions are chat-cards.js's). While a chat's
// history comes in it shows a waiting skeleton. It follows new text until you scroll up, and again once you scroll
// back to the bottom; whenever the log comes back into view it goes to the bottom.

(() => {
  const { html, Component, Html, Icon, Skeleton, useEffect, useLayoutEffect, useMemo, useState } = WB.ui;
  const panel = WB.chatPanel;
  const FILE_TOOLS = ['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'];
  const log = () => WB.$('chat-log');

  // Tools

  function toolSummary(name, input) {
    switch (name) {
      case 'Bash': return input.command;
      case 'Read': case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit': return panel.relative(input.file_path || input.notebook_path);
      case 'Glob': return input.pattern;
      case 'Grep': return `${input.pattern}${input.path ? ` in ${panel.relative(input.path)}` : ''}`;
      case 'WebFetch': return input.url;
      case 'WebSearch': return input.query;
      case 'Task': case 'Agent': return input.description;
      case 'TodoWrite': return 'Updated its to-do list';
      case 'Skill': return input.skill || input.command;
      default: return '';
    }
  }

  // A file tool's path is a link: it previews the image or Markdown file, or opens the file in VS Code (file-links.js).
  function ToolSummary({ name, input }) {
    const file = FILE_TOOLS.includes(name) && (input.file_path || input.notebook_path);
    if (!file) return toolSummary(name, input);
    return html`<a class="file-link" href="#" data-file=${file} data-line=${input.offset || ''} data-column="" title=${file}>${panel.relative(file)}</a>`;
  }

  const lines = (text) => String(text ?? '').split('\n');

  function EditDiff({ before, after }) {
    return html`<div class="edit-diff">${lines(before).map((line) => html`<div class="del">- ${line}</div>`)}${lines(after).map((line) => html`<div class="add">+ ${line}</div>`)}</div>`;
  }

  // A tool's input as the chat shows it; null when there's nothing worth showing.
  function ToolInput({ name, input }) {
    switch (name) {
      case 'Bash': return html`<pre class="code">${input.command}</pre>`;
      case 'Edit': return html`<${EditDiff} before=${input.old_string} after=${input.new_string} />`;
      case 'MultiEdit': return (input.edits || []).map((edit) => html`<${EditDiff} before=${edit.old_string} after=${edit.new_string} />`);
      case 'Write': return html`<pre class="code">${input.content}</pre>`;
      case 'Read': case 'Glob': case 'Grep': case 'WebSearch': case 'WebFetch': return null;
      default: return html`<pre class="code">${JSON.stringify(input, null, 2)}</pre>`;
    }
  }
  const showsInput = (name) => !['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch'].includes(name);

  const TODO_MARKS = { completed: '☑', in_progress: '▶' };

  // A tool without a result spins only while its turn goes on: one that never got one (a stop, a lost connection) would spin
  // for ever, and a spinner in a long log costs the whole page every frame.
  function Tool({ event, result, open }) {
    const input = event.input || {};
    const status = !result ? (open ? html`<span class="spinner"></span>` : html`<span class="muted" title="No result">–</span>`)
      : result.isError ? html`<span class="error-text">✕</span>` : html`<span class="ok-text">✓</span>`;
    return html`<details class=${`tool${result?.isError ? ' failed' : ''}`} data-tool=${event.toolUseId}>
      <summary><${Icon} name="chevron" /><span class="tool-name">${event.name}</span>
        <span class="tool-summary"><${ToolSummary} name=${event.name} input=${input} /></span><span class="tool-status">${status}</span></summary>
      <div class="tool-details">
        ${event.name === 'TodoWrite' && Array.isArray(input.todos)
          ? html`<ul class="todos">${input.todos.map((todo) => html`<li class=${todo.status}>${TODO_MARKS[todo.status] || '☐'} ${todo.content}</li>`)}</ul>`
          : html`<${ToolInput} name=${event.name} input=${input} />`}
        ${result?.text?.trim() ? html`<pre class=${`result${result.isError ? ' error' : ''}`}>${result.text}</pre>` : null}
      </div>
    </details>`;
  }

  // What you sent

  // A sent message drawn by the first chat.userText fill that draws it (one that links what the message carried, say).
  function userTextHtml(text, refs) {
    for (const item of WB.slotItems('chat.userText')) {
      const made = WB.callFill('chat.userText', item, 'html', text || '', refs || []);
      if (typeof made === 'string') return made;
    }
    return WB.esc(text || '').replaceAll('\n', '<br>');
  }

  // A review message is your own review, colleagues' threads from GitLab, or a request for Claude's own review.
  const reviewKind = (text) => (text.startsWith('GitLab feedback') ? 'GitLab feedback' : text.startsWith('Self-review') ? 'Self-review' : 'Review');

  // Any message you sent in a Workbench chat can be sent again as it was, text and images.
  function Rerun({ event }) {
    const again = () => WB.sendToChat(event.text || '', event.images || [], event.refs || [])
      .catch((error) => WB.quiet(error, 'sending a message again'));
    return html`<button type="button" class="rerun" title="Run again" onClick=${again}><${Icon} name="refresh" /></button>`;
  }

  function User({ event, latest }) {
    const text = event.text || '';
    const body = useMemo(() => (event.source === 'review' || event.source === 'start' ? WB.markdown(text) : userTextHtml(text, event.refs)), [event]);
    if (event.source === 'review' || event.source === 'start') {
      return html`<details class=${`msg user collapsible${latest ? ' latest' : ''}`}>
        <summary><${Rerun} event=${event} /><span class="bubble-tag">${event.source === 'review' ? reviewKind(text) : 'Start'}</span>${text.split('\n')[0]}</summary>
        <${Html} class="markdown" html=${body} /><${WB.images.Shots} ids=${event.images} /></details>`;
    }
    return html`<div class=${`msg user${latest ? ' latest' : ''}`}><${Rerun} event=${event} /><${WB.images.Shots} ids=${event.images} /><${Html} tag="span" class="msg-text" html=${body} /></div>`;
  }

  // One entry

  const modeLabel = (mode) => [...WB.$('chat-mode').options].find((option) => option.value === mode)?.textContent || mode;

  function draw({ kind, event, result, answered }, latest, open) {
    switch (kind) {
      case 'user': return html`<${User} event=${event} latest=${latest} />`;
      case 'assistant': return html`<${Html} class="msg assistant markdown" html=${WB.markdown(event.text)} />`;
      case 'thinking': return html`<details class="thinking"><summary><${Icon} name="chevron" />Thought</summary><div class="thinking-text">${event.text}</div></details>`;
      case 'tool': return html`<${Tool} event=${event} result=${result} open=${open} />`;
      case 'permission': return html`<${panel.parts.Card} event=${event} answered=${answered} />`;
      case 'notice': return html`<div class=${`notice${event.isError ? ' error-text' : ''}`}>${event.text}</div>`;
      case 'mode': return html`<div class="notice">Permission mode: ${modeLabel(event.mode)}</div>`;
      case 'turn_end': return html`<div class="turn-end">${event.isError ? 'Stopped' : 'Done'}${event.durationMs ? ` · ${Math.round(event.durationMs / 1000)}s` : ''}${
        event.changes ? WB.slotItems('chat.turnEnd').map((item) => html`<${item.component} key=${item.id} event=${event} place=${panel.context()} />`) : null}</div>`;
      default: return null;
    }
  }

  // An entry redraws only when it changed (its result or answer came) or stopped being the latest message you sent.
  class Entry extends Component {
    shouldComponentUpdate(next) {
      return next.entry !== this.props.entry || next.latest !== this.props.latest || next.open !== this.props.open;
    }

    render({ entry, latest, open }) {
      return draw(entry, latest, open);
    }
  }

  const THINKING_GLOOP = () => WB.gloop.html('thinking', { size: 18 });

  function Live() {
    const block = panel.log.live.value;
    const gloop = useMemo(THINKING_GLOOP, []);
    useLayoutEffect(followIfFollowing);
    if (!block) return null;
    if (block.type === 'thinking') {
      return html`<div class="live"><div class="thinking-live"><${Html} tag="span" class="chat-part" html=${gloop} /> Thinking…</div>
        ${block.text ? html`<div class="thinking-text">${block.text}</div>` : null}</div>`;
    }
    return html`<div class="live"><${Html} class="msg assistant markdown" html=${WB.markdown(block.text)} /></div>`;
  }

  // Following

  const FOLLOW_SLACK_PX = 24;
  const isAtBottom = (element) => element.scrollHeight - element.scrollTop - element.clientHeight <= FOLLOW_SLACK_PX;

  function followIfFollowing() {
    if (panel.log.shown.peek() === 'empty') return;  // a welcome is read from its top
    if (panel.following) log().scrollTop = log().scrollHeight;
  }

  panel.followFromBottom = () => {
    panel.following = true;
    followIfFollowing();
  };

  function useFollowing() {
    useEffect(() => {
      const element = log();
      const scrolled = () => { panel.following = isAtBottom(element); };
      const wheeled = (event) => { if (event.deltaY < 0) panel.following = false; };
      let visible = false;
      const reappears = new ResizeObserver(([entry]) => {
        const now = entry.contentRect.height > 0;
        if (now && !visible) panel.followFromBottom();
        visible = now;
      });
      element.addEventListener('scroll', scrolled, { passive: true });
      element.addEventListener('wheel', wheeled, { passive: true });
      reappears.observe(element);
      return () => {
        element.removeEventListener('scroll', scrolled);
        element.removeEventListener('wheel', wheeled);
        reappears.disconnect();
      };
    }, []);
    useLayoutEffect(followIfFollowing);
  }

  // The place's welcome, made once per place and key, so what lives in it (the general chat's Gloop) keeps going.
  function Empty() {
    panel.tick.value;
    const key = panel.context().key;
    const Welcome = panel.place()?.Welcome;
    if (Welcome) return html`<${Above} /><${Welcome} key=${key} />`;
    return html`<${Above} /><${Words} key=${`${WB.chatScope} ${key}`} />`;
  }

  // What the place draws over the messages, if it does.
  function Above({ chatId = null }) {
    const Part = panel.place()?.Above;
    return Part ? html`<${Part} key=${panel.context().key} chatId=${chatId} />` : null;
  }

  function Words() {
    const key = panel.context().key;
    const made = useMemo(() => panel.ask('empty') || '<div class="chat-empty"><p><strong>No chat yet.</strong></p></div>', [WB.chatScope, key]);
    return html`<${Html} class="chat-part" html=${made} />`;
  }

  // A long chat draws its latest entries, and more on asking: thousands of entries make every change of the page slow.
  // A question still waiting for you is always drawn.
  const SHOWN = 300;

  function firstShown(list, more) {
    const waiting = list.findIndex((entry) => entry.kind === 'permission' && !entry.answered);
    const start = Math.max(0, list.length - SHOWN - more);
    return waiting >= 0 ? Math.min(start, waiting) : start;
  }

  function Earlier({ count, more }) {
    const showMore = () => {
      const element = log();
      const fromBottom = element.scrollHeight - element.scrollTop;
      more();
      requestAnimationFrame(() => { element.scrollTop = element.scrollHeight - fromBottom; });
    };
    return html`<div class="notice"><button type="button" class="link-button" onClick=${showMore}>Show ${Math.min(count, SHOWN)} earlier of ${count}</button></div>`;
  }

  function Log() {
    const [extra, setExtra] = useState({ id: null, more: 0 });
    const shown = panel.log.shown.value;
    const list = panel.log.entries.value;
    const replaying = panel.replaying.value;
    const id = panel.id.value;
    panel.tick.value;
    useFollowing();
    useEffect(() => {
      log().dataset.fileRoot = panel.context().repo || '';
      log().dataset.session = id || '';
    });
    if (shown === 'empty') return html`<${Empty} />`;
    if (shown === 'cleared') return null;
    if (replaying && !list.length) return html`<${Above} chatId=${id} /><${Skeleton} kind="text" />`;
    let latest = null;
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (list[index].kind === 'user') {
        latest = list[index].key;
        break;
      }
    }
    let ended = -1;
    for (let index = list.length - 1; index >= 0 && ended < 0; index -= 1) if (list[index].kind === 'turn_end') ended = index;
    const working = ['working', 'starting'].includes(panel.state.value);
    const more = extra.id === id ? extra.more : 0;
    const start = firstShown(list, more);
    const earlier = start ? html`<${Earlier} count=${start} more=${() => setExtra({ id, more: more + SHOWN })} />` : null;
    return html`<${Above} chatId=${id} />${earlier}${list.slice(start).map((entry, index) => html`<${Entry} key=${entry.key} entry=${entry} latest=${entry.key === latest}
      open=${working && start + index > ended} />`)}<${Live} />`;
  }

  panel.parts = { ...panel.parts, Log, ToolInput, showsInput };
})();
