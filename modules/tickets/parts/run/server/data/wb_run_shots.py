"""A ticket's screenshots (docs/ticket-revamp/specs/run.md, rules 36 to 41): the last ten, in shots/<projectId>-<iid>/ as <time>.png, with
index.json saying the device and time of each; saving them in Downloads without overwriting; and a deleted one kept a while for Undo."""

import json
import os
import shutil
import threading
import time

KEEP = 10


class Shots:
    def __init__(self, folder):
        self.folder = os.path.join(folder, 'shots')
        self.bin = os.path.join(folder, 'shots-deleted')
        self.lock = threading.Lock()

    def _place(self, ticket):
        return os.path.join(self.folder, ticket)

    def _index(self, ticket):
        try:
            with open(os.path.join(self._place(ticket), 'index.json'), encoding='utf-8') as file:
                kept = json.load(file)
        except (OSError, ValueError):
            return []
        return [each for each in kept if isinstance(each, dict) and os.path.exists(os.path.join(self._place(ticket), each.get('name', '')))]

    def _write(self, ticket, kept):
        os.makedirs(self._place(ticket), exist_ok=True)
        path = os.path.join(self._place(ticket), 'index.json')
        with open(f'{path}.part', 'w', encoding='utf-8') as file:
            json.dump(kept, file)
        os.replace(f'{path}.part', path)

    def listed(self, ticket):
        """Newest first: [{ name, device, deviceName, at }]."""
        with self.lock:
            return list(reversed(self._index(ticket)))

    def path(self, ticket, name):
        if os.path.basename(name) != name or not name.endswith('.png'):
            raise LookupError('No such screenshot.')
        path = os.path.join(self._place(ticket), name)
        if not os.path.exists(path):
            raise LookupError('That screenshot is gone.')
        return path

    def keep(self, ticket, png, device, device_name):
        """Keeps it; the eleventh deletes the oldest. Answers its facts with its path."""
        with self.lock:
            kept = self._index(ticket)
            at = int(time.time() * 1000)
            name = f'{at}.png'
            while any(each['name'] == name for each in kept):
                at += 1
                name = f'{at}.png'
            os.makedirs(self._place(ticket), exist_ok=True)
            with open(os.path.join(self._place(ticket), name), 'wb') as file:
                file.write(png)
            kept.append({'name': name, 'device': device, 'deviceName': device_name, 'at': at})
            for old in kept[:-KEEP]:
                _remove(os.path.join(self._place(ticket), old['name']))
            self._write(ticket, kept[-KEEP:])
        return {'name': name, 'device': device, 'deviceName': device_name, 'at': at, 'path': os.path.join(self._place(ticket), name), 'ticket': ticket}

    def delete(self, ticket, names):
        """Moves them aside, so Undo can bring them back; answers what was moved."""
        with self.lock:
            kept = self._index(ticket)
            gone = [each for each in kept if each['name'] in names]
            # Undo brings back the last delete only: what an earlier one moved aside goes for good, not left in the bin forever.
            shutil.rmtree(os.path.join(self.bin, ticket), ignore_errors=True)
            os.makedirs(os.path.join(self.bin, ticket), exist_ok=True)
            for each in gone:
                shutil.move(os.path.join(self._place(ticket), each['name']), os.path.join(self.bin, ticket, each['name']))
            self._write(ticket, [each for each in kept if each['name'] not in names])
            with open(os.path.join(self.bin, ticket, 'index.json'), 'w', encoding='utf-8') as file:
                json.dump(gone, file)
        return gone

    def undelete(self, ticket):
        with self.lock:
            try:
                with open(os.path.join(self.bin, ticket, 'index.json'), encoding='utf-8') as file:
                    back = json.load(file)
            except (OSError, ValueError):
                return []
            kept = self._index(ticket)
            for each in back:
                source = os.path.join(self.bin, ticket, each['name'])
                if os.path.exists(source):
                    os.makedirs(self._place(ticket), exist_ok=True)
                    shutil.move(source, os.path.join(self._place(ticket), each['name']))
                    kept.append(each)
            kept.sort(key=lambda each: each['at'])
            for old in kept[:-KEEP]:
                _remove(os.path.join(self._place(ticket), old['name']))
            self._write(ticket, kept[-KEEP:])
            _remove(os.path.join(self.bin, ticket, 'index.json'))
            return back


def save_name(iid, device_name, at, taken):
    """"355 Pixel 8 2026-12-10 14.12.05.png"; a name that's taken gets " 2" (rule 40)."""
    stamp = time.strftime('%Y-%m-%d %H.%M.%S', time.localtime(at / 1000))
    clean = ''.join(c for c in device_name if c not in '/:\\').strip() or 'device'
    base = f'{iid} {clean} {stamp}'
    name, n = f'{base}.png', 1
    while name in taken:
        n += 1
        name = f'{base} {n}.png'
    return name


def save(paths_and_facts, iid, downloads):
    """Copies each into Downloads under its own name, never over a file; answers the names."""
    os.makedirs(downloads, exist_ok=True)
    names = []
    for path, facts in paths_and_facts:
        name = save_name(iid, facts.get('deviceName') or '', facts['at'], set(os.listdir(downloads)))
        target = os.path.join(downloads, name)
        with open(path, 'rb') as source, open(target, 'xb') as out:
            shutil.copyfileobj(source, out)
        names.append(name)
    return names


def _remove(path):
    if os.path.exists(path):
        os.remove(path)
