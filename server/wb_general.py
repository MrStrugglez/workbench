"""General chats: everyday questions that don't belong to a ticket. They run in the folder holding your clones (not
in any one repo), so Claude can read every repo, and the agent map never ties them to a ticket or branch."""

import os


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
