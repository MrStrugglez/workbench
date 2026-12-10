// Small parts every screen shares (docs/modules.md, "Shared page parts"):
//   <Chips items label />        progress of 2 to 12 named things: items [{ name, state, says }], state done | run | bad |
//                                wait | off; `says` is the result in words. The name and result show on hover and focus.
//   <GitLabLink href name />     the one link to GitLab's version of anything: the fox and its reference (!177, #355)
//   <PublicButton task …>        an ActButton for what everyone on GitLab will see: purple, with a globe. Nothing private is
//   data-line="…"                on any element: one plain line on hover and focus, at once (data-line-title: bold, above it)

(() => {
  const { html, h, render, Icon, ActButton } = WB.ui;
  const WORDS = { done: 'done', run: 'running', bad: 'failed', wait: 'waiting', off: 'skipped' };

  function Chips({ items, label }) {
    const says = (item) => `${item.name}: ${item.says || WORDS[item.state] || item.state}`;
    return html`<span class="chips" role="img" aria-label=${`${label ? `${label}: ` : ''}${items.map(says).join(', ')}`}>
      ${items.map((item, index) => html`<i key=${`${index} ${item.name}`} class=${`chips-${item.state}`} data-line=${says(item)}></i>`)}</span>`;
  }

  const Fox = () => html`<svg class="fox" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path fill="#e24329" d="m12 21.4 3.7-11.3H8.3z"/><path fill="#fc6d26" d="M12 21.4 8.3 10.1H3.2zM12 21.4l3.7-11.3h5.1z"/>
    <path fill="#fca326" d="m3.2 10.1-1.1 3.4c-.1.3 0 .7.3.9l9.6 7zM20.8 10.1l1.1 3.4c.1.3 0 .7-.3.9l-9.6 7z"/>
    <path fill="#e24329" d="M3.2 10.1h5.1L6.1 3.4c-.1-.4-.6-.4-.7 0zM20.8 10.1h-5.1l2.2-6.7c.1-.4.6-.4.7 0z"/></svg>`;

  const GitLabLink = ({ href, name }) => html`<a class="gl-link" href=${href} target="_blank" rel="noopener"
    title=${`Open ${name} on GitLab`} aria-label=${`Open ${name} on GitLab`}><${Fox} />${name}</a>`;

  const PublicButton = ({ class: className = '', ...rest }) => html`<${ActButton} icon="globe" ...${rest} class=${`button public ${className}`} />`;

  // The line: one box for the whole page, beside what's pointed at or focused.
  const box = document.createElement('div');
  box.className = 'line-tip';
  box.hidden = true;
  box.setAttribute('aria-hidden', 'true');
  let over = null;

  function showLine(element) {
    over = element;
    box.hidden = !element;
    if (!element) return;
    if (!box.isConnected) document.body.append(box);
    const { line, lineTitle } = element.dataset;
    render([lineTitle ? h('b', null, lineTitle) : null, line], box);
    const at = element.getBoundingClientRect();
    const left = at.left + at.width / 2 - box.offsetWidth / 2;
    const below = at.bottom + 8;
    box.style.left = `${Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, left))}px`;
    box.style.top = `${below + box.offsetHeight + 4 > window.innerHeight ? Math.max(4, at.top - box.offsetHeight - 8) : below}px`;
  }

  const lined = (event) => event.target.closest?.('[data-line]');
  const hide = () => { if (over) showLine(null); };
  document.addEventListener('pointerover', (event) => {
    const element = lined(event);
    if (element !== over) showLine(element || null);
  });
  document.addEventListener('focusin', (event) => {
    const element = lined(event);
    if (element?.matches(':focus-visible')) showLine(element);
  });
  for (const name of ['focusout', 'click', 'scroll', 'keydown']) document.addEventListener(name, hide, true);

  Object.assign(WB.ui, { Chips, GitLabLink, PublicButton });
})();
