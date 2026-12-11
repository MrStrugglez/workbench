"""What can be done on a ticket's Git screen now, and in words why not (docs/ticket-revamp/specs/git.md). The page shows these reasons and the
server refuses by the same ones.

A state is what wb_git_look gathers. `working` is Claude's chat in the folder, `busy` what else runs there: [{what, refuses: [acts]}]."""

WORKING = 'Claude is working here. Stop it or let it finish first.'
LOOK_AGAIN = 'The files changed since you looked. Look again.'
NEW_COMMIT = "There's a new commit since you looked."
GIT_BUSY = 'Git is busy in this folder. Try again in a moment.'
DOING = {'merge': 'merge', 'rebase': 'rebase', 'cherry-pick': 'cherry-pick', 'revert': 'revert', 'bisect': 'bisect'}


def several(count, one, many=None):
    return f'{count} {one if count == 1 else many or one + "s"}'


def first_of(*reasons):
    return next((reason for reason in reasons if reason), None)


def reasons(state):
    """{act: why it can't be done now, or None}."""
    return {act: rule(state) for act, rule in RULES.items()}


def finish_first(state):
    return f"Finish the {DOING[state['operation']['kind']]} first" if state['operation'] else None


def not_here(state):
    return None if state['folder'] else "The branch isn't checked out. Open a worktree first."


def occupied(state, act, where=None):
    """Claude, the app or a task is at work in the folder (or in `where`)."""
    place = where or state
    if place['working']:
        return WORKING if place is state else f"Claude is working in {place['name']}. Stop it or let it finish first."
    found = next((each for each in place['busy'] if act in each['refuses']), None)
    return f"{found['what']} is running here. Stop it first." if found else None


def commit(state):
    return first_of(not_here(state), finish_first(state), None if state['files'] else 'Nothing to commit')


def push(state):
    if state['merged']:
        return 'Merged'
    if not state['local'] or not state['head']:
        return 'Nothing to push'
    if state['operation']:
        return f"After the {DOING[state['operation']['kind']]}"
    if state['toPull']:
        return 'Pull first'
    return 'All pushed' if state['allPushed'] else None


def commit_and_push(state):
    return first_of(commit(state), 'Merged' if state['merged'] else None, 'Pull first' if state['toPull'] else None)


def hand_commit(state):
    return first_of(not_here(state), 'Claude is working here' if state['working'] else None, finish_first(state), 'Merged' if state['merged'] else None,
                    'Pull first' if state['toPull'] else None, None if state['files'] else 'Nothing to commit')


def pull(state):
    return first_of('Nothing to pull' if not state['toPull'] else None, not_here(state), finish_first(state), occupied(state, 'pull'),
                    in_the_way(state['pullTouches'], state['pullBlocked'], 'GitLab'), unseen(state['pullHidden'], 'A pull'), rewrites(state), by_hand(state))


def unseen(paths, act):
    """Edits git was told not to look at, which the act would write over."""
    if not paths:
        return None
    return f"{named(paths)} {'has edits' if len(paths) == 1 else 'have edits'} git was told not to look at, and {act.lower()} would write over them. Put them somewhere else first."


def by_hand(state):
    return (f"Your branch has a merge with changes made by hand, and a pull would lose them. Merge origin/{state['branch']} in by hand instead."
            if state['pullByHand'] else None)


def rewrites(state):
    return (f"Your branch has commits of {state['target']} that a pull would write anew. Merge origin/{state['branch']} in by hand instead."
            if state['pullRewrites'] else None)


def merge(state):
    """Conflicts that will come don't refuse it: the merge then stops at them, for you to resolve (Merge and resolve)."""
    if state['operation']:
        return 'Merging now' if state['operation']['kind'] == 'merge' else finish_first(state)
    return first_of('Merged' if state['merged'] else None, None if state['behind'] else 'Nothing new', not_here(state), occupied(state, 'merge'),
                    in_the_way(state['mergeTouches'], state['mergeBlocked'], state['target']), unseen(state['mergeHidden'], 'A merge'), unknown(state))


def unknown(state):
    return f"Git can't tell what merging {state['target']} would give." if state['conflicts'] is None else None


def will_conflict(state):
    """For a merge that was meant to be clean."""
    return f"{several(len(state['conflicts']), 'file')} will conflict" if state['conflicts'] else None


def in_the_way(touched, blocked, whose):
    if touched:
        return f"{whose} also changed {named(touched)}. Commit or stash {'it' if len(touched) == 1 else 'them'} first."
    if blocked:
        return f"{whose} has a new file {blocked[0]}, and you have one there that git ignores. Move yours away first."
    return None


def named(paths):
    names = [path.rsplit('/', 1)[-1] for path in paths]
    return names[0] if len(names) == 1 else f'{names[0]} and {names[1]}' if len(names) == 2 else f'{names[0]} and {len(names) - 1} more'


def restore(state):
    return first_of(not_here(state), finish_first(state), occupied(state, 'restore'))


def put_back(state):
    ours = state['operation'] and state['operation']['ours']
    return first_of(None if ours else 'Nothing to put back', occupied(state, 'putBack'))


def lend(state):
    if state['place'] != 'worktree':
        return "The branch isn't in its worktree."
    return first_of(moving(state, 'lend'), clone_free(state, 'lend'))


def hand_back(state):
    if state['place'] != 'clone':
        return "The branch isn't in your clone."
    if not state['worktrees']:
        return 'Worktrees are turned off (Settings, Modules).'
    return first_of(moving(state, 'handBack'), worktree_free(state, 'handBack'))


def moving(state, act):
    files = len(state['files']) + len(state['nested'])
    return first_of(occupied(state, act), finish_first(state), f"Commit or stash your {several(files, 'file')} first" if files else None)


def clone_free(state, act):
    return other_free(state['clone'], act, 'Your clone')


def worktree_free(state, act):
    return other_free(state['worktree'], act, 'Its worktree')


def other_free(place, act, name):
    """The folder the branch goes to has to be free too. None: it isn't there yet."""
    if not place:
        return None
    files = place['files']
    return first_of(occupied(None, act, place),
                    f"A {DOING[place['operation']]} is going on in {place['name']}. Finish it first." if place['operation'] else None,
                    f"{name} has {several(files, 'uncommitted file')}. Commit or stash {'it' if files == 1 else 'them'} first." if files else None,
                    f"{name} is on {several(place['loose'], 'commit')} that no branch has. Put {'it' if place['loose'] == 1 else 'them'} on a branch first."
                    if place['loose'] else None)


def remove(state):
    if not state['worktree']:
        return 'There is no worktree.'
    if not state['worktree']['ours']:
        return "Workbench didn't make this worktree, so it doesn't remove it."
    setting_up = 'Its setup is still running.' if (state['setup'] or {}).get('state') == 'running' else None
    if state['place'] == 'worktree':
        return first_of(moving(state, 'remove'), setting_up)
    return first_of(worktree_free(state, 'remove'), setting_up)


def open_worktree(state):
    if state['place']:
        return 'The branch is checked out already.'
    if not state['worktrees']:
        return 'Worktrees are turned off (Settings, Modules).'
    return first_of(finish_first(state), None if state['head'] else 'There is no branch yet.', worktree_free(state, 'open'))


def set_up(state):
    if state['place'] != 'worktree' or not state['setupCommand']:
        return 'This project has no setup command.'
    return first_of('Its setup is running.' if (state['setup'] or {}).get('state') == 'running' else None)


# A merge going on

def merging(state):
    return bool(state['operation']) and state['operation']['kind'] == 'merge'


def no_merge(state):
    return None if merging(state) else 'There is no merge going on.'


def commit_merge(state):
    left = (state['merging'] or {}).get('unresolved', 0)
    return first_of(no_merge(state), occupied(state, 'commitMerge'), f"Commit merge: {left} still to resolve" if left else None)


def use_version(state):
    return first_of(no_merge(state), occupied(state, 'useVersion'))


def abort(state):
    return first_of(no_merge(state), occupied(state, 'abort'))


# Taking work back, and setting it aside

def undo_hidden(state):
    """Why there's no Undo commit at all (rule 8): only the newest commit, while it isn't on GitLab, isn't a merge and has a parent."""
    newest = state['newest']
    return first_of(not_here(state), 'Merged' if state['merged'] else None, finish_first(state), None if newest else 'No commit to undo',
                    'It is on GitLab' if newest and newest['onGitLab'] else None, 'It is a merge' if newest and newest['parents'] > 1 else None,
                    'It is the first commit' if newest and not newest['parents'] else None)


def undo_commit(state):
    return first_of(undo_hidden(state), occupied(state, 'undoCommit'))


def redo_commit(state):
    return first_of(not_here(state), 'Merged' if state['merged'] else None, finish_first(state), occupied(state, 'undoCommit'))


def discard(state):
    return first_of(not_here(state), finish_first(state), occupied(state, 'discard'), None if state['files'] else 'Nothing to discard')


def stash(state):
    return first_of(not_here(state), finish_first(state), occupied(state, 'stash'), None if state['files'] else 'Nothing to stash')


def unstash(state):
    return first_of(not_here(state), finish_first(state), occupied(state, 'unstash'))


def clean_up(state):
    """After the merge request was merged: the worktree goes (as Remove), and the local branch when rule 15 proves it merged."""
    cleaning = state['cleanUp']
    if not state['merged']:
        return 'Not merged yet'
    if not cleaning:
        return 'Nothing to clean up'
    if state['place'] == 'clone':
        return 'The branch is in your clone. Hand it back first.'
    return remove(state) if state['worktree'] else None


RULES = {'commit': commit, 'push': push, 'commitPush': commit_and_push, 'handCommit': hand_commit, 'pull': pull, 'merge': merge, 'restore': restore,
         'putBack': put_back, 'lend': lend, 'handBack': hand_back, 'remove': remove, 'open': open_worktree, 'setUp': set_up,
         'commitMerge': commit_merge, 'useVersion': use_version, 'abort': abort, 'undoCommit': undo_commit, 'redoCommit': redo_commit, 'discard': discard, 'stash': stash,
         'unstash': unstash, 'cleanUp': clean_up}
