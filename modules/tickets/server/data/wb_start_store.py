"""The starts Workbench remembers, in one file: {ticket key: start} (wb_start_steps says what's in one). Written whole, then put in
place, so Workbench stopping halfway leaves the last one."""

import json
import os
import threading


class StartStore:
    def __init__(self, path):
        self.path, self.lock = path, threading.Lock()
        try:
            with open(path, encoding='utf-8') as file:
                self.starts = json.load(file)
        except (OSError, ValueError):
            self.starts = {}

    def get(self, key):
        return self.starts.get(key)

    def all(self):
        return list(self.starts.values())

    def keep(self, key, start):
        """Keeps a copy: whoever runs the start goes on changing theirs."""
        copy = json.loads(json.dumps(start))
        with self.lock:
            self.starts = {**self.starts, key: copy}
            self.write()

    def replace(self, key, old, start):
        """Keeps it unless something else was kept since `old` was read."""
        with self.lock:
            if self.starts.get(key) == old:
                self.starts = {**self.starts, key: start}
                self.write()

    def forget(self, key):
        with self.lock:
            self.starts = {other: start for other, start in self.starts.items() if other != key}
            self.write()

    def write(self):
        with open(f'{self.path}.new', 'w', encoding='utf-8') as file:
            json.dump(self.starts, file, indent=1)
        os.replace(f'{self.path}.new', self.path)
