// Where you write: Words (a text box that keeps what's typed and pasted in the ticket's state, not in the page) and LineBox, the new
// comment under the lines it's about. Private is a note stuck to the code, GitLab a framed public record. Switching keeps the text.
// data-box marks what ⌘↩ looks for (ui/review-comment-keys.js): it presses [data-add] in it, which no public button ever has.

(() => {
  const { html, useRef, useEffect, useLayoutEffect, useEscape, Icon, ActButton, PublicButton } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const O = R.order;
  const G = R.going;

  function Shots({ ids, remove }) {
    if (!ids.length) return null;
    return html`<div class="shot-strip">${ids.map((id) => html`<div class="shot" key=${id}><img src=${`/api/images/${encodeURIComponent(id)}`} alt="Screenshot" />
      <button type="button" class="shot-remove" title="Remove" onClick=${() => remove(id)}><${Icon} name="x" /></button></div>`)}</div>`;
  }

  // `write(change)` gets { body } or { images }. Screenshots pasted or dropped are kept as soon as they're uploaded.
  const taking = new WeakMap(); // text box → its screenshots on their way into the state
  R.imagesIn = (selector) => taking.get(document.querySelector(`${selector} textarea`));

  function Words({ words, write, images = false, busy, ...rest }) {
    const input = useRef(null);
    const latest = useRef(words);
    latest.current = words;
    const takeImages = async () => {
      const element = input.current;
      const ids = await WB.images.ready(element);
      if (!ids.length || !WB.images.count(element)) return;
      WB.images.clear(element);
      write({ images: [...latest.current.images, ...ids] });
    };
    // An empty one is as high as its rows: measuring it would only cost a frame while you scroll.
    useLayoutEffect(() => {
      if (words.body) WB.fitHeight(input.current);
      else input.current.style.height = '';
    }, [words.body]);
    useEffect(() => {
      const element = input.current;
      const take = () => { if (WB.images.count(element)) taking.set(element, takeImages()); };
      element.addEventListener('images-changed', take);
      return () => element.removeEventListener('images-changed', take);
    }, []);
    return html`<div class="cr-words"><textarea ref=${input} data-images=${images ? '' : null} readonly=${busy} value=${words.body}
        onInput=${(event) => write({ body: event.currentTarget.value })} ...${rest}></textarea></div>
      ${images ? html`<${Shots} ids=${words.images} remove=${(id) => write({ images: words.images.filter((each) => each !== id) })} />` : null}`;
  }

  const Trouble = ({ desk, id }) => (desk.talk.trouble.value[id] ? html`<div class="act-error error-text small" role="alert">${desk.talk.trouble.value[id]}</div>` : null);

  // The bar names an unfinished comment while its box is out of sight.
  function useSeen(element, desk) {
    useEffect(() => {
      const seen = new IntersectionObserver((entries) => { desk.boxSeen.value = entries[entries.length - 1].isIntersecting; }, { root: element.current.closest('.cr-paper') });
      seen.observe(element.current);
      return () => {
        seen.disconnect();
        desk.boxSeen.value = false;
      };
    }, [desk]);
  }

  function Kinds({ desk, isPublic, why }) {
    const pick = (kind, event) => {
      desk.write({ kind, fell: false });
      G.focus(event.currentTarget.closest('[data-box]').querySelector('textarea'));
    };
    return html`<span class="cr-kinds" role="group" aria-label="Who reads it">
      <button type="button" data-kind="private" aria-pressed=${isPublic ? 'false' : 'true'} onClick=${(event) => pick('private', event)}><${Icon} name="lock" />Private</button>
      ${desk.mr.value ? html`<button type="button" data-kind="gitlab" aria-pressed=${isPublic ? 'true' : 'false'} aria-disabled=${why ? 'true' : null} data-line=${why}
        onClick=${(event) => { if (!why) pick('gitlab', event); }}><${Icon} name="globe" />GitLab</button>` : null}</span>`;
  }

  function Adding({ desk }) {
    const add = async () => {
      await R.imagesIn('[data-box="comment"]');
      if (!desk.isWritten()) return G.focus(document.querySelector('[data-box="comment"] textarea'));
      await desk.talk.add();
      return G.focus(document.querySelector('.cr-paper'));
    };
    return html`<${ActButton} class="button primary" act=${`review add ${desk.key}`} task=${desk.talk.trying('box', add)} error="beside" busy="Adding…" data-add title="⌘ Return">Add to review<//>`;
  }

  function Posting({ desk }) {
    const post = async () => {
      if (!desk.words.peek().body.trim()) return G.focus(document.querySelector('[data-box="comment"] textarea'));
      await desk.talk.comment();
      WB.toast('Posted on GitLab as you');
      return G.focus(document.querySelector('.cr-paper'));
    };
    const off = desk.unreached.value;
    return html`<${PublicButton} act=${`review comment ${desk.key}`} task=${desk.talk.trying('box', post)} error="beside" busy="Posting…" disabled=${off} data-public
      title=${off ? "GitLab can't be reached" : null}>Comment on GitLab<//>`;
  }

  function LineBox({ desk, box, gone = false }) {
    const element = useRef(null);
    const words = desk.words.value;
    const mr = desk.mr.value;
    const why = O.whyPrivate(desk.files.value.find((file) => file.path === box.path), box) || (words.images.length ? "A screenshot can't go on GitLab from here" : null);
    const fell = words.kind === 'gitlab' && Boolean(mr && why);
    // Private from then on, until you pick GitLab again: the button under your hand never turns public by itself.
    useLayoutEffect(() => { if (fell) desk.write({ kind: 'private', fell: true }); }, [fell]);
    const isPublic = words.kind === 'gitlab' && Boolean(mr) && !why;
    const count = box.endLine - box.line + 1;
    useSeen(element, desk);
    // Escape in a box with nothing in it closes it.
    useEscape(WB.ESCAPE.typing - 1, () => {
      if (!element.current?.contains(document.activeElement) || desk.isWritten()) return false;
      G.dropBox(desk);
      return true;
    });
    const lines = count === 1 ? '' : isPublic ? ` · on line ${box.endLine}` : ` · ${count} lines`;
    return html`<div class=${`cr-thread cr-${isPublic ? 'gitlab' : 'private'} cr-new`} data-box="comment" data-spot=${G.spotOf(box)} data-public-box=${isPublic ? '' : null} ref=${element}>
      <div class="cr-who"><${Kinds} desk=${desk} isPublic=${isPublic} why=${why} /><span class="muted small">${isPublic ? `Everyone on !${mr} reads it` : 'Only you and Claude'}${lines}${gone ? ' · this line has changed since' : ''}${
        words.fell && why ? ` · ${why}` : ''}</span></div>
      <${Words} words=${words} write=${desk.write} images=${!isPublic} busy=${desk.talk.doing.value.box} rows="3" aria-label="Your comment"
        placeholder=${isPublic ? 'Comment on GitLab as you' : 'What should Claude change or explain?'} />
      <div class="cr-acts">${isPublic ? html`<${Posting} key="public" desk=${desk} />` : html`<${Adding} key="private" desk=${desk} />`}
        <button type="button" class="cr-quiet-button" data-drop disabled=${desk.talk.doing.value.box} onClick=${() => G.dropBox(desk)}>Delete</button></div>
      <${Trouble} desk=${desk} id="box" />
    </div>`;
  }

  Object.assign(R, { Words, Trouble, LineBox });
})();
