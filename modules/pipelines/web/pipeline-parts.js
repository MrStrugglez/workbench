// What every page of the module draws with: the one status helper (status → icon, colour class, word), refs,
// avatars, stage bars, durations, the project picker (Pipelines and Packages), times that tick, and Ask Claude (used by
// the job drawer). WB.pipelineGraph holds them; pipeline-graph.js adds the pipeline itself.

(() => {
  const { html, Icon, signal } = WB.ui;
  const KIND = {
    success: 'success', failed: 'failed', warning: 'warning', running: 'running', preparing: 'running', canceling: 'running',
    pending: 'pending', waiting_for_resource: 'pending', created: 'created', manual: 'manual', canceled: 'canceled',
    skipped: 'skipped', scheduled: 'scheduled',
  };
  const WORDS = {
    success: 'Passed', failed: 'Failed', warning: 'Passed with warnings', running: 'Running', preparing: 'Preparing',
    canceling: 'Cancelling', pending: 'Pending', waiting_for_resource: 'Waiting for a resource', created: 'Created',
    manual: 'Manual', canceled: 'Cancelled', skipped: 'Skipped', scheduled: 'Scheduled',
  };
  const RUNNING = ['created', 'pending', 'preparing', 'waiting_for_resource', 'running', 'canceling'];
  const me = signal(null);

  // value (GitLab's status) → { kind (the ci-s-* class and icon), label }; a failure allowed to fail reads as a warning.
  function status(value, soft = false) {
    if (value === 'failed' && soft) return { kind: 'warning', label: 'Allowed to fail' };
    const label = WORDS[value] || (value ? value[0].toUpperCase() + value.slice(1).replace(/_/g, ' ') : 'Unknown');
    return { kind: KIND[value] || 'created', label };
  }
  const isRunning = (value) => RUNNING.includes(value);

  function duration(seconds) {
    if (seconds == null) return '';
    const s = Math.round(seconds);
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  }
  const since = (at, now = Date.now()) => (at ? Math.max(0, (now - Date.parse(at)) / 1000) : null);

  // Text that changes with the clock: draw(now) is asked again each second, and only what it draws changes.
  function Ticking({ draw }) {
    return draw(WB.ui.now.value);
  }

  function StatusIcon({ value, size = '', soft = false }) {
    const { kind, label } = status(value, soft);
    return html`<svg class=${`ci-ico ci-s-${kind}${size ? ` ci-${size}` : ''}`} role="img" aria-label=${label}><use href=${`#ci-${kind}`} /></svg>`;
  }
  const Glyph = ({ name }) => html`<svg class=${`ci-k ci-k-${name}`} aria-hidden="true"><use href=${`#ci-r-${name}`} /></svg>`;

  function Pill({ value, soft = false }) {
    const { kind, label } = status(value, soft);
    return html`<span class=${`ci-pill ci-s-${kind}`}><${StatusIcon} value=${value} soft=${soft} />${label}</span>`;
  }

  function initials(name) {
    const words = (name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
    return ((words[0]?.[0] || '?') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
  }

  const isMe = (username) => Boolean(username && me.value && username === me.value);
  const who = (name, username) => (isMe(username) ? 'You' : name || '');

  function Avatar({ name, username, size = '' }) {
    return html`<span class=${`ci-av${isMe(username) ? ' ci-me' : ''}${size ? ` ci-${size}` : ''}`} title=${name || ''}>${initials(name)}</span>`;
  }

  const RefChip = ({ name, kind = 'branch' }) => html`<span class=${`ci-ref${kind === 'mr' ? ' ci-mr' : ''}`} title=${name}><${Glyph} name=${kind} /><span>${name}</span></span>`;

  // A pipeline's refs: its MR, or its branch (or tag), and what started it when it's not a push.
  function Refs({ p }) {
    return html`${p.source === 'schedule' ? html`<${RefChip} name="schedule" kind="clock" />` : null}${p.mr
      ? html`<${RefChip} name=${`!${p.mr}`} kind="mr" />` : p.ref ? html`<${RefChip} name=${p.ref} kind=${p.tag ? 'tag' : 'branch'} />` : null}`;
  }

  const Sha = ({ sha }) => (sha ? html`<span class="ci-sha">${sha.slice(0, 8)}</span>` : null);

  function openTicket(event, key) {
    event.preventDefault();
    event.stopPropagation();
    const [projectId, iid] = key.split('-');
    WB.openTicket(projectId, iid, 'pipeline');
  }

  function TicketLink({ ticket }) {
    if (!ticket || !WB.opensView(`t/${ticket.replace('-', '/')}`)) return null;
    return html`<a class="ci-tk" href=${`#t/${ticket.replace('-', '/')}`} data-ci-ticket=${ticket} title="Open the ticket"
      onClick=${(event) => openTicket(event, ticket)}>#${ticket.split('-')[1]}</a>`;
  }

  // Stages as a segmented bar, each segment its stage's outcome.
  function Stagebar({ stages, tall = false }) {
    return html`<span class=${`ci-stagebar${tall ? ' ci-tall' : ''}`}>${(stages || []).map((s, index) => {
      const { kind, label } = status(s.status);
      return html`<span key=${`${index} ${s.name}`} class=${`ci-seg ci-s-${kind}`} data-ci-tip=${`${s.name} · ${label.toLowerCase()}`}></span>`;
    })}</span>`;
  }

  // A project by its name, with its group when another has the same name.
  function projectLabel(path, projects) {
    const name = path.split('/').pop();
    const twins = projects.filter((p) => p.split('/').pop().toLowerCase() === name.toLowerCase());
    return twins.length > 1 ? `${name} · ${path.split('/').slice(0, -1).join('/')}` : name;
  }

  // The toolbar's project picker (Pipelines and Packages). It sits alone in a wrapper because the page's dropdowns put
  // their button beside each select.
  function ProjectSelect({ projects, value, onChange }) {
    return html`<span class="ci-project-wrap"><select class="ci-project" title="Project" value=${value}
        onChange=${(event) => onChange(event.target.value)}>
      ${projects.map((p) => html`<option key=${p} value=${p}>${projectLabel(p, projects)}</option>`)}</select></span>`;
  }

  // The Pipelines and Packages views' "No projects yet."
  const NoProjects = () => html`<div class="ci-page"><div class="ci-wrap"><div class="ci-calm"><p><b>No projects yet.</b></p>
    <p class="small">Projects with tickets assigned to you, and your clones (Settings → Repositories), show up here.</p></div></div></div>`;

  // Ask Claude about a failed job: sent to its ticket's chat; with no ticket of yours, a new general chat, if that
  // module is on, else the words go on the clipboard. Answers whether a chat was opened; a failure is thrown.
  async function askClaude(body) {
    const answer = await WB.api('/api/pipelines/ask', { chatId: WB.activeChatId(), ...body });
    if (answer.chatId) {
      WB.toast("Sent to the ticket's chat.");
      WB.openChat({ key: answer.key, chatId: answer.chatId });
      return true;
    }
    const place = WB.chatPlace('general');
    if (!place) {
      await navigator.clipboard?.writeText(answer.text);
      WB.toast('No ticket of yours has this branch, and Chat is off: the question is on the clipboard.');
      return false;
    }
    const chatId = await place.start({ text: answer.text, mode: 'auto' });
    WB.emit('chats-changed');
    WB.openChat({ key: 'general', chatId });
    return true;
  }

  const later = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  WB.pipelineGraph = {
    status, isRunning, duration, since, who, isMe, initials, projectLabel, askClaude, later,
    setMe: (username) => { if (username) me.value = username; },
    StatusIcon, Glyph, Pill, Avatar, RefChip, Refs, Sha, TicketLink, Stagebar, Ticking, ProjectSelect, NoProjects, Icon,
  };
})();
