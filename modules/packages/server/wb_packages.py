"""Packages: each cloned project's package registry (packages grouped by name, newest version first, each with the
pipeline that built it) and container registry (its image repositories and their tags), a version's files, and
deleting one version or one tag, only from a button you press. Projects whose registries are off or closed to you are
left out quietly. Projects are named by their full path."""

import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

import wb_gitlab
from wb_gitlab import GitLabError
from wb_shared import Conflict

PROJECT = re.compile(r'^[\w.-]*\w[\w.-]*(/[\w.-]*\w[\w.-]*)+$')
TAG = re.compile(r'^[\w][\w.-]{0,127}$')
CACHE_SECONDS = 60
AT_ONCE = 6
MOST_TAGS = 40
MOST_LOOKED_AT = 150


def project_path(value):
    value = str(value or '')
    if not PROJECT.match(value):
        raise ValueError('Bad project.')
    return value


def number(value):
    value = str(value or '')
    if not value.isdigit():
        raise ValueError('Bad id.')
    return int(value)


def _project(path):
    return f'projects/{quote(path, safe="")}'


def quietly(call, empty):
    """A registry that's off, or one you may not see, answers an error: it counts as empty."""
    try:
        return call()
    except GitLabError:
        return empty


def grouped(items):
    """Package versions (one item each, as GitLab lists them) → packages by name and type, newest version first."""
    by_name = {}
    for item in items:
        pipeline = item.get('pipeline') or next(iter(item.get('pipelines') or []), None) or {}
        version = {'id': item['id'], 'version': item.get('version') or '', 'at': item.get('created_at'),
                   'status': item.get('status'), 'pipelineId': pipeline.get('id'),
                   'by': (pipeline.get('user') or {}).get('name'), 'ref': pipeline.get('ref')}
        key = (item.get('name') or '', item.get('package_type') or 'generic')
        by_name.setdefault(key, {'name': key[0], 'type': key[1], 'projectId': item.get('project_id'), 'versions': []})['versions'].append(version)
    packages = list(by_name.values())
    for package in packages:
        package['versions'].sort(key=lambda v: v['at'] or '', reverse=True)
    return sorted(packages, key=lambda p: p['versions'][0]['at'] or '', reverse=True)


class Packages:
    def __init__(self, app):
        self.app = app
        self.cache = {}
        self.lock = threading.Lock()

    def projects(self):
        """The Pipelines view's: projects with tickets assigned to you and your clones that GitLab still has."""
        return wb_gitlab.projects_for_you(self.app.service('repos').by_project())

    def one_project(self, path, fresh):
        with self.lock:
            known = self.cache.get(path)
        if known and not fresh and time.time() - known[0] < CACHE_SECONDS:
            return known[1]
        base = _project(path)
        items = quietly(lambda: wb_gitlab.api_pages(f'{base}/packages?order_by=created_at&sort=desc', max_pages=3), [])
        images = quietly(lambda: wb_gitlab.api(f'{base}/registry/repositories?tags_count=true&per_page=100'), []) or []
        found = {'project': path, 'packages': grouped(items),
                 'images': [{'id': r['id'], 'path': r.get('path') or r.get('name'), 'location': r.get('location'),
                             'tags': r.get('tags_count') or 0, 'at': r.get('created_at')} for r in images]}
        with self.lock:
            self.cache[path] = (time.time(), found)
        return found

    def overview(self, query):
        paths = self.projects()
        chosen = [p for p in paths if p == query.get('project')] or paths[:1]
        fresh = query.get('refresh') == '1'
        with ThreadPoolExecutor(AT_ONCE) as pool:
            found = list(pool.map(lambda path: self.one_project(path, fresh), chosen))
        return {'host': wb_gitlab.host(), 'projects': paths,
                'found': [f for f in found if f['packages'] or f['images']],
                'empty': [f['project'] for f in found if not f['packages'] and not f['images']]}

    def files(self, query):
        path, package_id = project_path(query.get('project')), number(query.get('id'))
        files = wb_gitlab.api_pages(f'{_project(path)}/packages/{package_id}/package_files', max_pages=3)
        return {'files': [{'id': f['id'], 'name': f.get('file_name'), 'size': f.get('size'), 'at': f.get('created_at'),
                           'sha256': f.get('file_sha256'),
                           'url': f"https://{wb_gitlab.host()}/{path}/-/package_files/{f['id']}/download"} for f in files]}

    def tags(self, query):
        """An image repository's tags, newest first, each with its size and digest (the newest MOST_TAGS of the first
        MOST_LOOKED_AT, since GitLab lists them by name and only each tag's own answer says when it was made)."""
        path, repo = project_path(query.get('project')), number(query.get('repo'))
        base = f'{_project(path)}/registry/repositories/{repo}/tags'
        names = [t['name'] for t in wb_gitlab.api_pages(base, max_pages=5)]

        def detail(name):
            item = quietly(lambda: wb_gitlab.api(f'{base}/{quote(name, safe="")}'), None) or {'name': name}
            return {'name': name, 'location': item.get('location'), 'digest': item.get('digest'),
                    'size': item.get('total_size'), 'at': item.get('created_at')}

        with ThreadPoolExecutor(AT_ONCE) as pool:
            found = list(pool.map(detail, names[:MOST_LOOKED_AT]))
        found.sort(key=lambda t: t['at'] or '', reverse=True)
        return {'tags': found[:MOST_TAGS], 'more': max(0, len(names) - MOST_TAGS)}

    def delete(self, body):
        """Deletes one package version or one image tag; the page has asked you, naming exactly which."""
        path = project_path(body.get('project'))
        if path not in self.projects():
            raise Conflict('Only packages of your projects (with tickets of yours or cloned here) can be deleted from here.')
        if body.get('kind') == 'version':
            wb_gitlab.api(f'{_project(path)}/packages/{number(body.get("id"))}', method='DELETE')
        elif body.get('kind') == 'tag':
            tag = str(body.get('tag') or '')
            if not TAG.match(tag):
                raise ValueError('Bad tag.')
            wb_gitlab.api(f'{_project(path)}/registry/repositories/{number(body.get("repo"))}/tags/{quote(tag, safe="")}', method='DELETE')
        else:
            raise ValueError('Bad kind.')
        with self.lock:
            self.cache.pop(path, None)
        return {'ok': True}


_made = []


def the_packages(app):
    """The one Packages of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Packages(app))
    return _made[0]


def routes(app):
    packages = the_packages(app)
    return {
        'GET /api/packages': packages.overview,
        'GET /api/packages/files': packages.files,
        'GET /api/packages/tags': packages.tags,
        'POST /api/packages/delete': packages.delete,
    }
