"""GitLab's tickets for the glab stand-in, in a file that really changes: the one WORKBENCH_OFFLINE_ISSUES names,
{ issues: { "101/355": issue }, notes: { "101/355": [note] }, events: { "101/355": { label, milestone, state } }, labels, people, milestones,
writes: [every write], refuse: { field: why }, down: what every call fails with, slow: seconds a write takes, meanwhile: { "101/355": { field: value } },
done by someone else after the ticket was read once }."""

import fcntl
import html
import json
import os
import re
import sys
import time

FILE = os.environ.get('WORKBENCH_OFFLINE_ISSUES')
ONE = re.compile(r'projects/(\d+)/issues/(\d+)(?:/(notes|resource_(?:label|milestone|state)_events))?(?:[? ]|$)')
LISTS = re.compile(r'-X GET projects/\d+/(labels|users|milestones)\?')
ME = {'id': 1, 'username': 'tester', 'name': 'Test User'}


def fail(words):
    sys.stderr.write(words)
    sys.exit(1)


def sent(args):
    if '--input' in args:
        with open(args[args.index('--input') + 1], encoding='utf-8') as file:
            return json.load(file)
    return dict(args[n + 1].split('=', 1) for n, each in enumerate(args) if each == '-f')


def change(state, issue, fields):
    names = [each['name'] for each in issue['labels']]
    off, on = (list(filter(None, fields.pop(way, '').split(','))) for way in ('remove_labels', 'add_labels'))
    names = [name for name in names if name not in off] + [name for name in on if name not in names]
    known = {each['name']: each for each in state['labels']}
    issue['labels'] = [known.get(name, {'name': name, 'color': '#428bca', 'text_color': '#FFFFFF'}) for name in names]
    if 'assignee_ids' in fields:
        numbers = fields.pop('assignee_ids')
        issue['assignees'] = [each for each in state['people'] if each['id'] in numbers]
    if 'milestone_id' in fields:
        number = fields.pop('milestone_id')
        issue['milestone'] = next((each for each in state['milestones'] if each['id'] == number), None)
    if 'state_event' in fields:
        issue['state'] = {'close': 'closed', 'reopen': 'opened'}[fields.pop('state_event')]
    if 'title' in fields:
        fields['title'] = fields['title'].strip()
    issue.update(fields, updated_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))


def put(state, key, fields):
    issue = state['issues'][key]
    why = next((why for name, why in state.get('refuse', {}).items() if name in fields), None)
    if why:
        return why, None
    state['writes'].append({'ticket': key, **fields})
    change(state, issue, dict(fields))
    return None, issue


def comment(state, key, fields):
    if 'note' in state.get('refuse', {}):
        return state['refuse']['note'], None
    state['writes'].append({'ticket': key, 'note': fields['body']})
    notes = state['notes'].setdefault(key, [])
    notes.append({'id': 900 + len(notes), 'body': fields['body'], 'author': ME, 'system': False, 'created_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())})
    return None, notes[-1]


def drawn(text):
    """Markdown as HTML, as far as the made-up tickets need it."""
    found, fence, item = [], None, None
    for line in text.split('\n'):
        if line.startswith('```'):
            fence = None if fence is not None else found.append('<pre><code>') or len(found)
            if fence is None:
                found.append('</code></pre>')
            continue
        if fence is not None:
            found.append(html.escape(line) + '\n')
            continue
        listed = re.match(r'(- |\d+\. )(\[ \] )?(.*)', line)
        kind = listed and ('ul' if listed.group(1) == '- ' else 'ol')
        if item and item != kind:
            found.append(f'</{item}>')
        if kind and item != kind:
            found.append(f'<{kind}>')
        item = kind
        inline = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', re.sub(r'`(.+?)`', r'<code>\1</code>', listed.group(3) if listed else line))
        heading = re.match(r'### (.*)', inline)
        found.append(f'<li>{inline}</li>' if listed else f'<h3>{heading.group(1)}</h3>' if heading else inline if line.startswith(('<details', '</details', '<summary')) else f'<p>{inline}</p>' if line.strip() else '')
    return ''.join(found) + (f'</{item}>' if item else '')


def keep(file, state):
    file.seek(0)
    json.dump(state, file)
    file.truncate()


def about(args, line):
    """(whether it's about tickets, the answer)."""
    with open(FILE, 'r+', encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        state = json.load(file)
        if state.get('down'):
            fail(state['down'])
        if 'issues?scope=assigned_to_me' in line:
            return True, [each for each in state['issues'].values() if each['state'] == 'opened' and any(who['id'] == ME['id'] for who in each['assignees'])]
        if '-X POST markdown' in line:
            return True, {'html': drawn(sent(args)['text'])}
        listed = LISTS.search(line)
        if listed:
            return True, state[{'users': 'people'}.get(listed.group(1), listed.group(1))]
        one = ONE.search(line)
        key = one and f'{one.group(1)}/{one.group(2)}'
        if key not in state['issues']:
            return False, None
        if '-X GET' in line:
            kind = one.group(3)
            if not kind and key in state.get('meanwhile', {}):
                state.setdefault('read', []).append(key)
                if len(state['read']) > 1:
                    state['issues'][key].update(state['meanwhile'].pop(key))
                keep(file, state)
            events = state.get('events', {}).get(key, {})
            return True, state['issues'][key] if not kind else state['notes'].get(key, []) if kind == 'notes' else events.get(kind.split('_')[1], [])
        time.sleep(state.get('slow', 0))
        why, answer = (comment if one.group(3) else put)(state, key, sent(args))
        keep(file, state)
    if why:
        fail(why)
    return True, answer
