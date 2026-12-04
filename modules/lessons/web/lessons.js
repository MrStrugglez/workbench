// Review lessons (server/wb_lessons.py), on the page:
//   a review.top fill: the small line at the top of the Review tab, with how many rounds this ticket's review took and
//   how its comments ended, and a Lessons… link
//   the Lessons dialog: the same numbers for every ticket in the project, the lessons Claude found in them (only when
//   you press Find patterns) and adding one to the clone's CLAUDE.md, only once you confirm it

(() => {
  const loaded = new Map(); // ticket key -> the overview, or null while it loads
  let latest = null; // the line drawn last, { element, key }: the Review tab redraws often, so only it is kept up to date

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const outcomes = (stats) => `${stats.fixed} fixed, ${stats.answered} answered without a fix${stats.open ? `, ${stats.open} open` : ''}`;

  function lineText(stats) {
    const summary = stats.rounds
      ? `${plural(stats.rounds, 'review round')} so far · ${plural(stats.comments, 'comment')}: ${outcomes(stats)}`
      : 'No review rounds sent yet.';
    return `<span class="muted small">${summary}</span>
      <button type="button" class="link-button small" data-open-lessons title="Review rounds across this project's tickets, and lessons for CLAUDE.md">Lessons…</button>`;
  }

  function render(element, ticket) {
    if (!ticket) return;
    const key = WB.ticketKey(ticket);
    latest = { element, key };
    element.addEventListener('click', (event) => {
      if (event.target.closest('[data-open-lessons]')) open(ticket);
    });
    if (!loaded.has(key)) {
      loaded.set(key, null);
      WB.api(`/api/lessons?${WB.ticketQuery(ticket)}`).then((overview) => {
        loaded.set(key, overview);
        if (latest?.key === key && latest.element.isConnected) draw(latest.element, key);
      }, () => loaded.delete(key));
    }
    draw(element, key);
  }

  function draw(element, key) {
    const overview = loaded.get(key);
    element.innerHTML = overview ? `<div class="lessons-line">${lineText(overview.ticket)}</div>` : '';
  }

  // The dialog

  function lessonCard(lesson, index) {
    const tickets = lesson.tickets.length ? ` <span class="muted">(${lesson.tickets.map((t) => `#${t}`).join(', ')})</span>` : '';
    return `<div class="lessons-card">
      <code>${WB.esc(lesson.line)}</code>
      <div class="muted small">${WB.esc(lesson.why)}${tickets}</div>
      <div>${lesson.added ? '<span class="chip ok">In CLAUDE.md</span>'
        : `<button type="button" class="button small" data-add-lesson="${index}">Add to CLAUDE.md…</button>`}</div>
    </div>`;
  }

  function body(overview) {
    const { totals, tickets } = overview.project;
    const numbers = tickets.length ? `<p class="small">${plural(totals.tickets, 'ticket')} reviewed · ${plural(totals.rounds, 'round')} ·
        ${plural(totals.comments, 'comment')}: ${outcomes(totals)}</p>
      <table class="lessons-table small">
        <thead><tr><th>Ticket</th><th></th><th>Rounds</th><th>Fixed</th><th>Answered</th><th>Open</th></tr></thead>
        <tbody>${tickets.map((t) => `<tr><td>#${t.iid}</td><td>${WB.esc(t.title || '')}</td>
          ${[t.rounds, t.fixed, t.answered, t.open].map((n) => `<td class="lessons-n">${n}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>` : '<p class="muted">No review rounds in this project yet.</p>';
    const lessons = overview.lessons.length ? overview.lessons.map(lessonCard).join('')
      : `<p class="muted small">${overview.foundAt ? 'Claude found nothing that keeps coming back.'
        : 'Find patterns asks Claude to group the comments that keep coming back into a few lines for the repo\'s CLAUDE.md.'}</p>`;
    return `<div class="lessons"><h4>Review rounds</h4>${numbers}
      <h4>Lessons</h4>${overview.foundAt ? `<p class="muted small">Found ${WB.timeAgo(overview.foundAt)}.</p>` : ''}${lessons}</div>`;
  }

  async function open(ticket) {
    let overview;
    try {
      overview = await WB.api(`/api/lessons?${WB.ticketQuery(ticket)}`);
    } catch (error) {
      return WB.toast(WB.esc(error.message), 'error');
    }
    const dialog = WB.dialog({
      title: `Review lessons · ${ticket.project.split('/').pop()}`,
      wide: true,
      body: body(overview),
      actions: [{ label: 'Find patterns', busyLabel: 'Finding patterns…', primary: true, run: async () => {
        show(await WB.api('/api/lessons/find', WB.ticketBody(ticket)));
        return false;
      } }],
    });
    const show = (next) => {
      overview = next;
      loaded.set(WB.ticketKey(ticket), next);
      dialog.element.querySelector('.dialog-body').innerHTML = body(next);
    };
    dialog.element.addEventListener('click', (event) => {
      const button = event.target.closest('[data-add-lesson]');
      if (button) confirmAdd(ticket, overview, overview.lessons[Number(button.dataset.addLesson)].line, show);
    });
  }

  function confirmAdd(ticket, overview, line, show) {
    if (!overview.claudeMd) return WB.toast("This project has no local clone, so there's no CLAUDE.md to add to.", 'error');
    const confirm = WB.dialog({
      title: 'Add to CLAUDE.md',
      body: `<div class="lessons"><p class="small">This line goes at the end of the <code>## Review lessons</code> section of
          <code>${WB.esc(overview.claudeMd)}</code> (the section, or the file, is made if it isn't there yet).</p>
        <input type="text" class="lessons-input" spellcheck="false" value="${WB.esc(line)}">
        <p class="muted small">It's a change in your clone like any other: commit it when you're happy with it.</p></div>`,
      actions: [{ label: 'Add line', primary: true, run: async () => {
        const result = await WB.api('/api/lessons/add', WB.ticketBody(ticket, { line: confirm.element.querySelector('.lessons-input').value }));
        WB.toast(result.added ? `Added to ${WB.esc(result.path)}.` : 'That line is already in CLAUDE.md.');
        show(await WB.api(`/api/lessons?${WB.ticketQuery(ticket)}`));
      } }],
    });
  }

  // A new answer from Claude can change how comments ended: read them again next time.
  WB.on('threads-changed', () => loaded.clear());
  WB.on('review-changed', (ticketKey) => loaded.delete(ticketKey));

  WB.fill('review.top', { id: 'lessons', order: 10, render });
})();
