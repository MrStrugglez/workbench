// Claude's questions (AskUserQuestion), asked the way the Claude CLI asks them, the same in the chat and in a pop-up:
// a tab per question (its header) ticked once answered, numbered options (keys 1–9 pick, ↑/↓ move through the options
// and the card's buttons, Enter picks or presses, ←/→ change question), a round
// mark when you pick one and a box when you pick any, "(Recommended)" shown as a tag, an option's preview under the
// list (it stays on the option you last pointed at), and a last "Something else" row to write your own. Picking one
// option moves on to the next question.
// A form lives in a card marked [data-ask-card]; its [data-q-progress] and [data-q-send] (start it disabled, with
// WB.questions.progress(input) as the progress) follow what you've answered.
// A card drawn by a component hears 'questions-changed' ({ detail: { ready } }) on itself as answers come and go.
// WB.questions.form(input) → the form's HTML; WB.questions.answers(card, input) → { question: answer }, or null while
// one is unanswered; WB.questions.summary(input, answers) → what you answered, for the card once it's sent.

(() => {
  const RECOMMENDED = /\s*\(recommended\)\s*$/i;
  const cleanLabel = (label) => String(label || '').replace(RECOMMENDED, '');

  function option(o, index, multi) {
    const recommended = RECOMMENDED.test(o.label || '');
    return `<button type="button" class="q-option" role="${multi ? 'checkbox' : 'radio'}" aria-checked="false" data-option="${index}"${o.preview ? ` data-preview="${WB.esc(o.preview)}"` : ''}>
      <span class="q-key">${index + 1}</span>
      <span class="q-mark" aria-hidden="true">${WB.icon('check')}</span>
      <span class="q-copy">
        <span class="q-label">${WB.esc(cleanLabel(o.label))}${recommended ? '<span class="q-tag">Recommended</span>' : ''}</span>
        ${o.description ? `<span class="q-desc">${WB.esc(o.description)}</span>` : ''}
      </span>
    </button>`;
  }

  function other(index, multi, alone) {
    return `<div class="q-option q-other" role="${multi ? 'checkbox' : 'radio'}" aria-checked="false">
      ${alone ? '' : `<span class="q-key">${index + 1}</span><span class="q-mark" aria-hidden="true">${WB.icon('check')}</span>`}
      <textarea class="q-note grow" rows="1" placeholder="${alone ? 'Your answer' : 'Something else…'}"></textarea>
    </div>`;
  }

  function question(q, index, total) {
    const multi = Boolean(q.multiSelect);
    const options = q.options || [];
    const keys = options.length ? `press 1–${options.length + 1}` : '';
    return `<section class="q" data-question="${index}" data-multi="${multi ? '1' : ''}"${index ? ' hidden' : ''}>
      <div class="q-text">${WB.esc(q.question)}</div>
      ${options.length ? `<div class="q-hint">${multi ? 'Pick any that apply' : 'Pick one'} · ${keys}</div>` : ''}
      <div class="q-options" role="${multi ? 'group' : 'radiogroup'}">
        ${options.map((o, i) => option(o, i, multi)).join('')}${other(options.length, multi, !options.length)}</div>
      ${options.some((o) => o.preview) ? '<pre class="q-preview" hidden></pre>' : ''}
      ${index < total - 1 && (multi || !options.length) ? '<button type="button" class="button small q-next">Next</button>' : ''}
    </section>`;
  }

  function tabs(questions) {
    if (questions.length < 2) return '';
    return `<div class="q-tabs" role="tablist">${questions.map((q, i) => `<button type="button" class="q-tab" role="tab" data-step="${i}" aria-selected="${!i}">
      <span class="q-tab-mark" aria-hidden="true">${WB.icon('check')}</span>${WB.esc(q.header || `Question ${i + 1}`)}</button>`).join('')}</div>`;
  }

  const form = (input) => {
    const questions = input?.questions || [];
    return `<div class="q-form">${tabs(questions)}${questions.map((q, i) => question(q, i, questions.length)).join('')}</div>`;
  };

  // One question's answer: the options picked, and what you wrote in "Something else" if that's picked too.
  function answerOf(section, q) {
    const picks = [...section.querySelectorAll('button.q-option[aria-checked="true"]')]
      .map((button) => cleanLabel(q.options[Number(button.dataset.option)].label));
    const note = section.querySelector('.q-note').value.trim();
    if (note && section.querySelector('.q-other').getAttribute('aria-checked') === 'true') picks.push(note);
    return picks.length ? picks.join(', ') : null;
  }

  function answers(card, input) {
    const questions = input?.questions || [];
    const found = {};
    for (const section of card.querySelectorAll('.q')) {
      const q = questions[Number(section.dataset.question)];
      const answer = q && answerOf(section, q);
      if (!answer) return null;
      found[q.question] = answer;
    }
    return found;
  }

  const summary = (input, given) => `<dl class="q-summary">${(input?.questions || []).map((q) => `
    <dt>${q.header ? `<span class="q-header">${WB.esc(q.header)}</span>` : ''}${WB.esc(q.question)}</dt>
    <dd>${WB.esc(given?.[q.question] ?? '—')}</dd>`).join('')}</dl>`;

  // What a card's progress says before anything is picked.
  const progress = (input) => {
    const count = input?.questions?.length || 0;
    return count > 1 ? `0 of ${count} answered` : '';
  };

  const isDone = (section) => Boolean(section.querySelector('.q-option[aria-checked="true"]'));

  // Ticks the answered questions' tabs, counts them on the card, and wakes Send once they all are.
  function refresh(card) {
    const sections = [...card.querySelectorAll('.q')];
    const done = sections.filter(isDone);
    for (const section of sections) {
      card.querySelector(`.q-tab[data-step="${section.dataset.question}"]`)?.classList.toggle('done', done.includes(section));
    }
    const count = card.querySelector('[data-q-progress]');
    if (count) count.textContent = sections.length > 1 ? `${done.length} of ${sections.length} answered` : '';
    const send = card.querySelector('[data-q-send]');
    if (send) send.disabled = done.length < sections.length;
    card.dispatchEvent(new CustomEvent('questions-changed', { detail: { ready: done.length === sections.length } }));
  }

  // Focus in the form follows to the question shown, so the keys keep working.
  function go(card, step) {
    const sections = [...card.querySelectorAll('.q')];
    if (step < 0 || step >= sections.length) return;
    const focused = card.querySelector('.q-form')?.contains(document.activeElement);
    sections.forEach((section, i) => { section.hidden = i !== step; });
    card.querySelectorAll('.q-tab').forEach((tab) => tab.setAttribute('aria-selected', String(Number(tab.dataset.step) === step)));
    if (focused) startAt(card)?.focus();
  }

  const current = (card) => [...card.querySelectorAll('.q')].find((section) => !section.hidden);

  // On to the next unanswered question, or to Send once there's none.
  function advance(card) {
    const sections = [...card.querySelectorAll('.q')];
    const from = sections.indexOf(current(card));
    const next = [...sections.slice(from + 1), ...sections.slice(0, from)].find((section) => !isDone(section));
    if (next) go(card, sections.indexOf(next));
    else card.querySelector('[data-q-send]')?.focus();
  }

  function pick(button) {
    const section = button.closest('.q');
    const card = section.closest('[data-ask-card]');
    const multi = Boolean(section.dataset.multi);
    const on = multi ? button.getAttribute('aria-checked') !== 'true' : true;
    if (!multi) section.querySelectorAll('.q-option').forEach((o) => o.setAttribute('aria-checked', 'false'));
    button.setAttribute('aria-checked', String(on));
    showPreview(section);
    refresh(card);
    if (!multi && card.querySelectorAll('.q').length > 1) setTimeout(() => advance(card), 220);
  }

  // Writing in "Something else" picks it (and, when you pick one, drops the option you had).
  function typed(note) {
    const section = note.closest('.q');
    const row = note.closest('.q-other');
    const has = Boolean(note.value.trim());
    if (has && !section.dataset.multi) section.querySelectorAll('button.q-option').forEach((o) => o.setAttribute('aria-checked', 'false'));
    row.setAttribute('aria-checked', String(has));
    showPreview(section);
    refresh(section.closest('[data-ask-card]'));
  }

  // The preview of the option you last pointed at, or else of the one you picked. It stays when the pointer leaves,
  // so you can scroll down to read it; the option it belongs to is marked.
  function showPreview(section, pointed) {
    const pane = section.querySelector('.q-preview');
    if (!pane) return;
    const chosen = pointed || section.querySelector('button.q-option[aria-checked="true"]');
    const text = chosen?.dataset.preview;
    section.querySelectorAll('.q-option.previewing').forEach((o) => o.classList.remove('previewing'));
    if (text) chosen.classList.add('previewing');
    pane.hidden = !text;
    pane.textContent = text || '';
  }

  function locked(element) {
    const card = element.closest('[data-ask-card]');
    return !card || card.classList.contains('answered') || card.classList.contains('sending');
  }

  function onKey(event) {
    const card = event.target.closest?.('[data-ask-card]');
    if (card && !locked(card) && card.querySelector('.q')) keyIn(card, event);
  }

  // What the arrows step through: the shown question's options (the note of "Something else"), its Next, and the
  // card's buttons outside the form (Send once it's ready, Skip).
  function stops(card) {
    const section = current(card);
    const inForm = [...section.querySelectorAll('button.q-option, .q-other .q-note, .q-next')];
    const buttons = [...card.querySelectorAll('button')].filter((b) => !b.closest('.q-form') && !b.disabled && !b.hasAttribute('data-not-an-answer') && !b.classList.contains('link-button'));
    return [...inForm, ...buttons];
  }

  // Where the keys start on a card you haven't moved into: the option you picked, or else the first.
  function startAt(card) {
    const section = current(card);
    return section.querySelector('button.q-option[aria-checked="true"]') || section.querySelector('button.q-option, .q-note');
  }

  function moveFocus(card, from, by) {
    const all = stops(card);
    const at = all.indexOf(from);
    const to = all[at < 0 ? 0 : (at + by + all.length) % all.length];
    to?.focus();
  }

  // Keys from outside the card (nothing focused, or an empty message box): Enter sends once every question is
  // answered; any other key the card takes starts on its options.
  function keyFromOutside(card, event) {
    if (locked(card) || !card.querySelector('.q')) return false;
    const send = card.querySelector('[data-q-send]');
    if (event.key === 'Enter') {
      event.preventDefault();
      if (send && !send.disabled) send.click();
      else startAt(card)?.focus();
      return true;
    }
    if (!/^(Arrow(Up|Down|Left|Right)|[1-9])$/.test(event.key)) return false;
    const start = startAt(card);
    if (!start) return false;
    start.focus();
    if (/^Arrow(Up|Down)$/.test(event.key)) event.preventDefault();
    else keyIn(card, event, start);
    return true;
  }

  // A textarea keeps its arrows until the caret is at its first or last line's end.
  function leavesNote(note, key) {
    if (key === 'ArrowUp') return note.selectionStart === 0 && note.selectionEnd === 0;
    return note.selectionStart === note.value.length;
  }

  function keyIn(card, event, target = event.target) {
    const section = current(card);
    if (/^Arrow(Up|Down)$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
      && (!target.classList.contains('q-note') || leavesNote(target, event.key))) {
      event.preventDefault();
      moveFocus(card, target, event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (target.classList.contains('q-note')) {
      if (event.key !== 'Enter' || event.shiftKey) return;
      event.preventDefault();
      const send = card.querySelector('[data-q-send]');
      if (send && !send.disabled) send.click();
      else if (isDone(section)) advance(card);
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || target.matches('input, textarea')) return;
    const steps = card.querySelectorAll('.q').length;
    const step = Number(section.dataset.question);
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      go(card, (step + (event.key === 'ArrowRight' ? 1 : steps - 1)) % steps);
      return;
    }
    if (!/^[1-9]$/.test(event.key)) return;
    const rows = section.querySelectorAll('.q-option');
    const row = rows[Number(event.key) - 1];
    if (!row) return;
    event.preventDefault();
    if (row.classList.contains('q-other')) row.querySelector('.q-note').focus();
    else {
      row.focus();
      pick(row);
    }
  }

  document.addEventListener('click', (event) => {
    const element = event.target.closest('button.q-option, .q-tab, .q-next, .q-other');
    if (!element || locked(element)) return;
    const card = element.closest('[data-ask-card]');
    if (element.classList.contains('q-tab')) go(card, Number(element.dataset.step));
    else if (element.classList.contains('q-next')) advance(card);
    else if (element.classList.contains('q-other')) element.querySelector('.q-note').focus();
    else pick(element);
  });
  document.addEventListener('input', (event) => {
    if (event.target.classList.contains('q-note') && !locked(event.target)) typed(event.target);
  });
  document.addEventListener('mouseover', (event) => {
    const button = event.target.closest('button.q-option');
    if (button && !locked(button)) showPreview(button.closest('.q'), button);
  });
  document.addEventListener('keydown', onKey);

  WB.questions = { form, answers, summary, progress, keyFromOutside };
})();
