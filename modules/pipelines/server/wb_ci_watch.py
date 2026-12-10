"""Pipelines you watch, to hear when they end: one you pressed Watch on, or the one a push from Workbench is about to
start (watched by its branch until it shows up). Kept in data/modules/pipelines/watched.json; each is handed back once
when it has ended (or stopped at a manual job), and dropped then, as is one GitLab no longer has or a day old.
GitLab is asked outside the file's lock, so reading the list never waits on it."""

import calendar
import json
import os
import threading
import time

import wb_gitlab

ENDED = ('success', 'failed', 'canceled', 'skipped', 'manual')
MOST = 30
UNSEEN_SECONDS = 15 * 60
OLDEST_SECONDS = 24 * 3600
EARLY_SECONDS = 60


class Watches:
    def __init__(self, folder, newest_on, status_of):
        """newest_on(path, ref) → the newest pipeline on a ref or None; status_of(path, id) → a pipeline with its status."""
        self.path = os.path.join(folder, 'watched.json')
        self.newest_on, self.status_of = newest_on, status_of
        self.lock = threading.Lock()
        self.checking = threading.Lock()

    def _load(self):
        try:
            with open(self.path, encoding='utf-8') as file:
                return json.load(file)
        except (OSError, ValueError):
            return []

    def _save(self, watched):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        with open(self.path, 'w', encoding='utf-8') as file:
            json.dump(watched[-MOST:], file, indent=1)

    def listed(self):
        with self.lock:
            return self._load()

    def add(self, project, ref, pipeline_id=None, mr=None, title=''):
        with self.lock:
            watched = [w for w in self._load() if not same(w, project, ref, pipeline_id)]
            watched.append({'project': project, 'ref': ref, 'id': pipeline_id, 'mr': mr, 'title': title, 'since': time.time()})
            self._save(watched)

    def remove(self, project, pipeline_id):
        with self.lock:
            self._save([w for w in self._load() if not (w['project'] == project and w['id'] == pipeline_id)])

    def check(self):
        """The watched pipelines that have ended since last asked (each handed back once), and the ones still watched.
        One check at a time: a second one meanwhile only reads the list, so nothing is told twice."""
        if not self.checking.acquire(blocking=False):
            return {'finished': [], 'watching': self.listed()}
        try:
            looked = {key(w): self._look(w) for w in self.listed()}
            with self.lock:
                keep, finished = [], []
                for watch in self._load():
                    verdict = looked.get(key(watch))
                    if verdict and verdict[0] == 'ended':
                        finished.append(verdict[1])
                    elif verdict and verdict[0] == 'gone':
                        continue
                    else:
                        if verdict and verdict[0] == 'found':
                            watch['id'] = verdict[1]
                        if fresh(watch):
                            keep.append(watch)
                if looked or finished:
                    self._save(keep)
                return {'finished': finished, 'watching': keep}
        finally:
            self.checking.release()

    def _look(self, watch):
        """('found', id) for a branch's pipeline that showed up, ('ended', watch) once it ended, ('gone',) when GitLab
        no longer has it, None while there's nothing new (or GitLab can't be reached)."""
        try:
            found_id = watch['id']
            if not found_id:
                refs = [watch['ref']] + ([f"refs/merge-requests/{watch['mr']}/head"] if watch.get('mr') else [])
                found = [p for p in (self.newest_on(watch['project'], ref) for ref in refs) if p and started_after(p, watch['since'])]
                if not found:
                    return None
                found_id = max(p['id'] for p in found)
            now = self.status_of(watch['project'], found_id)
        except wb_gitlab.GitLabError as error:
            return ('gone',) if '404' in str(error) else None
        if now['status'] in ENDED:
            return ('ended', {**watch, 'id': found_id, 'status': now['status'], 'webUrl': now.get('webUrl')})
        return ('found', found_id) if found_id != watch['id'] else None


def key(watch):
    return (watch['project'], watch['ref'], watch['id'], watch['since'])


def fresh(watch):
    age = time.time() - watch['since']
    return age < OLDEST_SECONDS and (watch['id'] or age < UNSEEN_SECONDS)


def same(watch, project, ref, pipeline_id):
    return watch['project'] == project and (watch['id'] == pipeline_id if pipeline_id else (not watch['id'] and watch['ref'] == ref))


def started_after(pipeline, since):
    """Whether GitLab made it after the push (give or take a minute of clocks disagreeing)."""
    at = pipeline.get('at') or ''
    try:
        made = calendar.timegm(time.strptime(at[:19], '%Y-%m-%dT%H:%M:%S'))
    except ValueError:
        return False
    return made >= since - EARLY_SECONDS
