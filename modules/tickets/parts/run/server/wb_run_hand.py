"""Handing a run to the ticket's chat (docs/ticket-revamp/specs/run.md, rule 23): 💪 on a failed start sends what failed and the log's end, and
asks Claude to find the cause, fix it and run again through Workbench; 🔍 on a log entry asks why it happens and says to change nothing. Only on
a press, never by itself."""

from wb_shared import Conflict

ASK_LIMIT = 6000
LAST_LINES = 60


def fence(text):
    return '````' if '```' in text else '```'


def cut(text, limit=ASK_LIMIT):
    return text if len(text) <= limit else '… (cut short)\n' + text[-limit:]


def where(run):
    return f"{run.get('config')} on {run.get('deviceName')}" if run.get('appKind') == 'flutter' else f"{run.get('config')} (the API, on this Mac)"


def fix_text(run, log_tail):
    """💪: configuration, device, folder, step, the error and the log's last 60 lines, at most 6,000 characters."""
    lines = '\n'.join((log_tail or '').splitlines()[-LAST_LINES:])
    error = '\n'.join(run.get('errorLines') or [])
    tail = cut(lines, ASK_LIMIT - len(error) - 400)
    mark = fence(tail + error)
    return (f"The app didn't start: {where(run)}, in {run.get('folder')}, at the step \"{run.get('failedStep') or 'starting'}\".\n\n"
            f"{run.get('error') or ''}\n{mark}\n{error}\n{mark}\n\nThe log ends with:\n{mark}\n{tail}\n{mark}\n\n"
            "Find the cause and fix it, then run the app again through Workbench (not with flutter run yourself), and tell me briefly what it was.")


def look_text(run, entry):
    """🔍: that one entry and what was running; change no code."""
    entry = cut(entry.strip())
    mark = fence(entry)
    what = f"Running the app ({where(run)})" if run.get('kind') == 'app' else f"Running the task {run.get('label')}"
    return (f"{what}, this showed up in the log:\n\n{mark}\n{entry}\n{mark}\n\n"
            "Why is this happening? Find the cause and tell me briefly; don't change any code.")


class Hands:
    def __init__(self, runner):
        self.runner = runner

    def hand(self, body):
        """Sends to the run's ticket's chat (the one open on the page if it's that ticket's)."""
        run = self.runner.runs.get(body.get('run') or '')
        job = body.get('job')
        if job == 'look':
            if not (body.get('text') or '').strip():
                raise ValueError('Nothing to ask about.')
            text = look_text(run, body['text'])
        elif job == 'fix':
            if run.get('state') != 'failed':
                raise ValueError('Only a start that failed is handed over.')
            text = fix_text(run, self.runner.runs.tail(run['id'], whole=True).get('text'))
        else:
            raise ValueError('fix or look only.')
        tickets = self.runner.tickets()
        key = run.get('ticket')
        if not key:
            raise Conflict("This run isn't from one of your tickets, so there is no ticket chat to ask in.")
        project_id, iid = (int(part) for part in key.split('-'))
        workspace = tickets.require_repo(project_id, iid)
        tickets.require_checked_out(workspace)
        chat = tickets.ticket_chat(tickets.ticket(project_id, iid), workspace, body.get('chatId'))
        chat.send(text)
        if job == 'fix':
            self.runner.runs.set(run['id'], handed=True)
        return {'chatId': chat.id, 'key': chat.meta.get('ticket')}
