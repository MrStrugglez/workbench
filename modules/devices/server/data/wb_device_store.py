"""Your usual devices, kept on this Mac for every project (data/modules/devices/usual.json), and whether the old page's stars were carried
over already."""

import json
import os
import threading


class Store:
    def __init__(self, folder):
        self.path = os.path.join(folder, 'usual.json')
        self.lock = threading.Lock()

    def read(self):
        try:
            with open(self.path, encoding='utf-8') as file:
                kept = json.load(file)
        except (OSError, ValueError):
            kept = {}
        return {'usual': [each for each in kept.get('usual') or [] if isinstance(each, dict) and each.get('id')], 'carried': bool(kept.get('carried'))}

    def change(self, how):
        """how(kept) → the new kept facts, written in one go."""
        with self.lock:
            kept = how(self.read())
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            part = f'{self.path}.part'
            with open(part, 'w', encoding='utf-8') as file:
                json.dump(kept, file, indent=1)
            os.replace(part, self.path)
            return kept
