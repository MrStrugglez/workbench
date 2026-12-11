"""💪 on a failed task (docs/ticket-revamp/specs/tasks.md, rule 42): the task, step, folder, command, the error with its file and line, and
the last 60 lines of its output, at most 6,000 characters, to the ticket's chat in that folder, asking Claude to find the cause and fix it.
Only on a press, never by itself."""

from wb_shared import Conflict

LIMIT = 6000
LAST_LINES = 60


def fence(text):
    return '````' if '```' in text else '```'


def fix_text(run, step, output):
    error = step.get('error') or {}
    where = f"{error['file']}:{error['at']}" if error.get('file') else None
    said = '\n'.join([*(error.get('lines') or []), *([f"and {error['more']} more"] if error.get('more') else [])])
    tail = '\n'.join((output or '').splitlines()[-LAST_LINES:])
    room = LIMIT - len(said) - len(step.get('said') or '') - 600
    if len(tail) > room:
        tail = '… (cut short)\n' + tail[-max(room, 0):]
    mark = fence(tail + said)
    return (f"The task {run['label']} failed at the step \"{step['label']}\", in {run['folder']}.\n\n"
            f"The command:\n{mark}\n{step.get('said')}\n{mark}\n\n"
            f"{step.get('line') or 'It failed'}{f', in {where}' if where else ''}:\n{mark}\n{said}\n{mark}\n\n"
            f"Its output ends with:\n{mark}\n{tail}\n{mark}\n\n"
            "Find the cause and fix it, and tell me briefly what it was.")


class Hands:
    def __init__(self, runner):
        self.runner = runner

    def hand(self, body):
        run = self.runner.runs.get(str(body.get('run') or ''))
        if run.get('state') != 'failed':
            raise Conflict('Only a run that failed is handed over.')
        at = next((n for n, step in enumerate(run['steps']) if step['state'] == 'bad'), None)
        if at is None:
            raise Conflict('Only a run that failed is handed over.')
        text = fix_text(run, run['steps'][at], self.runner.runs.output(run['id'], at))
        tickets = self.runner.tickets()
        project_id, iid = (int(part) for part in run['ticket'].split('-'))
        workspace = tickets.locate(project_id, iid)
        if not workspace['folder']:
            raise Conflict(f"#{iid}'s branch isn't checked out on this Mac, so there's no chat to hand it to. Open its worktree first.")
        chat = tickets.ticket_chat(tickets.ticket(project_id, iid), workspace, body.get('chatId'))
        chat.send(text)
        self.runner.runs.set(run['id'], handed=True)
        return {'chatId': chat.id, 'key': chat.meta.get('ticket')}
