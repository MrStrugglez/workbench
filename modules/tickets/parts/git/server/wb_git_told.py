"""What goes wrong in git or on the way to GitLab, as the words the user reads (docs/ticket-revamp/specs/git.md, "When it goes wrong"), and the
checks every press starts with."""

import contextlib

import wb_git
import wb_git_turn
import wb_gitlab
from wb_git_commit import Landed, Moved
from wb_git_files import NotPossible
from wb_git_merge import DoesNotFit
from wb_git_remote import Away, Behind, Refused
from wb_git_rules import GIT_BUSY, LOOK_AGAIN, NEW_COMMIT
from wb_git_run import HookStopped, busy_index
from wb_shared import Conflict

SAID_SHOWN = 6000


@contextlib.contextmanager
def told(what='commit'):
    """Turns what's raised inside into the user's words. `what` a hook stopped."""
    try:
        yield
    except HookStopped as error:
        raise Conflict(f'The {what} was stopped by a hook', {'kind': 'hook', 'hook': error.hook, 'output': error.said[-SAID_SHOWN:]})
    except Moved:
        raise Conflict(NEW_COMMIT, {'kind': 'look'})
    except Landed:
        raise Conflict('Your commit is on the branch, on top of a commit that came meanwhile. Look at the history before you push.', {'kind': 'look'})
    except DoesNotFit:
        raise Conflict('Your commits conflict with the ones on GitLab, so nothing changed.', {'kind': 'pullConflicts'})
    except Away:
        raise Conflict(f"Can't reach {wb_gitlab.host()}. Is the VPN connected?", {'kind': 'away'})
    except Behind:
        raise Conflict("GitLab has commits you don't.", {'kind': 'behind'})
    except Refused as error:
        raise Conflict(str(error)[-SAID_SHOWN:], {'kind': 'refused'})
    except NotPossible as error:
        raise Conflict(str(error))
    except wb_git_turn.Busy as error:
        raise Conflict(str(error))
    except wb_git.GitError as error:
        if '.lock' in str(error) and 'File exists' in str(error):
            raise Conflict(GIT_BUSY)
        raise Conflict(str(error)[-SAID_SHOWN:])


def require(state, act):
    """Refuses with the reason the page has for it too."""
    reason = state['off'][act]
    if reason:
        raise Conflict(reason)


def require_free(folder):
    if busy_index(folder):
        raise Conflict(GIT_BUSY)


def require_same(state, body):
    """What's about to change is what was looked at."""
    if body.get('head') != state['head']:
        raise Conflict(NEW_COMMIT, {'kind': 'look'})
    if body.get('seen') != state['seen'] or body.get('branch') != state['branch']:
        raise Conflict(LOOK_AGAIN, {'kind': 'look'})
