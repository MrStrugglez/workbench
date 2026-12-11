// One file of the diff: its header, which stays at the top while you read it, with the button that marks it reviewed; a line
// saying it changed after you reviewed it; and its lines (ui/review-lines.js). A reviewed file is folded.

(() => {
  const { html, useRef, useLayoutEffect, useComputed, Icon } = WB.ui;
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const A = R.acts;
  const WORDS = { A: 'new', D: 'deleted', R: 'renamed' };

  function Mark({ desk, file, reviewed }) {
    if (reviewed) {
      return html`<button type="button" class="button cr-mark cr-marked" data-line="Take the mark off" onClick=${() => A.toggle(desk, file)}><${Icon} name="check" />Reviewed</button>`;
    }
    if (file.unseen) {
      return html`<button type="button" class="button cr-mark cr-rest" onClick=${() => A.seeRest(desk, file)}
        data-line=${`Reviewed means the whole file. ${A.lines(file.unseen)} you haven't reviewed ${file.unseen === 1 ? "isn't" : "aren't"} shown here.`}>See the rest (${A.lines(file.unseen)})</button>`;
    }
    return html`<button type="button" class="button cr-mark" data-line="Then the next file comes up (X)" onClick=${() => A.toggle(desk, file)}><${Icon} name="check" />Mark reviewed</button>`;
  }

  function Since({ desk, file }) {
    const level = desk.shown.value.level;
    if (level === 'uncommitted' || R.replyOf(level)) return null;
    const since = desk.since(file);
    if (file.undone) return html`<div class="cr-since">You reviewed this change, and it was taken back since.</div>`;
    if (!since) return html`<div class="cr-since">Changed since you reviewed it. Git no longer has the version you reviewed, so this is the whole change.</div>`;
    const base = since.target === 'overlap' ? html`<span class="muted">Includes what came from ${desk.data.value?.target}.</span>` : null;
    if (level === 'all') return html`<div class="cr-since">Changed since you reviewed it.<button type="button" class="link-button" onClick=${() => A.onlySince(desk, file)}>Only what changed since</button></div>`;
    return html`<div class="cr-since">Only what changed since you reviewed it.${base}<button type="button" class="link-button" onClick=${() => A.whole(desk, file)}>The whole change</button></div>`;
  }

  function File({ desk, file }) {
    const section = useRef(null);
    const reviewed = useComputed(() => desk.isReviewed(file)).value;
    const open = useComputed(() => desk.isOpen(file)).value;
    const changed = useComputed(() => desk.changedSince(file)).value;
    const diff = useComputed(() => desk.diffOf(file)).value;
    const folds = reviewed || desk.merged.value;
    const name = A.nameOf(file.path);
    const folder = file.path.slice(0, -name.length);
    useLayoutEffect(() => R.paper.section(file.path, section.current), [file.path]);
    const onHead = (event) => { if (folds && !event.target.closest('button') && !String(window.getSelection())) A.fold(desk, file); };
    return html`<section class=${`cr-file${open ? '' : ' cr-folded'}`} data-path=${file.path} ref=${section} aria-label=${file.path}>
      <header class=${`cr-head${folds ? ' cr-folds' : ''}`} onClick=${onHead}>
        ${folds ? html`<button type="button" class="cr-twist" aria-expanded=${open ? 'true' : 'false'} aria-label=${`${open ? 'Hide' : 'Show'} ${name}`} onClick=${() => A.fold(desk, file)}><${Icon} name="chevron" /></button>` : null}
        <span class="cr-name" title=${file.status === 'R' ? `${file.oldPath} → ${file.path}` : file.path}>${name}</span>
        ${WORDS[file.status] ? html`<span class=${`cr-word cr-is-${file.status}`}>${WORDS[file.status]}</span>` : null}
        <span class="cr-dir" title=${file.path}><bdi>${folder}</bdi></span>
        <span class="cr-stat"><span class="cr-plus">+${diff.additions}</span> <span class="cr-minus">−${diff.deletions}</span></span>
        ${desk.merged.value ? null : html`<${Mark} desk=${desk} file=${file} reviewed=${reviewed} />`}
      </header>
      ${open ? html`${changed ? html`<${Since} desk=${desk} file=${file} />` : null}<${R.Lines} desk=${desk} file=${file} />` : null}
    </section>`;
  }

  R.File = File;
})();
