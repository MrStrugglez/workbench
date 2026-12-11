// The Run screen (docs/ticket-revamp/specs/run.md, "Looks like"): the run on top, full width; under it the devices, and the screenshots at
// their right. A .NET configuration has only the top part. What's chosen here is kept per ticket; every rule is the server's answer.
//   <R.Screen ticket ws />

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useResource, Skeleton, ErrorPanel } = WB.ui;
  const R = WB.tickets.runApp;
  const W = WB.runWords;
  const D = WB.devices;

  const fail = (error) => WB.toast(WB.esc(error.message), 'error');

  // ↩ on the screen itself presses Run (the device list has its own ↩).
  function useEnter(root) {
    useLayoutEffect(() => {
      const screen = root.current?.closest('.tf-screen');
      if (!screen) return undefined;
      const press = (event) => {
        if (event.key !== 'Enter' || event.repeat || event.target !== screen || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
        const run = root.current.querySelector('[data-act=run]');
        if (run && !run.disabled) {
          event.preventDefault();
          run.click();
        }
      };
      screen.addEventListener('keydown', press);
      return () => screen.removeEventListener('keydown', press);
    }, []);
  }

  // What the screen says when there's nothing to run here.
  function Nothing({ data }) {
    const words = data.why || data.nothing || data.error;
    return html`<div class="rn-nothing"><p>${words}</p></div>`;
  }

  function Screen({ ticket }) {
    const config = R.config(ticket);
    const chosenDevice = R.device(ticket);
    const resource = R.screen(ticket, config.value);
    const state = useResource(resource);
    const root = useRef(null);
    const going = useRef(false);
    // Another configuration asks again; what was there stays until the answer comes, so nothing jumps.
    const last = useRef({ key: WB.ticketKey(ticket), data: null });
    if (last.current.key !== WB.ticketKey(ticket)) last.current = { key: WB.ticketKey(ticket), data: null };
    if (state.data) last.current.data = state.data;
    const data = state.data || last.current.data;
    const devices = useResource(data?.platforms && !data.api ? D.list(data.platforms) : null).data?.devices || [];
    useEnter(root);
    useEffect(() => {
      const again = () => resource.reload().catch((error) => WB.quiet(error, 'the Run screen'));
      WB.on('run-changed', again);
      WB.on('device-shot', again);
      return () => { WB.off('run-changed', again); WB.off('device-shot', again); };
    }, [resource]);

    if (!data) return html`<div class="rn-screen" ref=${root}>${state.status === 'failed' ? html`<${ErrorPanel} error=${state.error} retry=${() => resource.reload({ show: true })} />` : html`<${Skeleton} kind="rows" />`}</div>`;
    if (!data.configs?.length) return html`<div class="rn-screen" ref=${root}><${Nothing} data=${data} /></div>`;

    const run = data.run;
    const live = W.live(run);
    const api = Boolean(data.api);
    const deviceId = (!api && chosenDevice.value && data.buttons[chosenDevice.value] ? chosenDevice.value : data.device) || null;
    const device = devices.find((each) => each.id === deviceId) || null;
    const said = api ? data.api.button : (deviceId && data.buttons[deviceId]) || data.noDevice;
    const differs = live && ((config.value && config.value !== run.config) || (!api && deviceId && deviceId !== run.device));
    const back = () => { config.value = null; chosenDevice.value = null; };
    const chose = (name) => { config.value = name; };

    // One start at a time, whichever way it was pressed (Run, ↩ on a row, a double press).
    const press = async (button, onDevice = deviceId) => {
      if (going.current) return;
      going.current = true;
      try {
        await R.start(ticket, { config: data.config, device: api ? null : onDevice, replaces: button.replaces });
        back();
        requestAnimationFrame(() => root.current?.querySelector('[data-act=stop]')?.focus());
      } catch (error) {
        fail(error);
      } finally {
        going.current = false;
        resource.reload().catch((error) => WB.quiet(error, 'the Run screen'));
      }
    };
    // A double press starts at once, but never replaces another ticket's app; ↩ presses whatever Run says.
    const runOn = (target, { double }) => {
      chosenDevice.value = target.id;
      const button = data.buttons[target.id];
      if (!button || button.off || (double && button.tone === 'warn')) return;
      press(button, target.id);
    };

    const configMenu = live ? html`<${R.ConfigMenu} data=${data} chose=${chose} quiet=${true} />` : null;
    const top = html`<div class="rn-top">
      ${live || run?.state === 'failed' ? html`<${R.Card} run=${run} ticket=${ticket} configMenu=${configMenu} />` : null}
      ${!live || differs ? html`<${R.Form} data=${data} device=${device} chose=${chose} cancel=${differs ? back : null} run=${press} said=${said} />` : null}</div>`;
    if (api) return html`<div class="rn-screen is-api" ref=${root}>${top}</div>`;
    return html`<div class="rn-screen" ref=${root}>${top}
      <div class="rn-below">
        <${D.Picker} platforms=${data.platforms} chosen=${deviceId} mine=${live ? run.device : null} onChoose=${(target) => { chosenDevice.value = target.id; }} onRun=${runOn} />
        <${R.Shots} ticket=${ticket} shots=${data.shots || []} changed=${() => resource.reload()} /></div></div>`;
  }

  Object.assign(R, { Screen });
})();
