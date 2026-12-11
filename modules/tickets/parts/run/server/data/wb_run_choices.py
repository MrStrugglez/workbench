"""The last configuration and device you ran with, per ticket and per project (docs/ticket-revamp/specs/run.md, rule 10), kept in the part's
data folder. Claude's runs never change it (rule 45)."""

import json
import os
import threading


class Choices:
    def __init__(self, folder):
        self.path = os.path.join(folder, 'choices.json')
        self.lock = threading.Lock()

    def read(self):
        try:
            with open(self.path, encoding='utf-8') as file:
                kept = json.load(file)
        except (OSError, ValueError):
            kept = {}
        return {'tickets': kept.get('tickets') or {}, 'projects': kept.get('projects') or {}}

    def last(self, ticket, project):
        kept = self.read()
        return kept['tickets'].get(ticket) or {}, kept['projects'].get(project) or {}

    def ran(self, ticket, project, config, device):
        with self.lock:
            kept = self.read()
            choice = {'config': config, **({'device': device} if device else {})}
            kept['tickets'][ticket] = {**kept['tickets'].get(ticket, {}), **choice}
            kept['projects'][project] = {**kept['projects'].get(project, {}), **choice}
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(f'{self.path}.part', 'w', encoding='utf-8') as file:
                json.dump(kept, file)
            os.replace(f'{self.path}.part', self.path)
