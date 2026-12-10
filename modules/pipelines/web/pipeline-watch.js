// Kept fresh all the time the page is open: the rail badge (your open MRs whose pipeline failed, asked every few
// minutes, keeping the last count when an ask fails) and watched pipelines (Watch, or pushed from Workbench), asked
// about every few seconds while any are; each that ended is told once, as a Mac notification and a toast.

(() => {
  function drawBadge(state) {
    if (!state.data) return;
    const { count, failed } = state.data;
    const title = failed.map((f) => `!${f.mr} ${f.title}`).join('\n');
    WB.rail.count('pipelines', count, 'ci-failed-badge', `${count} of your MRs' pipelines failed:\n${title}`);
  }

  function announce(finished) {
    for (const ended of finished) {
      const { label } = WB.pipelineGraph.status(ended.status);
      const where = ended.project.split('/').slice(-2).join('/');
      WB.notify(`Pipeline ${label.toLowerCase()}`, `${ended.ref} · ${where}${ended.title ? ` · ${ended.title}` : ''}`);
      WB.toast(`Pipeline <a href="#pipelines/${encodeURIComponent(ended.project)}/${ended.id}">#${ended.id}</a> ${WB.esc(`${label}: ${ended.ref}`)}`,
        ended.status === 'failed' ? 'error' : 'info');
    }
    WB.emit('pipeline-changed');
  }

  const again = (resource, what) => resource.reload().catch((error) => WB.quiet(error, what));

  WB.on('ready', () => {
    const failed = WB.pipelines.failed();
    failed.watch(drawBadge);
    WB.on('pipeline-changed', () => again(failed, 'asking for failed pipelines'));
    WB.pipelines.onEnded(announce);
    const watched = WB.pipelines.watched();
    watched.watch(() => undefined);
    WB.on('pipelines-watching', () => again(watched, 'asking about watched pipelines'));
  });
})();
