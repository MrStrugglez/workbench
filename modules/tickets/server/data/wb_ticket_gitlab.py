"""One ticket on GitLab, for its screen: reading all of it, what its fields can be, its comments and what happened to it, and writing one
change (only ever from a button, as you)."""

import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

import wb_board_columns
import wb_gitlab
import wb_gitlab_facts
from wb_gitlab import GitLabError

LABEL_SECONDS = 600
DRAWN_KEPT = 300
BOT = re.compile(r'^(project|group)_\d+_bot')
MENTION = re.compile(r'(?<![\w/])@([\w.-]*\w)')
TITLE_MARKS = re.compile(r'\{[-+]|[-+]\}')


def or_none(ask, *args):
    try:
        return ask(*args)
    except GitLabError:
        return None


# The ticket

def read(project_id, iid, columns):
    """The ticket as wb_ticket_save wants it, and who made it and when. `columns`: its board's, [] without one."""
    return ticket_of(wb_gitlab.api(f'projects/{project_id}/issues/{iid}'), columns)


def ticket_of(issue, columns):
    names = [label['name'] if isinstance(label, dict) else label for label in issue.get('labels') or []]
    assignees, milestone = issue.get('assignees') or [], issue.get('milestone')
    return {
        'iid': issue['iid'], 'project': ((issue.get('references') or {}).get('full') or '').rsplit('#', 1)[0], 'webUrl': issue.get('web_url'),
        'state': issue.get('state'), 'author': (issue.get('author') or {}).get('name') or 'Someone', 'createdAt': issue.get('created_at'),
        'title': issue.get('title') or '', 'description': issue.get('description') or '', 'lockVersion': issue.get('lock_version'),
        'assignee': person_of(assignees[0]) if assignees else None, 'labels': [name for name in names if name not in columns],
        'milestone': milestone and {'id': milestone['id'], 'title': milestone['title']}, 'due': issue.get('due_date'),
        'column': wb_board_columns.card_column(columns, names),
    }


def person_of(user):
    return {'id': user['id'], 'name': user.get('name') or user['username'], 'username': user['username']}


def write(project_id, iid, columns, change, lock):
    """Writes one change: { ticket } as GitLab has it then, { stale: True } when its text is no longer that of `lock`, or { why, unreached }."""
    (name, value), = change.items()
    payload = FIELDS[name](value, columns)
    if lock is not None and name in ('title', 'description'):
        payload['lock_version'] = lock
    try:
        return {'ticket': ticket_of(wb_gitlab.api_json(f'projects/{project_id}/issues/{iid}', payload, 'PUT'), columns)}
    except GitLabError as error:
        if 'lock_version' in payload and re.search(r'\b409\b', str(error)):
            return {'stale': True}
        return {'why': str(error), 'unreached': error.kind != 'other'}


def column_fields(column, columns):
    """As on GitLab's board: the other columns' labels come off."""
    fields = {'remove_labels': ','.join(name for name in columns if name != column)}
    return {name: value for name, value in {**fields, 'add_labels': column}.items() if value}


# 0 is how GitLab takes nobody and no milestone.
FIELDS = {
    'title': lambda value, columns: {'title': value},
    'description': lambda value, columns: {'description': value},
    'assignee': lambda value, columns: {'assignee_ids': [value['id'] if value else 0]},
    'milestone': lambda value, columns: {'milestone_id': value['id'] if value else 0},
    'due': lambda value, columns: {'due_date': value or ''},
    'column': column_fields,
    'labels': lambda value, columns: {name: ','.join(value[way]) for name, way in (('add_labels', 'on'), ('remove_labels', 'off')) if value[way]},
}


# What a field can be

def people(project_id):
    found = wb_gitlab.api_pages(f'projects/{project_id}/users')
    return sorted((person_of(user) for user in found if user.get('state', 'active') == 'active' and not BOT.match(user['username'])), key=lambda person: person['name'].lower())


def milestones(project_id):
    found = wb_gitlab.api_pages(f'projects/{project_id}/milestones?state=active&include_ancestors=true')
    return [{'id': milestone['id'], 'title': milestone['title']} for milestone in found]


_labels = {}


def labels(project_id, fresh=True):
    """The labels the project can use: [{ name, color, textColor }]."""
    key, now = (wb_gitlab.host(), project_id), time.time()
    if fresh or key not in _labels or now - _labels[key][0] > LABEL_SECONDS:
        found = wb_gitlab.api_pages(f'projects/{project_id}/labels')
        _labels[key] = now, [{'name': label['name'], 'color': label.get('color'), 'textColor': label.get('text_color')} for label in found]
    return _labels[key][1]


def columns(project_id):
    return wb_gitlab_facts.columns(project_id)


# Text as GitLab draws it, kept so that looking again asks nothing

_drawn = OrderedDict()
_drawn_lock = threading.Lock()


def drawn(project_id, project, texts):
    """The texts as GitLab's HTML, None for one it couldn't draw now."""
    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(lambda text: or_none(drawn_one, project_id, project, text), texts))


def drawn_one(project_id, project, text):
    if not text.strip():
        return ''
    key = wb_gitlab.host(), project_id, text
    with _drawn_lock:
        if key in _drawn:
            _drawn.move_to_end(key)
            return _drawn[key]
    html = wb_gitlab.markdown_html(project_id, project, text)
    with _drawn_lock:
        _drawn[key] = html
        while len(_drawn) > DRAWN_KEPT:
            _drawn.popitem(last=False)
    return html


# Comments, and what happened

def activity(project_id, iid):
    """Oldest first: [{ id, kind: 'comment' | 'event', who, mine, at, text (Markdown), internal }]. GitLab keeps changes of labels, milestone and
    state apart from the notes; without an answer for those, the comments still show."""
    path = f'projects/{project_id}/issues/{iid}'
    with ThreadPoolExecutor(max_workers=4) as pool:
        notes = pool.submit(wb_gitlab.api_pages, f'{path}/notes?sort=asc&order_by=created_at')
        events = {kind: pool.submit(or_none, wb_gitlab.api_pages, f'{path}/resource_{kind}_events') for kind in ('label', 'milestone', 'state')}
    me = wb_gitlab.username()
    notes = notes.result()
    names = {note['author']['username']: note['author']['name'] for note in notes if note.get('author')}
    names[me] = wb_gitlab.me().get('name') or me
    found = [note_of(project_id, note, names) for note in notes]
    found += label_events(events['label'].result() or []) + milestone_events(events['milestone'].result() or []) + state_events(events['state'].result() or [])
    for each in found:
        each['mine'] = each.pop('username') == me
    return sorted(found, key=lambda each: each['at'])


def entry(kind, number, user, at, text, **more):
    user = user or {}
    return {'id': f'{kind} {number}', 'kind': 'comment' if kind == 'note' else 'event', 'who': user.get('name') or 'Someone', 'username': user.get('username'), 'at': at, 'text': text,
            'internal': False, **more}


def note_of(project_id, note, names):
    if not note.get('system'):
        return entry('note', note['id'], note.get('author'), note['created_at'], wb_gitlab.localize_uploads(note.get('body') or '', project_id), internal=bool(note.get('internal') or note.get('confidential')))
    text = TITLE_MARKS.sub('', MENTION.sub(lambda found: names.get(found.group(1), found.group(0)), note.get('body') or ''))
    return entry('system', note['id'], note.get('author'), note['created_at'], text)


def label_events(events):
    """Labels changed in one go are one line."""
    together = OrderedDict()
    for event in events:
        if event.get('label'):
            together.setdefault(((event.get('user') or {}).get('username'), event['created_at']), []).append(event)
    found = []
    for (_, at), changes in together.items():
        ways = [(word, [f"**{event['label']['name']}**" for event in changes if event['action'] == action]) for word, action in (('added', 'add'), ('removed', 'remove'))]
        found.append(entry('label', changes[0]['id'], changes[0].get('user'), at, ', '.join(f"{word} {' and '.join(names)}" for word, names in ways if names)))
    return found


def milestone_events(events):
    return [entry('milestone', event['id'], event.get('user'), event['created_at'], f"{'set' if event['action'] == 'add' else 'removed'} the milestone **{event['milestone']['title']}**")
            for event in events if event.get('milestone')]


def state_events(events):
    return [entry('state', event['id'], event.get('user'), event['created_at'], event['state']) for event in events]


comment = wb_gitlab.comment_on_ticket
