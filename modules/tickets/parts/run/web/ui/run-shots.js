// The ticket's screenshots at the right of the Run screen (docs/ticket-revamp/specs/run.md, "Screenshots", rules 36 to 41): the picked one
// large, the last ten small under it. A press on a small one shows it and picks only it; its tick, or ⌘ or ⇧ and a press, picks several.
// Copy and Save take the picked ones, in the order they were taken; Bin deletes them, with Undo.
//   <R.Shots ticket shots changed />    changed(): the screen asks again

(() => {
  const { html, useState, Icon } = WB.ui;
  const R = WB.tickets.runApp;
  const W = WB.runWords;

  const fail = (error) => WB.toast(WB.esc(error.message), 'error');
  const count = (word, n) => (n > 1 ? `${word} ${n}` : word);

  function Shots({ ticket, shots, changed }) {
    const [picked, setPicked] = useState([]);
    const names = shots.map((shot) => shot.name);
    // What's picked and still there; nothing picked yet: the newest.
    const chosen = picked.filter((name) => names.includes(name));
    const now = chosen.length ? chosen : names.slice(0, 1);
    const large = shots.find((shot) => shot.name === now[now.length - 1]);

    const tick = (name) => {
      if (now.includes(name)) setPicked(now.length > 1 ? now.filter((each) => each !== name) : now);
      else setPicked([...now, name]);
    };
    const press = (event, name) => (event.metaKey || event.shiftKey ? tick(name) : setPicked([name]));

    const copy = () => R.copyShots(ticket, now).then((answer) => WB.toast(answer.copied > 1 ? `${answer.copied} screenshots copied. Paste them anywhere.` : 'Screenshot copied. Paste it anywhere.'), fail);
    const save = () => R.saveShots(ticket, now).then((answer) => WB.toast(WB.esc(`Saved in Downloads: ${answer.saved.join(', ')}`)), fail);
    const remove = () => R.removeShots(ticket, now).then((answer) => {
      setPicked([]);
      changed();
      WB.toast(answer.deleted > 1 ? `${answer.deleted} screenshots deleted.` : 'Screenshot deleted.', 'info',
        { undo: () => R.undeleteShots(ticket).then(changed, fail) });
    }, fail);
    const drag = (event) => {
      const url = new URL(R.shotUrl(ticket, large.name), window.location.href).href;
      event.dataTransfer.setData('DownloadURL', `image/png:${ticket.iid} ${W.shotName(large).replace(/[,:]/g, '.')}.png:${url}`);
      event.dataTransfer.setData('text/uri-list', url);
    };

    if (!shots.length) {
      return html`<aside class="rn-shots is-empty" aria-label="Screenshots"><div class="rn-shots-head"><h3>Screenshots</h3></div>
        <p class="rn-shots-none">None yet. Screenshot takes one while the app runs, copies it, and keeps it here.</p></aside>`;
    }
    return html`<aside class="rn-shots" aria-label="Screenshots">
      <div class="rn-shots-head"><h3>Screenshots</h3><span class="muted">${W.shotName(large)}</span></div>
      <div class="rn-large"><img src=${R.shotUrl(ticket, large.name)} alt=${`Screenshot of ${W.shotName(large)}`} draggable="true" onDragStart=${drag} /></div>
      <div class="rn-shots-buttons">
        <button type="button" class="button" data-act="copy-shots" onClick=${copy}><${Icon} name="copy" />${count('Copy', now.length)}</button>
        <button type="button" class="button" data-act="save-shots" onClick=${save}><${Icon} name="run-save" />${count('Save', now.length)}</button>
        <button type="button" class="icon-button" data-act="bin-shots" title=${now.length > 1 ? `Delete these ${now.length}` : 'Delete this one'} aria-label="Delete" onClick=${remove}>
          <${Icon} name="trash" /></button></div>
      <div class="rn-thumbs">${shots.map((shot) => html`<div key=${shot.name} class=${`rn-thumb${now.includes(shot.name) ? ' on' : ''}`}>
        <button type="button" class="rn-thumb-show" title=${W.shotName(shot)} aria-pressed=${now.includes(shot.name) ? 'true' : 'false'} onClick=${(event) => press(event, shot.name)}>
          <img src=${R.shotUrl(ticket, shot.name)} alt="" loading="lazy" /></button>
        <button type="button" class="rn-tick" role="checkbox" aria-checked=${now.includes(shot.name) ? 'true' : 'false'} aria-label=${`Pick ${W.shotName(shot)}`}
          onClick=${() => tick(shot.name)}>${now.includes(shot.name) ? html`<${Icon} name="check" />` : null}</button></div>`)}</div>
      <p class="muted rn-shots-tip">Tick several to copy them together</p></aside>`;
  }

  Object.assign(R, { Shots });
})();
