// The merge request's screen in words, for what the server leaves to the page: which controls say what, when a description folds, and what
// stops a press (docs/ticket-revamp/specs/merge-request.md). What blocks the merge and its heading are the server's.

(() => {
  const FOLD_FROM = 12;
  const FOLD_TO = 9;
  const STAGES = { success: 'done', failed: 'bad', running: 'run', pending: 'wait', created: 'wait', preparing: 'wait', waiting_for_resource: 'wait', scheduled: 'wait', manual: 'wait', skipped: 'off', canceled: 'off' };
  const STAGE_SAYS = { success: 'passed', failed: 'failed', running: 'running', skipped: 'skipped', canceled: 'cancelled', manual: 'starts by hand' };
  const STOPPED = /^aborted the automatic merge because the source branch was updated/i;
  const ABOUT_AUTO = /automatic(ally)? merge|auto-merge|merge automatically/i;

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
  const firstName = (name) => name.split(/\s+/)[0] || name;
  // First names, but whole ones where two of those to choose from share the first.
  const shorts = (people, all) => listed(people.map((one) => (all.filter((each) => firstName(each.name) === firstName(one.name)).length > 1 ? one.name : firstName(one.name))));
  const workIn = ({ files, commits }) => listed([files && plural(files, 'uncommitted file'), commits && plural(commits, 'unpushed commit')].filter(Boolean));

  const lines = (text) => (text ? text.split('\n').length : 0);
  const folds = (count) => count > FOLD_FROM;

  const stages = (found) => found.map(({ name, status }) => ({ name, state: STAGES[status] || 'wait', says: STAGE_SAYS[status] || 'waiting' }));
  const approvals = ({ reviews, approvals: counted }) => {
    const given = reviews.filter((one) => one.approved).map((one) => ({ name: one.name, state: 'done', says: 'approved' }));
    const missing = reviews.filter((one) => !one.approved).map((one) => ({ name: one.name, state: one.changes ? 'bad' : 'wait', says: one.changes ? 'requested changes' : 'not yet' }));
    const wanted = Math.max(counted.required, given.length);
    const rest = Array.from({ length: Math.max(0, wanted - given.length - missing.length) }, () => ({ name: 'Someone', state: 'wait', says: 'not yet' }));
    return [...given, ...missing, ...rest].slice(0, wanted);
  };

  // A push ended a merge that was waiting for its pipeline, and nothing was decided since.
  const wasStopped = (page) => {
    const about = page.state === 'opened' && !page.autoMerge ? page.talk.filter((entry) => entry.kind === 'event' && ABOUT_AUTO.test(entry.text)) : [];
    return Boolean(about.length) && STOPPED.test(about[about.length - 1].text);
  };

  // Why someone who wanted changes can't be asked again yet, or null.
  const notAgain = (one, work) => (one.open ? 'Settle the thread first' : work.files || work.commits ? 'Push your work first' : null);

  const makes = (form) => {
    const card = form.column && form.column !== form.card ? `, card to ${form.column}` : '';
    return `${form.toPush ? `Push ${plural(form.toPush, 'commit')} and create it` : 'Create it'}${card}`;
  };
  const notMade = (form, title) => {
    if (!form.commits) return 'There’s nothing to merge yet: commit something first.';
    if (form.toPull) return `GitLab has ${plural(form.toPull, 'commit')} on this branch that aren’t here. Pull them in first.`;
    return title.trim() ? null : 'It needs a title.';
  };

  // What the card does when the reviewers change: the step, or null.
  const cardStep = (was, now) => (Boolean(was.length) === Boolean(now.length) ? null : now.length ? 'review' : 'progress');

  // The question is about what was on the screen when it opened. Why it can't stay open, or null.
  const overtaken = (asked, page, target) => {
    if (page.state !== 'opened') return 'It isn’t open any more.';
    if (page.sha !== asked.sha) return 'Someone pushed to this branch since you looked. Nothing was merged.';
    if (workIn(page.work) !== asked.work) return 'Your work on this Mac changed since you asked. Nothing was merged.';
    if ((page.box.merge?.caution || null) !== asked.caution) return 'Something changed on the merge request since you asked. Nothing was merged.';
    const { merge } = page.box;
    if (merge && !merge.set && !merge.why && (asked.auto ? merge.auto : merge.now)) return null;
    return page.box.count ? 'Something blocks it now. Nothing was merged.' : `It can’t merge into ${target} right now. Nothing was merged.`;
  };

  WB.mrPage = { words: { FOLD_TO, plural, listed, shorts, workIn, lines, folds, stages, approvals, wasStopped, notAgain, makes, notMade, cardStep, overtaken } };
})();
