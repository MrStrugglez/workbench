"""The device each ticket's app runs on, for My tickets (the ticket.facts slot)."""

from wb_run_routes import the_runner


class RunFacts:
    facts = ('running',)

    def __init__(self, runner):
        self.runner = runner

    def __call__(self, tickets):
        running = {}
        for run in self.runner.runs.all():
            if run.get('kind') == 'app' and run.get('state') == 'running' and run.get('ticket') not in running:
                running[run['ticket']] = run.get('deviceName') or run.get('device') or ''
        return {ticket['key']: {'running': running.get(ticket['key'], '')} for ticket in tickets}


def fills(app):
    return {'ticket.facts': RunFacts(the_runner(app))}
