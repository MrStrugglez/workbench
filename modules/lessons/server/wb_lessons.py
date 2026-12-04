"""Review lessons: what the local reviews (reviews/<ticket>.json, see code-review's wb_reviews) add up to. Per ticket,
how many review rounds it took and how its comments ended (fixed, answered or pushed back without a fix, still open); across a project's
tickets, the same totals. "Find patterns" asks Claude once to group the recurring comments into a few lessons written
as CLAUDE.md lines (kept in lessons.json), and one can be added to the clone's CLAUDE.md, under "## Review lessons",
when you confirm it."""

import json
import os
import re
import time

import wb_gitlab
from wb_shared import Conflict, one_shot, ticket_ids

SECTION = '## Review lessons'
CORPUS_LIMIT = 40000
LINE_LIMIT = 300
MAX_LESSONS = 6
RESOLVING = ('fixed', 'done')  # Claude's verdicts that settle a comment, as code-review's wb_reviews has them


# Outcomes

def _claude_answer(replies):
    return next((r for r in reversed(replies or []) if r.get('who', 'claude') == 'claude'), None)


def outcome(status, replies):
    """'fixed', 'answered' (Claude pushed back, asked or replied without a fix, or you resolved it yourself) or 'open';
    None for comments never sent (drafts, Claude's suggestions)."""
    if status in ('draft', 'suggested'):
        return None
    if status == 'open' or (status is None and not replies):
        return 'open'
    return 'fixed' if (_claude_answer(replies) or {}).get('verdict') in RESOLVING else 'answered'


def sent_comments(review):
    """(where, what was said, Claude's last answer, how it ended) for each comment sent in this review. A GitLab thread's
    own text isn't kept locally, only Claude's replies to it."""
    found = [(t.get('path'), t.get('body'), _claude_answer(t.get('replies')), outcome(t.get('status'), t.get('replies')))
             for t in review.get('threads') or []]
    gitlab = review.get('gitlab') or {}
    sent = {i for r in review.get('rounds') or [] for i in r.get('comments') or [] if i.startswith('g')}
    found += [('GitLab', None, _claude_answer(gitlab.get(i)), outcome(None, gitlab.get(i))) for i in sent]
    return [comment for comment in found if comment[3]]


def stats(review):
    ends = [comment[3] for comment in sent_comments(review)]
    return {'rounds': len(review.get('rounds') or []), 'comments': len(ends),
            **{end: ends.count(end) for end in ('fixed', 'answered', 'open')}}


def project_reviews(app, project_id):
    """iid -> review, for every ticket in the project with a review file."""
    store = app.service('code-review').store
    names = (name[:-5] for name in sorted(os.listdir(store.folder)) if name.endswith('.json'))
    return {int(key.split('-')[1]): store.load(key) for key in names
            if re.fullmatch(rf'{project_id}-\d+', key)}


def project_stats(app, project_id, titles):
    tickets = [{'iid': iid, 'title': titles.get(iid), **stats(review)} for iid, review in project_reviews(app, project_id).items()]
    tickets = [t for t in tickets if t['rounds']]
    totals = {k: sum(t[k] for t in tickets) for k in ('rounds', 'comments', 'fixed', 'answered', 'open')}
    return {'tickets': tickets, 'totals': {**totals, 'tickets': len(tickets)}}


# Finding patterns

def corpus(app, project_id):
    """Every sent comment in the project's reviews and how it ended, for Claude to read."""
    parts = []
    for iid, review in project_reviews(app, project_id).items():
        lines = [f"- {where}: {_one_line(body) or '(its text is on GitLab)'}"
                 + (f"\n  Claude ({answer.get('verdict')}): {_one_line(answer.get('body'))}" if answer else '')
                 + f'\n  Ended: {end}' for where, body, answer, end in sent_comments(review) if body or answer]
        if lines:
            parts.append(f'Ticket #{iid}:\n' + '\n'.join(lines))
    return '\n\n'.join(parts)[:CORPUS_LIMIT]


def _one_line(text):
    return ' '.join(str(text or '').split())[:600]


def find_patterns(app, project_id, repo):
    comments = corpus(app, project_id)
    if not comments:
        raise Conflict('There are no sent review comments in this project yet.')
    existing = section_lines(read_claude_md(repo)) if repo else []
    prompt = f"""Below are code review comments a developer made on Claude's work across several tickets in one repo, with
Claude's answers and how each ended. Find the issues that keep coming back and turn them into at most {MAX_LESSONS}
short lessons for the repo's CLAUDE.md, so Claude gets them right the first time. Only include a lesson that is
specific to this codebase or this reviewer and that showed up more than once (or is clearly a general rule of theirs).
Each lesson is one CLAUDE.md line: an imperative instruction starting with "- ", under {LINE_LIMIT} characters.
{('Lines already in CLAUDE.md under "Review lessons" (do not repeat them):' + chr(10) + chr(10).join(existing)) if existing else ''}

Reply with only a JSON array, no code fence: [{{"line": "- ...", "why": "one short sentence on what kept happening",
"tickets": [123, 456]}}]. Reply [] if nothing recurs.

The comments:
{comments}"""
    answer = one_shot(prompt, repo or app.service('repos').spare_folder(), 'sonnet', 'the lessons')
    try:
        items = json.loads(answer[answer.find('['):answer.rfind(']') + 1])
    except ValueError:
        items = None
    if not isinstance(items, list):
        raise Conflict("Claude's answer wasn't a list of lessons. Try again.")
    lessons = [{'line': clean_line(item['line']), 'why': _one_line(item.get('why'))[:300],
                'tickets': [int(t) for t in item.get('tickets') or [] if str(t).isdigit()]}
               for item in items[:MAX_LESSONS] if isinstance(item, dict) and isinstance(item.get('line'), str)]
    saved = app._load('lessons.json')
    saved[str(project_id)] = {'at': int(time.time() * 1000), 'lessons': [lesson for lesson in lessons if lesson['line']]}
    app._save('lessons.json', saved)


# CLAUDE.md

def read_claude_md(repo):
    try:
        with open(os.path.join(repo, 'CLAUDE.md'), encoding='utf-8') as file:
            return file.read()
    except OSError:
        return ''


def _section(text):
    """Where "## Review lessons" is: (where its heading ends, where its section ends), or None."""
    match = re.search(rf'^{re.escape(SECTION)}[ \t]*$', text, re.MULTILINE)
    if not match:
        return None
    following = re.compile(r'^#{1,2} ', re.MULTILINE).search(text, match.end())
    return match.end(), following.start() if following else len(text)


def section_lines(text):
    found = _section(text)
    return [line for line in text[found[0]:found[1]].splitlines() if line.strip()] if found else []


def clean_line(line):
    """One "- " line of a sensible length, or '' when it isn't one."""
    line = '- ' + ' '.join(str(line or '').split()).lstrip('-* ')
    return line if 5 <= len(line) <= LINE_LIMIT else ''


def with_lesson(text, line):
    """CLAUDE.md's text with the line added at the end of its "## Review lessons" section (made at the end if missing)."""
    found = _section(text)
    if not found:
        return (text.rstrip('\n') + '\n\n' if text.strip() else '') + f'{SECTION}\n\n{line}\n'
    start, end = found
    rest = text[end:]
    return f"{text[:start]}{text[start:end].rstrip() or chr(10)}\n{line}\n" + (f'\n{rest}' if rest else '')


# Routes

def routes(app):

    def clone(project_id, iid):
        return app.service('repos').by_project().get(app.service('tickets').ticket(project_id, iid)['project'])

    def overview(query):
        """The ticket's numbers, its project's, the lessons found last time and where they'd go."""
        project_id, iid = ticket_ids(query)
        repo = clone(project_id, iid)
        present = set(read_claude_md(repo).splitlines()) if repo else set()
        found = app._load('lessons.json').get(str(project_id)) or {}
        titles = {t['iid']: t['title'] for t in wb_gitlab.tickets() if t['projectId'] == project_id}
        return {'ticket': stats(app.service('code-review').store.load(f'{project_id}-{iid}')), 'project': project_stats(app, project_id, titles),
                'lessons': [{**lesson, 'added': lesson['line'] in present} for lesson in found.get('lessons') or []],
                'foundAt': found.get('at'), 'claudeMd': os.path.join(repo, 'CLAUDE.md') if repo else None}

    def find(body):
        project_id, iid = ticket_ids(body)
        find_patterns(app, project_id, clone(project_id, iid))
        return overview(body)

    def add(body):
        project_id, iid = ticket_ids(body)
        repo, line = clone(project_id, iid), clean_line(body.get('line'))
        if not repo:
            raise Conflict("This project has no local clone, so there's no CLAUDE.md to add to.")
        if not line:
            raise Conflict(f'A lesson is one line of up to {LINE_LIMIT} characters.')
        text = read_claude_md(repo)
        if line in text.splitlines():
            return {'added': False}
        with open(os.path.join(repo, 'CLAUDE.md'), 'w', encoding='utf-8') as file:
            file.write(with_lesson(text, line))
        return {'added': True, 'path': os.path.join(repo, 'CLAUDE.md')}

    return {'GET /api/lessons': overview, 'POST /api/lessons/find': find, 'POST /api/lessons/add': add}
