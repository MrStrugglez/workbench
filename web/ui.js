// WB.ui: what components are written with (docs/state.md). Preact, its hooks, htm and Signals come from web/vendor/
// (loaded first, never edited); this adds Workbench's own small hooks and parts: useEvent, useEvery, useHash, Html,
// Icon, Boundary (a part that throws shows "This part failed" in its own place) and mount (a component into an element).

(() => {
  const { h, render, Fragment, Component, createContext, createRef, toChildArray } = window.preact;
  const hooks = window.preactHooks;
  const { signal, computed, effect, batch, untracked, useSignal, useComputed, useSignalEffect } = window.preactSignals;
  const { useEffect, useRef } = hooks;

  // Hears a WB event while the component is there, with the latest listener.
  function useEvent(name, listener) {
    const latest = useRef(listener);
    latest.current = listener;
    useEffect(() => {
      const hear = (value) => latest.current(value);
      WB.on(name, hear);
      return () => WB.off(name, hear);
    }, [name]);
  }

  // Runs every `ms` while the component is there and the window is shown; null or 0 stops it.
  function useEvery(ms, run) {
    const latest = useRef(run);
    latest.current = run;
    useEffect(() => {
      if (!ms) return undefined;
      const timer = setInterval(() => { if (!document.hidden) latest.current(); }, ms);
      return () => clearInterval(timer);
    }, [ms]);
  }

  // The address after the #, as a signal.
  const hash = signal(location.hash.slice(1));
  window.addEventListener('hashchange', () => { hash.value = location.hash.slice(1); });
  const useHash = () => hash.value;

  // HTML made by WB.markdown, the highlighter or another of core's escaping drawers.
  // `innerRef` reaches the element (a function component can't take `ref`).
  const Html = ({ html, tag = 'div', innerRef, ...rest }) => h(tag, { ...rest, ref: innerRef, dangerouslySetInnerHTML: { __html: html } });

  const Icon = ({ name }) => h('svg', { class: 'icon', 'aria-hidden': 'true' }, h('use', { href: `#i-${name}` }));

  class Boundary extends Component {
    componentDidCatch(error) {
      this.setState({ error });
      WB.listenerFailed(this.props.label || 'a part of the page', error);
    }

    render({ children }, { error }) {
      if (!error) return children;
      return h('div', { class: 'part-failed' }, 'This part failed. ',
        h('button', { type: 'button', class: 'link-button', onClick: () => this.setState({ error: null }) }, 'Try again'));
    }
  }

  // Draws a component into an element, inside a Boundary; answers the function that takes it out again.
  function mount(element, component, props = {}, label) {
    render(h(Boundary, { label }, h(component, props)), element);
    return () => render(null, element);
  }

  WB.ui = {
    h, render, Fragment, Component, createContext, createRef, toChildArray, ...hooks,
    signal, computed, effect, batch, untracked, useSignal, useComputed, useSignalEffect,
    html: window.htm.bind(h),
    hash, useHash, useEvent, useEvery, Html, Icon, Boundary, mount,
  };
})();
