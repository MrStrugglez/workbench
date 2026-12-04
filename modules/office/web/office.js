// The Office view: the agent office, with your agents walking between its rooms as they work. It runs in its own
// frame (office/), which exists only while this view is open, so a closed office costs nothing. Its sidebar link
// comes from module.json.

(() => {
  WB.registerView('office', {
    mount(element) {
      element.innerHTML = '<iframe class="office-frame" src="/m/office/web/office/index.html" title="Agent office"></iframe>';
    },
    unmount(element) {
      element.innerHTML = '';
    },
  });
})();
