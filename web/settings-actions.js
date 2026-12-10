// What Settings' own buttons do (settings.js offers them each click first): Show in Finder, Copy, rewriting what
// chats are told, turning a module on or off (with the ones that go with it), moving left-behind data to the Trash,
// restarting, and quitting (WB.quit). Each says what failed in the Settings window's error box.

(() => {
  // What else turns on or off with a module: what it needs (on), or what needs it (off), among those saved as on.
  function goingWith(modules, name, on) {
    const found = new Set();
    const stack = [name];
    while (stack.length) {
      const current = stack.pop();
      const next = on ? modules.find((m) => m.name === current)?.needs || []
        : modules.filter((m) => m.needs.includes(current)).map((m) => m.name);
      for (const other of next) {
        const module = modules.find((m) => m.name === other);
        if (module && module.savedOn !== on && !found.has(other)) {
          found.add(other);
          stack.push(other);
        }
      }
    }
    return [...found].map((other) => modules.find((m) => m.name === other).title);
  }

  WB.settingsActions = ({ view, dialog, draw, loadModules, loadScopes }) => {
    async function switchModule(input) {
      const name = input.dataset.module;
      const on = input.checked;
      const others = goingWith(view.modules.modules, name, on);
      const apply = async () => {
        view.modules = await WB.api('/api/modules/switch', { name, on });
        draw();
      };
      if (!others.length) {
        input.disabled = true;
        try {
          await apply();
        } catch (error) {
          dialog.showError(error);
          input.checked = !on;
        } finally {
          input.disabled = false;
        }
        return;
      }
      const title = view.modules.modules.find((m) => m.name === name).title;
      input.checked = !on;
      WB.dialog({
        title: on ? `Turn on ${title}?` : `Turn off ${title}?`,
        body: `<p>${on ? `${WB.esc(title)} needs ${WB.esc(others.join(', '))}, so ${others.length === 1 ? 'it turns' : 'they turn'} on too.`
          : `${WB.esc(others.join(', '))} ${others.length === 1 ? 'needs' : 'need'} ${WB.esc(title)}, so ${others.length === 1 ? 'it turns' : 'they turn'} off too.`}</p>
          <p class="muted small">Nothing they keep is deleted. Used from the next restart.</p>`,
        actions: [{ label: on ? 'Turn them on' : 'Turn them off', primary: true, run: apply }],
      });
    }

    function trashData(button) {
      const { trash: module, trashPath: path } = button.dataset;
      WB.dialog({
        title: 'Move it to the Trash?',
        body: `<p>Moves <code>${WB.esc(path)}</code> from Workbench's data folder to the Trash. You can put it back from there.</p>`,
        actions: [{
          label: 'Move to Trash',
          busyLabel: 'Moving…',
          primary: true,
          run: async () => {
            await WB.api('/api/modules/trash', { module, path });
            await loadModules();
          },
        }],
      });
    }

    function editTold(part) {
      const { every, scopes } = view.scopes;
      const entry = part === every.part ? every : scopes.find((s) => s.scope === part);
      WB.editTold({ part, label: part === every.part ? every.label : `${entry.label} chats`, text: entry.told, edited: entry.edited },
        () => loadScopes());
    }

    function copy(button) {
      navigator.clipboard.writeText(button.dataset.copy).then(
        () => { button.textContent = 'Copied'; },
        () => dialog.showError(new Error("Couldn't copy to the clipboard. Select the command and copy it yourself.")),
      );
    }

    // True when the button was one of Settings' own.
    function click(target) {
      const errorIn = dialog;
      if (target.dataset.reveal) WB.act(target, () => WB.api('/api/reveal', { path: target.dataset.reveal }), { errorIn });
      else if (target.dataset.copy) copy(target);
      else if (target.dataset.told) editTold(target.dataset.told);
      else if (target.hasAttribute('data-quit')) WB.quit(false);
      else if (target.hasAttribute('data-restart')) WB.restartServer();
      else if (target.dataset.trash) trashData(target);
      else return false;
      return true;
    }

    return { switchModule, click };
  };

  // Quitting stops the server and closes the window. It only asks first when Claude is working in a chat.
  async function quit(force) {
    if (window.workbenchApp) {
      window.webkit.messageHandlers.quit.postMessage(null);
      return;
    }
    try {
      await WB.api('/api/quit', { force });
    } catch (error) {
      if (force) throw error;
      WB.dialog({
        title: 'Quit Workbench?',
        body: `<p>${WB.esc(error.message)}</p><p class="muted small">You can pick the chat up again after the next start.</p>`,
        actions: [{ label: 'Quit anyway', primary: true, run: () => quit(true) }],
      });
      return;
    }
    const { html, render } = WB.ui;
    document.body.replaceChildren();
    render(html`<div class="stopped"><img src="icon-192.png" alt="" width="72" height="72" />
      <h2>Workbench stopped</h2><p class="muted">Open Workbench.app to start it again.</p></div>`, document.body);
    window.close();
  }
  WB.quit = quit;
})();
