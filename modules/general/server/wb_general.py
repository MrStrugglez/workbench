"""General chats: everyday questions that don't belong to a ticket. They run in the folder holding your clones (not
in any one repo), so Claude can read every repo, and the agent map never ties them to a ticket or branch. The folder
comes from the repos module (its service); you can choose another in Settings → Chats."""

import os

from wb_shared import ROOT, Conflict


def folder(roots, repos, chosen=''):
    """The folder you chose in Settings; else your first clones folder, else the folder all the clones share, else
    your home folder."""
    if chosen and os.path.isdir(os.path.expanduser(chosen)):
        return os.path.expanduser(chosen)
    for root in roots:
        path = os.path.expanduser(root)
        if os.path.isdir(path):
            return path
    paths = list(repos)
    if paths:
        shared = os.path.commonpath(paths)
        if shared not in ('/', os.path.dirname(os.path.expanduser('~'))):
            return shared
    return os.path.expanduser('~')


GUIDANCE = """This chat isn't about any one ticket: answer questions about any of the user's repos, or anything else, and
read freely. Ticket chats may be working in these clones on their own branches, so before changing files or running a
git command that changes a repo, say which repo and branch and ask first. glab is signed in here, but each glab call
asks the user: use it when they want something done on GitLab (filing a ticket from what you found, say), never to post
on their colleagues' merge requests or tickets."""


def facts(repos_by_project, workbench_root):
    lines = '\n'.join(f'- {project}: {path}' for project, path in sorted(repos_by_project.items()))
    return f"""The local clones (GitLab project: folder):
{lines or '- (none found yet)'}
- Workbench, this app: {workbench_root}"""


class General:
    def __init__(self, app):
        self.app = app
        self.repos = app.service('repos')

    def folder(self):
        config = self.app.config()
        return folder(self.repos.roots(config), self.repos.by_project().values(), config.get('generalFolder', ''))

    def info(self):
        return {'root': self.folder(), 'chats': [chat.summary() for chat in self.app.chats.for_scope('general')]}

    def new_chat(self, body):
        text = (body.get('text') or '').strip()
        chat = self.app.chats.create(None, self.folder(), text[:60] or 'Chat', body.get('mode', 'default'),
                                     facts=facts(self.repos.by_project(), ROOT), scope='general')
        self.app.deliver(chat, body)
        return {'chatId': chat.id}

    def scope(self):
        # claimsFolder: agents started outside Workbench in this folder (VS Code, the terminal) count as its chats.
        return {'label': 'Chat', 'purpose': 'Questions and lookups across all your repos, or about anything else.',
                'access': 'asks first', 'accessNote': 'Reads every clone; told to ask you before changing any repo. Each glab call asks you.',
                'runsIn': 'The general chat folder', 'told': GUIDANCE, 'facts': 'the list of local clones and their folders',
                'folder': self.folder, 'gitlab': 'asks', 'claimsFolder': True}


def save_folder(changes, config):
    if 'generalFolder' in changes:
        chosen = (changes['generalFolder'] or '').strip()
        if chosen and not os.path.isdir(os.path.expanduser(chosen)):
            raise Conflict(f"{chosen} doesn't exist.")
        config['generalFolder'] = chosen


_made = []


def the_general(app):
    """The one General of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(General(app))
    return _made[0]


def fills(app):
    general = the_general(app)
    return {'chat.scopes': lambda: {'general': general.scope()},
            'settings.values': lambda: {'generalFolderNow': general.folder()},
            'settings.save': save_folder,
            'folders.shown': lambda: [general.folder()]}


def routes(app):
    general = the_general(app)
    return {
        'GET /api/general': lambda query: general.info(),
        'POST /api/general/chat': general.new_chat,
    }
