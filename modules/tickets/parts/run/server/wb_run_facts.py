"""The device each ticket's app runs on, for My tickets (the ticket.facts slot)."""

import os

from wb_app_run import the_runner


class RunFacts:
    facts = ('running',)

    def __init__(self, runner):
        self.runner = runner

    def __call__(self, tickets):
        run = self.runner.app_facts()
        return {ticket['key']: {'running': device_of(run, ticket)} for ticket in tickets}


def device_of(run, ticket):
    """The device, when the app runs from the ticket's folder; '' when it doesn't."""
    folder = ticket['workspace'].get('folder')
    here = run.get('state') == 'running' and folder and os.path.realpath(folder) == os.path.realpath(run.get('folder') or '/')
    return (run.get('deviceName') or run.get('device') or '') if here else ''


def fills(app):
    return {'ticket.facts': RunFacts(the_runner(app))}
