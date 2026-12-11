// A new emulator or simulator (docs/ticket-revamp/specs/devices.md, rules 21 to 23): Android or iOS, a model, a version the model can run,
// and a name (the model's until you type your own). It's made off, and joins your usual devices. WB.devices.openNew(platform, made).

(() => {
  const { html, useState, useResource, Skeleton } = WB.ui;
  const D = WB.devices;

  function Form({ start, made, close }) {
    const [platform, setPlatform] = useState(start);
    const [model, setModel] = useState(null);
    const [version, setVersion] = useState(null);
    const [name, setName] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const { data } = useResource(D.choices(platform));
    const choose = (next) => {
      setPlatform(next);
      setModel(null);
      setVersion(null);
      setName(null);
      setError(null);
    };
    const tools = platform === 'ios' ? 'Xcode' : 'Android Studio';
    const seg = html`<div class="seg dv-new-kind" role="group" aria-label="Kind">${[['android', 'Android'], ['ios', 'iOS']].map(([id, label]) => html`<button type="button"
      key=${id} class=${platform === id ? 'on' : ''} aria-pressed=${platform === id ? 'true' : 'false'} onClick=${() => choose(id)}>${label}</button>`)}</div>`;
    if (!data) return html`<div class="dv-new">${seg}<${Skeleton} kind="text" /></div>`;
    if (data.error) return html`<div class="dv-new">${seg}<p class="dv-bad">${data.error}</p></div>`;
    const chosen = data.models.find((each) => each.id === model) || data.models[0];
    const fitting = data.versions.filter((each) => chosen?.versions.includes(each.id));
    const at = fitting.find((each) => each.id === version) || fitting[0];
    const shown = name ?? chosen?.name ?? '';
    const avd = shown.trim().replace(/[^A-Za-z0-9._-]/g, '_');
    const taken = platform === 'android' && data.taken.includes(avd) ? `${shown.trim()} is taken. Choose another name.` : null;
    const create = async () => {
      if (busy || taken || !chosen || !at || !shown.trim()) return;
      setBusy(true);
      setError(null);
      try {
        const id = await D.create({ platform, model: chosen.id, version: at.id, name: shown.trim() });
        WB.toast(WB.esc(`${shown.trim()} is made. It's off until you start it.`));
        made?.(id);
        close();
      } catch (failure) {
        setError(failure.message);
        setBusy(false);
      }
    };
    return html`<form class="dv-new" onSubmit=${(event) => { event.preventDefault(); create(); }}>${seg}
      <label>Model<span><select class="form-control" value=${chosen?.id} onChange=${(event) => { setModel(event.target.value); setVersion(null); }}>
        ${data.models.map((each) => html`<option key=${each.id} value=${each.id}>${each.name}</option>`)}</select></span></label>
      <label>Version<span><select class="form-control" value=${at?.id} onChange=${(event) => setVersion(event.target.value)}>
        ${fitting.map((each) => html`<option key=${each.id} value=${each.id}>${each.version}</option>`)}</select></span></label>
      <label>Name<input class="form-control" value=${shown} onInput=${(event) => setName(event.target.value)} /></label>
      ${taken ? html`<p class="dv-bad">${taken}</p>` : null}
      <p class="dv-note">These are the versions on this Mac. ${tools} downloads others.</p>
      ${error ? html`<p class="dv-bad">${error}</p>` : null}
      <div class="dv-new-end"><button type="button" class="button" onClick=${close}>Cancel</button>
        <button type="submit" class="button primary" disabled=${busy || Boolean(taken) || !at || !shown.trim()} aria-busy=${busy ? 'true' : null}>Create</button></div>
    </form>`;
  }

  D.openNew = (platform, made) => {
    const dialog = WB.dialog({ title: 'New emulator or simulator', body: '<div class="dv-new-host"></div>', bare: true });
    WB.mountInDialog(dialog, dialog.element.querySelector('.dv-new-host'), Form, { start: platform === 'ios' ? 'ios' : 'android', made, close: dialog.close },
      'the new device form');
  };
})();
