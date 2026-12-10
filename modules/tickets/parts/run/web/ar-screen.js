// The Run tab's device (ar-tab.js), beside the Tasks: the device the app runs on, in a phone's frame, with its name
// and how it's doing. Its screen itself comes next (mirrored from the device with scrcpy's server); until then the
// frame says so. A.Screen({ now }).

(() => {
  const { html, Icon } = WB.ui;
  const A = WB.appRun;

  function Screen({ now }) {
    const live = A.isLive(now);
    return html`<aside class="ar-screen" aria-label="Device screen">
      <div class="ar-col-head">
        <span class="ar-screen-name">${now?.deviceName || 'Device'}</span>
        ${live ? html`<span class=${`ar-screen-state is-${now.state}`}>${now.state === 'running' ? 'App running' : 'Starting…'}</span>` : null}
      </div>
      <div class="ar-device">
        <div class="ar-device-glass">
          <${Icon} name="phone" />
          <p>The device's screen will show here, live, to use from Workbench.</p>
        </div>
      </div>
    </aside>`;
  }

  A.Screen = Screen;
})();
