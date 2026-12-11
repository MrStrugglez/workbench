// Adding a step (docs/ticket-revamp/specs/tasks.md, "Changing a task", rules 15, 16): choose a task, or type a new command; it becomes the
// last step. What can't be added isn't offered (itself, twice, a circle); locked ones show, off. Escape or a press beside it closes it, and
// the focus goes back to the button.
//   <U.AddStep addable add(step) close />

(() => {
  const { html, useEffect, useRef, useState, useEscape } = WB.ui;
  const U = WB.tickets.tasksUi;
  const ADD_ESCAPE = 14;

  function AddStep({ addable, add, close }) {
    const box = useRef(null);
    const [words, setWords] = useState('');
    const [command, setCommand] = useState('');
    useEscape(ADD_ESCAPE, close);
    useEffect(() => {
      box.current.querySelector('input')?.focus({ preventScroll: true });
      const away = (event) => { if (!box.current?.contains(event.target) && !event.target.closest('[data-add-step]')) close(); };
      document.addEventListener('pointerdown', away, true);
      return () => document.removeEventListener('pointerdown', away, true);
    }, []);
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = (addable || []).filter((each) => wanted.every((word) => each.label.toLowerCase().includes(word)));
    const typed = () => {
      if (command.trim()) add({ command: command.trim() });
    };
    return html`<div class="tk-pop" ref=${box} role="dialog" aria-label="Add a step">
      <div class="tk-pop-h"><input type="search" placeholder="Find a task to add" aria-label="Find a task to add" value=${words} onInput=${(event) => setWords(event.target.value)} /></div>
      <div class="tk-pop-ls">${addable == null ? html`<p class="muted small tk-none">Finding what can be added…</p>`
        : shown.length ? shown.map((each) => html`<button type="button" class="tk-o" key=${each.label} disabled=${Boolean(each.off)} onClick=${() => add(each.label)}>
            <span>${each.label}<small>${each.off || (each.flow ? `${each.steps} steps` : each.command || '')}</small></span></button>`)
        : html`<p class="muted small tk-none">No task to add has those words.</p>`}</div>
      <div class="tk-pop-f"><input class="tk-mono" placeholder="Or type a new command" aria-label="A new command" value=${command}
          onInput=${(event) => setCommand(event.target.value)} onKeyDown=${(event) => { if (event.key === 'Enter') { event.preventDefault(); typed(); } }} />
        <button type="button" class="button" disabled=${!command.trim()} onClick=${typed}>Add</button></div></div>`;
  }

  U.AddStep = AddStep;
})();
