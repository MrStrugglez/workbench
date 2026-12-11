// The form on the Run screen (docs/ticket-revamp/specs/run.md, "The Run button and the line under it"): the configuration, the device, and
// the Run button the server worked out for them, with its line under it. Run never opens a dialog: what it would replace is in its words.
//   <R.ConfigMenu data chose quiet />   <R.Form data ticket device chose cancel run />

(() => {
  const { html, useRef, Icon, Ago } = WB.ui;
  const R = WB.tickets.runApp;
  const D = WB.devices;

  const hint = (config) => (config.off ? 'off' : [config.flavor, config.envFile].filter(Boolean).join(', '));

  // The configurations, the chosen one ticked; one only: plain text.
  function ConfigMenu({ data, chose, quiet }) {
    const configs = data.configs || [];
    if (configs.length < 2) return html`<span class=${`rn-config${quiet ? ' is-quiet' : ''}`}>${data.config}</span>`;
    const open = (event) => {
      const button = event.currentTarget;
      WB.menu(button, configs.map((config) => ({ label: config.name, hint: hint(config), icon: config.name === data.config ? 'check' : undefined,
        run: () => { chose(config.name); requestAnimationFrame(() => button.focus()); } })));
    };
    return html`<button type="button" class=${`rn-config${quiet ? ' is-quiet' : ' button'}`} aria-haspopup="menu" data-act="config" onClick=${open}>
      <span class="rn-config-name">${data.config}</span><${Icon} name="chevron" /></button>`;
  }

  // Run, Run again, Replace #353 and run, Run here instead; amber when it replaces another ticket's app.
  function Go({ said, press }) {
    const settled = D.useSettled(`${said.label} ${said.off} ${said.tone}`);
    const busy = useRef(false);
    const go = async () => {
      if (busy.current || said.off) return;
      busy.current = true;
      try {
        await press(said);
      } finally {
        busy.current = false;
      }
    };
    return html`<button type="button" class=${`button primary rn-run${said.tone === 'warn' ? ' is-warn' : ''}`} data-act="run" disabled=${said.off}
      onClick=${settled(go)}><${Icon} name="play" />${said.label}</button>`;
  }

  // Why the screen has nothing to run, and what was said when the last run ended.
  // "Stopped by itself 2 min ago: lost connection to the device", "Stopped: Replaced by #356", "Stopped: Workbench closed".
  function Stopped({ run }) {
    if (run?.state !== 'stopped' || !run.why) return null;
    const own = run.why.startsWith('Stopped by itself');
    const rest = own ? run.why.slice('Stopped by itself'.length) : `: ${run.why}`;
    return html`<p class=${`rn-ended${run.whyTone ? ` is-${run.whyTone}` : ''}`}>${own ? 'Stopped by itself' : 'Stopped'}${own && run.ended ? html` <${Ago} at=${run.ended} />` : null}${rest}</p>`;
  }

  function Form({ data, device, chose, cancel, run, said }) {
    const api = Boolean(data.api);
    return html`<div class=${`rn-form${cancel ? ' is-under' : ''}`}>
      <${Stopped} run=${data.run} />
      <div class="rn-form-row">
        <${ConfigMenu} data=${data} chose=${chose} />
        ${api ? html`<span class="rn-on">on This Mac, port ${data.api.port}</span>`
          : device ? html`<span class="rn-on">on</span><span class="rn-device"><${D.Glyph} device=${device} />${device.name}</span>` : null}
        <span class="spacer"></span>
        ${cancel ? html`<button type="button" class="button" data-act="cancel" onClick=${cancel}>Cancel</button>` : null}
        <${Go} said=${said} press=${run} /></div>
      <p class=${`rn-line${said.tone ? ` is-${said.tone}` : ''}`}>${said.line || ' '}</p></div>`;
  }

  Object.assign(R, { ConfigMenu, Form });
})();
