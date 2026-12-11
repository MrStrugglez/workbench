"""GitLab for the workbench, through glab and its own sign-in: tickets (reading, creating, closing and their descriptions), merge requests and creating one."""

import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote, unquote

from wb_mr_conflicts import judged

GLAB_CANDIDATES = ('glab', '/opt/homebrew/bin/glab', '/usr/local/bin/glab')
GLAB_TIMEOUT_SECONDS = 60
# With WORKBENCH_OFFLINE=1 (the boot tests) a stand-in glab answers from fixtures, so nothing reaches GitLab.
OFFLINE_GLAB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tests', 'offline', 'glab'))


HTTP_401 = re.compile(r'\bhttp 401\b|\b401 unauthorized\b')  # GitLab's answer, not a 401 in an address or a hash
AUTH_FAILURES = ('unauthorized', 'unauthenticated', 'not authenticated', 'no token', 'auth login', 'invalid token',
                 'token has expired', 'token was revoked')
NETWORK_FAILURES = ('lookup', 'dial tcp', 'no such host', 'connection refused', 'i/o timeout', 'network is unreachable')


class GitLabError(Exception):
    """A GitLab call that failed. `kind` says what to do about it: 'login', 'network', 'missing' or 'other'."""

    def __init__(self, message, kind='other', command=None):
        super().__init__(message)
        self.kind = kind
        self.command = command


# The GitLab server tickets come from: set from Settings, else worked out from glab's sign-ins (wb_setup).
_host = {'name': 'gitlab.com'}


def host():
    return _host['name']


def set_host(name):
    if name != _host['name']:
        _host['name'] = name
        forget_tickets()


def login_command():
    return f'glab auth login --hostname {host()}'


def glab_program():
    if os.environ.get('WORKBENCH_OFFLINE') == '1':
        return OFFLINE_GLAB
    for candidate in GLAB_CANDIDATES:
        found = shutil.which(candidate)
        if found:
            return found
    raise GitLabError('glab is not installed. Install it with Homebrew, then log in.', 'missing',
                      f'brew install glab && {login_command()}')


def classify(message):
    lower = message.lower()
    if HTTP_401.search(lower) or any(hint in lower for hint in AUTH_FAILURES):
        return GitLabError(f"glab isn't logged in to {host()}, or its token has expired. Log in again in a terminal.",
                           'login', login_command())
    if any(hint in lower for hint in NETWORK_FAILURES):
        return GitLabError(f"Can't reach {host()}. Is the VPN connected?", 'network')
    return GitLabError(message, 'other')


def glab(*args, cwd=None):
    try:
        result = subprocess.run([glab_program(), *args], cwd=cwd, capture_output=True, text=True, encoding='utf-8',
                                errors='replace', timeout=GLAB_TIMEOUT_SECONDS, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise GitLabError(f'{host()} took too long to answer. Is the VPN connected?', 'network')
    if result.returncode != 0:
        raise classify(' '.join((result.stderr or result.stdout or 'glab failed').split()))
    return result.stdout


def glab_bytes(*args):
    """glab's answer as it came: no decoding, and no newline translation (a job log's carriage returns matter)."""
    try:
        result = subprocess.run([glab_program(), *args], capture_output=True, timeout=GLAB_TIMEOUT_SECONDS, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise GitLabError(f'{host()} took too long to answer. Is the VPN connected?', 'network')
    if result.returncode != 0:
        raise classify(' '.join(result.stderr.decode('utf-8', 'replace').split()))
    return result.stdout


def api(path, fields=None, method='GET'):
    args = ['api', '--hostname', host(), '-X', method, path]
    for name, value in (fields or {}).items():
        args += ['-f', f'{name}={value}']
    return json.loads(glab(*args) or 'null')


def api_pages(path, max_pages=20):
    """Every item a list endpoint has, a hundred at a time, up to max_pages pages."""
    joiner = '&' if '?' in path else '?'
    items = []
    for page in range(1, max_pages + 1):
        batch = api(f'{path}{joiner}per_page=100&page={page}')
        items += batch
        if len(batch) < 100:
            break
    return items


def project_path_id(project):
    return quote(project, safe='')


_lock = threading.Lock()
_tickets = {'at': 0.0, 'value': None}
_user = {'value': None}


def me():
    if _user['value'] is None:
        _user['value'] = api('user')
    return _user['value']


def username():
    return me().get('username')


def tickets(force=False):
    """Every open ticket assigned to you, in every project, newest activity first, each with its merge requests.

    Loaded from GitLab only when the page asks (opening it, Refresh, its two-minute refresh while you look at it);
    looking a ticket up in between uses that list instead of loading it again. One call for the tickets, one per
    ticket for its MRs (GitLab answers that for one ticket at a time; they run side by side), and one for every
    open MR's pipeline together."""
    with _lock:
        if not force and _tickets['value'] is not None:
            return _tickets['value']

    issues = api_pages('issues?scope=assigned_to_me&state=opened&order_by=updated_at&with_labels_details=true')
    with ThreadPoolExecutor(max_workers=8) as pool:
        related = list(pool.map(lambda issue: api_pages(f"projects/{issue['project_id']}/issues/{issue['iid']}/related_merge_requests"), issues))
    pipelines = open_mr_pipelines([mr for mrs in related for mr in mrs if mr.get('state') == 'opened'])
    order = {'opened': 0, 'merged': 1, 'closed': 2}
    value = []
    for issue, mrs in zip(issues, related):
        mrs.sort(key=lambda mr: (order.get(mr.get('state'), 3), -(mr.get('iid') or 0)))
        value.append(ticket_summary(issue, [merge_request_summary(mr, pipelines) for mr in mrs]))

    put_tickets(value)
    return value


def ticket_for(tickets, project, branch):
    """The ticket a session is about, from its clone and branch (the MR's branch, or one named <iid>-…)."""
    if not project or not branch:
        return None
    for ticket in tickets:
        if ticket['project'] != project:
            continue
        mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
        if branch == (mr or {}).get('sourceBranch') or branch.startswith(f"{ticket['iid']}-"):
            return f"{ticket['projectId']}-{ticket['iid']}"
    return None


def open_mr_pipelines(merge_requests):
    """(project id, MR iid) -> its latest pipeline's status, for all the MRs in one GraphQL request."""
    by_project = {}
    for mr in merge_requests:
        path = ((mr.get('references') or {}).get('full') or '').rsplit('!', 1)[0]
        if path:
            by_project.setdefault((mr['project_id'], path), []).append(str(mr['iid']))
    if not by_project:
        return {}
    parts = [f'p{index}: project(fullPath: {json.dumps(path)}) {{ mergeRequests(iids: {json.dumps(iids)}) '
             '{ nodes { iid headPipeline { status } } } }'
             for index, ((_, path), iids) in enumerate(by_project.items())]
    try:
        data = graphql('query { ' + ' '.join(parts) + ' }')
    except GitLabError:
        return {}
    statuses = {}
    for index, (project_id, _) in enumerate(by_project):
        for node in (((data.get(f'p{index}') or {}).get('mergeRequests') or {}).get('nodes') or []):
            status = (node.get('headPipeline') or {}).get('status')
            statuses[(project_id, int(node['iid']))] = status.lower() if status else None
    return statuses


def graphql(query):
    result = json.loads(glab('api', 'graphql', '--hostname', host(), '-f', f'query={query}') or '{}')
    return result.get('data') or {}


_default_branches = {}
DEFAULT_BRANCH_SECONDS = 600
DEFAULT_BRANCH_AGAIN_SECONDS = 60


def default_branch(project_id):
    """The project's default branch on GitLab (looked up again every ten minutes, and a minute after a failure)."""
    known = _default_branches.get(project_id)
    if known and time.time() - known[0] < DEFAULT_BRANCH_SECONDS:
        return known[1]
    try:
        branch = api(f'projects/{project_id}').get('default_branch') or 'main'
    except GitLabError:
        if known:
            _default_branches[project_id] = (time.time() - DEFAULT_BRANCH_SECONDS + DEFAULT_BRANCH_AGAIN_SECONDS, known[1])
            return known[1]
        raise
    _default_branches[project_id] = (time.time(), branch)
    return branch


def cached_ticket(project_id, iid):
    for ticket in tickets():
        if ticket['projectId'] == project_id and ticket['iid'] == iid:
            return ticket
    return None


def put_tickets(value):
    """Keeps a list someone else loaded (each as ticket_summary makes it), so everyone looks tickets up in the same one."""
    with _lock:
        _tickets.update(at=time.time(), value=value)


def note_ticket(project_id, iid, **changes):
    """What a write just made of a ticket, put in the list at once: the next refresh asks GitLab."""
    with _lock:
        if _tickets['value'] is not None:
            _tickets['value'] = [{**ticket, **changes} if (ticket['projectId'], ticket['iid']) == (project_id, iid) else ticket for ticket in _tickets['value']]


def forget_tickets():
    with _lock:
        _tickets['value'] = None


def ticket_summary(issue, merge_requests):
    reference = (issue.get('references') or {}).get('full') or ''
    return {
        'projectId': issue['project_id'],
        'iid': issue['iid'],
        'project': reference.rsplit('#', 1)[0],
        'title': issue.get('title') or '',
        'description': issue.get('description') or '',
        'webUrl': issue.get('web_url'),
        'labels': [{'name': label.get('name'), 'color': label.get('color'), 'textColor': label.get('text_color')}
                   for label in issue.get('labels') or [] if isinstance(label, dict)],
        'milestone': (issue.get('milestone') or {}).get('title'),
        'updatedAt': issue.get('updated_at'),
        'author': (issue.get('author') or {}).get('name'),
        'mergeRequests': merge_requests,
    }


def merge_request_summary(mr, pipelines):
    pipeline = pipelines.get((mr.get('project_id'), mr.get('iid')))
    status = mr.get('detailed_merge_status')
    if mr.get('state') == 'opened':
        _, status = judged(('list', mr.get('project_id'), mr.get('iid')), mr.get('has_conflicts'), status, mr.get('sha'))
    return {
        'projectId': mr.get('project_id'),
        'iid': mr.get('iid'),
        'title': mr.get('title') or '',
        'state': mr.get('state'),
        'draft': bool(mr.get('draft') or mr.get('work_in_progress')),
        'sourceBranch': mr.get('source_branch'),
        'targetBranch': mr.get('target_branch'),
        'webUrl': mr.get('web_url'),
        'pipeline': pipeline,
        # What stops it merging, in GitLab's words (conflict, not_approved, mergeable…): the first check that fails.
        'mergeStatus': status,
        'description': mr.get('description') or '',
        'mergedAt': mr.get('merged_at'),
        # Whose it is: its author and assignees.
        'people': sorted({person['username'] for person in [mr.get('author'), *(mr.get('assignees') or [])] if person and person.get('username')}),
    }


_merge_request_ends = {}


def merge_request_ends(project_id, mr_iid, final=False):
    """The commits GitLab's own diff of an MR is between: {base_sha, start_sha, head_sha}. A merged one's never change
    (final), so they're asked for once."""
    key = (host(), project_id, mr_iid)
    if final and key in _merge_request_ends:
        return _merge_request_ends[key]
    ends = api(f'projects/{project_id}/merge_requests/{mr_iid}').get('diff_refs') or {}
    if final and ends.get('base_sha') and ends.get('head_sha'):
        _merge_request_ends[key] = ends
    return ends


UPLOAD_SECRET = re.compile(r'^[0-9a-f]{16,64}$')
UPLOAD_NAME = re.compile(r'^[^/\\]{1,255}$')
# An uploaded file as GitLab links it: /-/project/<id>/uploads/<secret>/<name>, or under the project's path.
UPLOAD_LINK = r'(?:https://{host})?/(?:-/project/\d+|[\w.-]+(?:/[\w.-]+)*?)?/?uploads/([0-9a-f]{{16,64}})/([^"\'?#)\s]+)'


def local_upload_url(project_id, secret, name):
    return f'/api/upload?projectId={project_id}&secret={secret}&name={quote(name, safe="")}'


def localize_uploads(text, project_id):
    """Points every link to an uploaded file at Workbench's own copy, since GitLab only serves them signed in."""
    return re.sub(UPLOAD_LINK.format(host=re.escape(host())), lambda m: local_upload_url(project_id, m.group(1), unquote(m.group(2))), text)


def ticket_description_html(project_id, iid):
    """The ticket's description as GitLab renders it (its own sanitised Markdown). Images load through Workbench,
    and other links are made absolute."""
    issue = api(f'projects/{project_id}/issues/{iid}')
    project = (issue.get('references') or {}).get('full', '').rsplit('#', 1)[0]
    return {'html': markdown_html(project_id, project, issue.get('description') or '')}


def markdown_html(project_id, project, text):
    """Markdown as GitLab draws it in the project."""
    html = api('markdown', {'text': text, 'gfm': 'true', 'project': project}, method='POST').get('html') or ''
    html = re.sub(r'<img([^>]*?) src="data:[^"]*"([^>]*?) data-src="([^"]*)"', r'<img\1 src="\3"\2', html)
    html = localize_uploads(html, project_id)
    return re.sub(r'(src|href|data-src)="/(?!/|api/upload)', rf'\1="https://{host()}/', html)


def upload(project_id, secret, name):
    """An uploaded file's bytes, fetched from GitLab with glab's sign-in each time it's shown. Nothing is kept."""
    if not UPLOAD_SECRET.match(secret) or not UPLOAD_NAME.match(name) or name in ('.', '..'):
        raise GitLabError('Bad upload.')
    return glab_bytes('api', '--hostname', host(), f'projects/{project_id}/uploads/{secret}/{quote(name, safe="")}')


def mr_discussions(project_id, mr_iid):
    """The MR's comment threads: line comments with where they sit, and general ones without. Each note says whether
    you wrote it, so the page can tell which threads wait on you."""
    discussions = api_pages(f'projects/{project_id}/merge_requests/{mr_iid}/discussions')
    me_name = username()
    threads = []
    for discussion in discussions:
        notes = [note for note in discussion.get('notes') or [] if not note.get('system')]
        if not notes:
            continue
        first = notes[0]
        position = first.get('position') or {}
        resolvable = [note for note in notes if note.get('resolvable')]
        is_new_side = position.get('new_line') is not None
        closer = next((note['resolved_by'] for note in resolvable if note.get('resolved_by')), None)
        threads.append({
            'id': discussion['id'],
            'short': f"g{discussion['id'][:6]}",
            'resolved': bool(resolvable) and all(note.get('resolved') for note in resolvable),
            'resolvable': bool(resolvable),
            'resolvedBy': closer and {'name': closer.get('name') or 'Someone', 'mine': closer.get('username') == me_name},
            'path': (position.get('new_path') if is_new_side else position.get('old_path')) if position else None,
            'side': 'new' if is_new_side else 'old',
            'line': position.get('new_line') if is_new_side else position.get('old_line'),
            'sha': position.get('head_sha') if is_new_side else position.get('base_sha'),
            'notes': [{'author': (note.get('author') or {}).get('name') or 'Someone',
                       'username': (note.get('author') or {}).get('username') or '',
                       'mine': (note.get('author') or {}).get('username') == me_name,
                       'body': localize_uploads(note.get('body') or '', project_id), 'at': note.get('created_at')} for note in notes],
            'noteId': first.get('id'),
        })
    return threads


# Writing on an MR: only ever from a button you press in Workbench, posted as you. Ticket chats are kept from doing it,
# and general chats ask you before every glab call (wb_chats.GITLAB_TOOLS).

def api_json(path, payload, method='POST'):
    """A GitLab API call with a JSON body (nested fields, like a line comment's position, need one)."""
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as file:
        json.dump(payload, file)
        body_file = file.name
    try:
        return json.loads(glab('api', '--hostname', host(), '-X', method, '-H', 'Content-Type: application/json',
                               '--input', body_file, path) or 'null')
    finally:
        os.unlink(body_file)


def reply_to_thread(project_id, mr_iid, discussion_id, body):
    return api_json(f'projects/{project_id}/merge_requests/{mr_iid}/discussions/{quote(discussion_id, safe="")}/notes', {'body': body})


def resolve_thread(project_id, mr_iid, discussion_id, resolved):
    return api_json(f'projects/{project_id}/merge_requests/{mr_iid}/discussions/{quote(discussion_id, safe="")}',
                    {'resolved': bool(resolved)}, 'PUT')


def start_thread(project_id, mr_iid, body, position=None):
    """A new thread on the MR: on a line when `position` says where (path, side, old and new line numbers), else on
    the MR as a whole. A line comment is placed on the MR's latest version, the way GitLab's own page does it."""
    payload = {'body': body}
    if position:
        refs = api(f'projects/{project_id}/merge_requests/{mr_iid}').get('diff_refs') or {}
        payload['position'] = {
            'position_type': 'text', 'base_sha': refs.get('base_sha'), 'start_sha': refs.get('start_sha'),
            'head_sha': refs.get('head_sha'), 'old_path': position.get('oldPath') or position['path'],
            'new_path': position['path'],
        }
        if position.get('old') is not None:
            payload['position']['old_line'] = position['old']
        if position.get('new') is not None:
            payload['position']['new_line'] = position['new']
        if refs.get('head_sha') and position.get('head') and refs['head_sha'] != position['head']:
            raise GitLabError("The MR on GitLab has moved on from what this page shows: press ↻ and try again.")
    return api_json(f'projects/{project_id}/merge_requests/{mr_iid}/discussions', payload)


def open_merge_request_for_branch(project, branch):
    found = api(f'projects/{project_path_id(project)}/merge_requests?state=opened&source_branch={quote(branch, safe="")}')
    return found[0] if found else None


def create_merge_request(repo, project, source, target, title, description):
    """Opens the MR the way the mr skill does: open (not Draft), assigned to you, description from a file, and
    read back afterwards, since long descriptions have failed to save before."""
    with tempfile.NamedTemporaryFile('w', suffix='.md', delete=False, encoding='utf-8') as file:
        file.write(description)
        description_file = file.name
    try:
        glab('mr', 'create', '-R', project, '--source-branch', source, '--target-branch', target, '--title', title,
             '--description-file', description_file, '--assignee', username(), '--yes', cwd=repo)
    finally:
        os.unlink(description_file)

    created = open_merge_request_for_branch(project, source)
    if not created:
        raise GitLabError('glab finished but GitLab has no open MR for the branch')
    saved = (created.get('description') or '').strip()
    return {
        'iid': created.get('iid'),
        'webUrl': created.get('web_url'),
        'descriptionSaved': saved == description.strip(),
    }


# Boards: a project's board columns are labels, so moving a ticket swaps its column label, the way GitLab's board does.

def board(project_id):
    """The project's board: its first board with columns, or else its group's (and the groups above). Read fresh
    every time (one request for most projects), so renamed or reordered columns show at once and a move never
    uses a column name that's gone. Columns are the board's labelled lists, in order, each {name, color}."""
    found = _first_board(api(f'projects/{project_id}/boards'))
    if not found:
        namespace = api(f'projects/{project_id}').get('namespace') or {}
        group_id = namespace.get('id') if namespace.get('kind') == 'group' else None
        while group_id and not found:
            found = _first_board(api(f'groups/{group_id}/boards'))
            group_id = (api(f'groups/{group_id}') or {}).get('parent_id') if not found else None
    return found


def _first_board(boards):
    for candidate in boards or []:
        lists = sorted((l for l in candidate.get('lists') or [] if l.get('label')), key=lambda l: l.get('position') or 0)
        if lists:
            return {'name': candidate.get('name') or 'Board',
                    'columns': [{'name': l['label']['name'], 'color': l['label'].get('color')} for l in lists]}
    return None


def move_ticket(project_id, iid, column, columns):
    """Moves a ticket to a column: 'open' (no column label), 'closed', or a column's label. Any other column's label
    comes off, as on GitLab's board."""
    others = [name for name in columns if name != column]
    fields = {}
    if others:
        fields['remove_labels'] = ','.join(others)
    if column == 'closed':
        fields['state_event'] = 'close'
    elif column != 'open':
        fields['add_labels'] = column
    api(f'projects/{project_id}/issues/{iid}', fields, method='PUT')
    forget_tickets()


def comment_on_ticket(project_id, iid, body):
    api_json(f'projects/{project_id}/issues/{iid}/notes', {'body': body})


# New tickets and their descriptions: only ever from a button you press in Workbench, written as you.

def project_labels(project_id):
    """The label names a ticket in the project can have (its own and its groups'), up to 200."""
    return [label['name'] for label in api_pages(f'projects/{project_id}/labels', 2) if label.get('name')]


def create_ticket(project_id, title, description, labels, assign_me):
    payload = {'title': title, 'description': description, 'labels': ','.join(labels)}
    if assign_me:
        payload['assignee_ids'] = [me().get('id')]
    created = api_json(f'projects/{project_id}/issues', payload)
    forget_tickets()
    return {'projectId': created['project_id'], 'iid': created['iid'], 'webUrl': created.get('web_url'), 'mine': assign_me}


def ticket_description(project_id, iid):
    """The description as it is on GitLab now, not as the ticket list last saw it."""
    return api(f'projects/{project_id}/issues/{iid}').get('description') or ''


def set_ticket_description(project_id, iid, description):
    api_json(f'projects/{project_id}/issues/{iid}', {'description': description}, 'PUT')
    forget_tickets()


# The Board view: a project's whole board, everyone's tickets, to see progress and pick up unassigned ones

BOARD_PAGES = 3


_exists = {}
EXISTS_SECONDS = 600


def projects_that_exist(paths):
    """The paths GitLab has a project for (a clone can point at one that was moved or deleted). Each answer is kept
    for ten minutes; the ones not known yet are asked side by side."""
    def check(path):
        try:
            api(f'projects/{project_path_id(path)}')
            return True
        except GitLabError as error:
            if error.kind in ('login', 'network'):
                raise
            return False
    now = time.time()
    unknown = [p for p in paths if p not in _exists or now - _exists[p][0] > EXISTS_SECONDS]
    with ThreadPoolExecutor(max_workers=8) as pool:
        for path, found in zip(unknown, pool.map(check, unknown)):
            _exists[path] = (now, found)
    return [p for p in paths if _exists[p][1]]


def projects_for_you(cloned):
    """The projects worth showing you: those with tickets assigned to you, and your clones' that GitLab still has."""
    with_tickets = {t['project'] for t in tickets()}
    found = projects_that_exist(sorted(set(cloned) - with_tickets))
    return sorted(with_tickets | set(found), key=str.lower)


def board_tickets(project):
    """Every open ticket in a project (up to 300, newest activity first), each with the board column it's in: the
    last board column label it has, or 'open'."""
    found = board(project_path_id(project)) or {'name': None, 'columns': []}
    names = [c['name'] for c in found['columns']]
    issues = api_pages(f'projects/{project_path_id(project)}/issues?state=opened&order_by=updated_at'
                       '&with_labels_details=true', BOARD_PAGES)
    my_id = me().get('id')
    tickets = []
    for issue in issues:
        labels = [label for label in issue.get('labels') or [] if isinstance(label, dict)]
        label_names = {label.get('name') for label in labels}
        assignees = issue.get('assignees') or []
        tickets.append({
            'projectId': issue['project_id'],
            'iid': issue['iid'],
            'title': issue.get('title') or '',
            'webUrl': issue.get('web_url'),
            'updatedAt': issue.get('updated_at'),
            'column': next((name for name in reversed(names) if name in label_names), 'open'),
            'labels': [{'name': l.get('name'), 'color': l.get('color'), 'textColor': l.get('text_color')}
                       for l in labels if l.get('name') not in names],
            'assignees': [{'name': a.get('name'), 'username': a.get('username')} for a in assignees],
            'mine': any(a.get('id') == my_id for a in assignees),
        })
    return {**found, 'issues': tickets}


def take_ticket(project_id, iid):
    """Assigns an unassigned ticket to you."""
    issue = api(f'projects/{project_id}/issues/{iid}')
    if issue.get('assignees'):
        names = ', '.join(a.get('name') or a.get('username') for a in issue['assignees'])
        raise GitLabError(f'#{iid} is already assigned to {names}.')
    api_json(f'projects/{project_id}/issues/{iid}', {'assignee_ids': [me().get('id')]}, method='PUT')
    forget_tickets()
