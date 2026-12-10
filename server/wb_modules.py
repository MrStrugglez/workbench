"""Modules: features in modules/<name>/, each described by its module.json, that can be turned off (Settings →
Modules, saved as `modulesOff` in config.json, used from the next start) or removed while the rest keeps working.

A module can have parts: modules/<parent>/parts/<folder>/ is the module `<parent>-<folder>`, like any other but always
needing its parent.

At start-up every manifest is read and checked; the ones turned off are dropped, then any whose `needs` aren't on.
The rest are loaded after what they need. A module whose manifest is malformed, whose needs form a cycle, whose
Python fails to import, or that claims a route already taken is marked failed with why, its dependents are dropped,
and Workbench starts without them.

A module's server files are imported under unique names (wbmod_<module>_<file>); while its own files load they can
import each other by their plain names. Each file may define, all optional:
  routes(app)  → {'GET /api/x': handler(query), 'POST /api/y': handler(body)}; every route must be in the manifest
  fills(app)   → {'slot name': function} (wb_slots)
  service(app) → an object the modules that need this one (or fill it) get from app.service('<name>')
  stop(app)    → called when the server stops
`app` there is a Handle: the core App, plus service() for the modules named in `needs` and `fills`.

Data is never deleted with a module. Core keeps a record (data/modules.json) of the data each module declared, so
what a module that's off or gone left behind can be listed, and moved to the Trash when asked. A module that was
renamed says so (`was`): it stays off if it was off, and what it keeps is never taken for something left behind."""""

import importlib.util
import json
import os
import re
import shutil
import sys
import time
import traceback

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOLDER = os.environ.get('WORKBENCH_MODULES') or os.path.join(ROOT, 'modules')
RECORD = 'modules.json'
NAME = re.compile(r'^[a-z][a-z0-9-]*$')
ROUTE = re.compile(r'^(GET|POST) /\S+$')
LISTS = ('needs', 'fills', 'server', 'scripts', 'styles', 'views', 'routes', 'offers', 'data', 'config', 'was')
KEYS = {'name', 'title', 'about', 'icons', *LISTS}
PARTS = 'parts'
# Data left by features that were cut before modules existed, listed with what modules leave behind.
RETIRED = {'inbox': {'title': 'Inbox', 'data': ['inbox.json'], 'config': []}}


def find(folder):
    """{name: (its folder, its parent's name or None)} for every module in modules/ and every part of one."""
    found = {}
    for name in with_manifest(folder):
        found[name] = (os.path.join(folder, name), None)
    for parent in list(found):
        parts = os.path.join(folder, parent, PARTS)
        for part in with_manifest(parts):
            found.setdefault(f'{parent}-{part}', (os.path.join(parts, part), parent))
    return found


def with_manifest(folder):
    names = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    return [name for name in names if os.path.isfile(os.path.join(folder, name, 'module.json'))]


def read(folder):
    """{name: manifest, …} for every module and part, and {name: problem} for those that can't be used. A part's needs
    start with its parent."""
    manifests, problems = {}, {}
    for name, (place, parent) in find(folder).items():
        try:
            with open(os.path.join(place, 'module.json'), encoding='utf-8') as file:
                manifest = json.load(file)
        except (OSError, ValueError) as error:
            manifests[name], problems[name] = {}, f"module.json can't be read: {error}"
            continue
        found = check(manifest, name, place)
        if found:
            problems[name] = found
        manifests[name] = manifest if isinstance(manifest, dict) else {}
        if parent and not found:
            manifest['needs'] = [parent, *(need for need in manifest.get('needs', []) if need != parent)]
    return manifests, problems


def check(manifest, name, folder):
    """What's wrong with one manifest, in a line, or ''."""
    if not isinstance(manifest, dict):
        return 'module.json must be an object.'
    wrong = []
    if manifest.get('name') != name or not NAME.match(name):
        wrong.append(f'its name must be "{name}", after its folder, in lower case')
    wrong += [f'"{key}" must be some text' for key in ('title', 'about') if not isinstance(manifest.get(key), str) or not manifest[key].strip()]
    wrong += [f'"{key}" must be a list' for key in LISTS if not isinstance(manifest.get(key, []), list)]
    wrong += [f'"{key}" isn\'t a module.json key' for key in sorted(set(manifest) - KEYS)]
    if wrong:
        return f"module.json: {'; '.join(wrong)}."
    wrong += [f'route "{r}" must look like "GET /api/x"' for r in manifest.get('routes', []) if not isinstance(r, str) or not ROUTE.match(r)]
    wrong += [f'view {view!r} needs an id, label and icon' for view in manifest.get('views', [])
              if not isinstance(view, dict) or not all(isinstance(view.get(k), str) for k in ('id', 'label', 'icon'))]
    files = [*(('server', '.py', f) for f in manifest.get('server', [])), *(('web', '.js', f) for f in manifest.get('scripts', [])),
             *(('web', '.css', f) for f in manifest.get('styles', [])), *([('web', '.svg', manifest['icons'])] if manifest.get('icons') else [])]
    for under, extension, path in files:
        if not isinstance(path, str) or not path.startswith(f'{under}/') or not path.endswith(extension) or '..' in path.split('/'):
            wrong.append(f'"{path}" must be a {extension} file in {under}/')
        elif not os.path.isfile(os.path.join(folder, path)):
            wrong.append(f'"{path}" is missing')
    stems = [os.path.basename(path) for path in manifest.get('server', []) if isinstance(path, str)]
    wrong += [f'two server files are called {stem}' for stem in sorted({s for s in stems if stems.count(s) > 1})]
    return f"module.json: {'; '.join(wrong)}." if wrong else ''


def plan(manifests, problems, off):
    """{name: (state, why)}: 'on', 'off', 'failed' (its own fault) or 'blocked' (something it needs isn't on)."""
    states = {name: ('failed', problems[name]) if name in problems
              else ('off', '') if name in off else ('on', '')
              for name in manifests}
    for cycle in cycles({name: manifests[name].get('needs', []) for name, (state, _) in states.items() if state == 'on'}):
        for name in cycle:
            states[name] = ('failed', f"Its needs go round in a circle: {' → '.join([*cycle, cycle[0]])}.")
    changed = True
    while changed:
        changed = False
        for name, (state, _) in list(states.items()):
            missing = [need for need in manifests[name].get('needs', []) if states.get(need, ('gone',))[0] != 'on']
            if state == 'on' and missing:
                states[name] = ('blocked', needs_text(missing, states))
                changed = True
    return states


def needs_text(missing, states):
    def why(need):
        state = states.get(need, ('gone',))[0]
        return {'gone': "isn't installed", 'off': 'is off', 'failed': "didn't load"}.get(state, 'is off')
    return 'Needs ' + ', '.join(f'{need}, which {why(need)}' for need in missing) + '.'


def cycles(needs):
    """Each circle of needs, as a list of names (a name is in at most one)."""
    found, done = [], set()

    def visit(name, path):
        if name in path:
            cycle = path[path.index(name):]
            if not done.intersection(cycle):
                found.append(cycle)
                done.update(cycle)
            return
        if name in done or name not in needs:
            return
        for need in needs[name]:
            visit(need, [*path, name])

    for name in sorted(needs):
        visit(name, [])
    return found


def load_order(manifests, names):
    """`names` ordered so each comes after what it needs (they're known to have no cycles)."""
    ordered = []

    def add(name):
        if name in ordered or name not in names:
            return
        for need in manifests[name].get('needs', []):
            add(need)
        ordered.append(name)

    for name in sorted(names):
        add(name)
    return ordered


def switched(manifests, off, name, on):
    """The modules turned off after turning `name` on (with everything it needs) or off (with everything needing it)."""
    off = set(off)
    if on:
        stack = [name]
        while stack:
            current = stack.pop()
            off.discard(current)
            stack += manifests.get(current, {}).get('needs', [])
    else:
        stack = [name]
        while stack:
            current = stack.pop()
            if current not in off:
                off.add(current)
                stack += [other for other, manifest in manifests.items() if current in manifest.get('needs', [])]
    return sorted(off)


def renamed(manifests, names):
    """`names` with each module that isn't installed any more given the name it has now."""
    now = {old: name for name, manifest in manifests.items() for old in manifest.get('was') or [] if old not in manifests}
    return sorted({now.get(name, name) for name in names})


def overlap(a, b):
    """Whether one of two paths inside data/ is the other, or holds it."""
    a, b = (os.path.normpath(path).split(os.sep) for path in (a, b))
    return a[:len(b)] == b or b[:len(a)] == a


def size_of(path):
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for folder, _, files in os.walk(path):
        total += sum(os.path.getsize(os.path.join(folder, f)) for f in files if os.path.isfile(os.path.join(folder, f)))
    return total


class Handle:
    """What a module's code gets as `app`: the core App, and service() for itself and the modules in its "needs" and "fills" (a
    module in "fills" may be off: then its service is None)."""

    def __init__(self, app, modules, reaches):
        self._app, self._modules, self._reaches = app, modules, reaches

    def service(self, name):
        if name not in self._reaches:
            raise LookupError(f'A module can only reach the modules in its "needs" and "fills", not {name}.')
        return self._modules.services.get(name)

    def __getattr__(self, name):
        return getattr(self._app, name)


class Modules:
    def __init__(self, app, folder=FOLDER, off=(), data=None):
        self.app, self.folder, self.data = app, folder, data
        self.places = find(folder)
        self.manifests, self.problems = read(folder)
        self.off_at_start = renamed(self.manifests, off)
        self.states = plan(self.manifests, self.problems, set(self.off_at_start))
        self.loaded, self.services, self.stops = [], {}, []
        if data:
            self.remember()

    # Loading

    def load(self, table):
        """Loads every module that's on, after what it needs, adding its routes to `table`."""
        for name in load_order(self.manifests, [n for n, (state, _) in self.states.items() if state == 'on']):
            manifest = self.manifests[name]
            missing = [need for need in manifest.get('needs', []) if need not in self.loaded]
            if missing:
                self.states[name] = ('blocked', needs_text(missing, self.states))
                continue
            try:
                self.load_one(name, manifest, table)
            except Exception as error:  # noqa: BLE001 - a broken module is reported, never fatal
                print(f'Workbench: module {name} failed to load:\n{traceback.format_exc()}', file=sys.stderr, flush=True)
                self.states[name] = ('failed', f'{error.__class__.__name__}: {error}')
        return table

    def load_one(self, name, manifest, table):
        handle = Handle(self.app, self, [name, *manifest.get('needs', []), *manifest.get('fills', [])])
        files = [self.import_file(name, path, manifest['server']) for path in manifest.get('server', [])]
        routes, fills, services, stops = {}, [], [], []
        for file in files:
            for route, handler in (file.routes(handle) if hasattr(file, 'routes') else {}).items():
                if route not in manifest.get('routes', []):
                    raise LookupError(f'{route} is served but not listed in its module.json.')
                if route in table or route in routes:
                    raise LookupError(f'{route} is claimed twice.')
                routes[route] = handler
            fills += (file.fills(handle) if hasattr(file, 'fills') else {}).items()
            if hasattr(file, 'service'):
                services.append(file.service(handle))
            if hasattr(file, 'stop'):
                stops.append(lambda stop=file.stop: stop(handle))
        if len(services) > 1:
            raise LookupError('More than one of its files offers a service.')
        table.update(routes)
        for slot, function in fills:
            self.app.slots.fill(slot, function, name)
        if services:
            self.services[name] = services[0]
        self.stops += stops
        self.loaded.append(name)

    def place(self, name):
        return self.places[name][0]

    def import_file(self, name, path, siblings):
        """Imports one server file under a unique name; files of the same module it imports must come before it."""
        stem = os.path.splitext(os.path.basename(path))[0]
        unique = f"wbmod_{name.replace('-', '_')}_{stem}"
        spec = importlib.util.spec_from_file_location(unique, os.path.join(self.place(name), path))
        module = importlib.util.module_from_spec(spec)
        sys.modules[unique] = module
        kept = {}
        for sibling in siblings:
            sibling_stem = os.path.splitext(os.path.basename(sibling))[0]
            loaded = sys.modules.get(f"wbmod_{name.replace('-', '_')}_{sibling_stem}")
            if loaded and sibling_stem != stem:
                kept[sibling_stem] = sys.modules.get(sibling_stem)
                sys.modules[sibling_stem] = loaded
        try:
            spec.loader.exec_module(module)
        except BaseException:
            del sys.modules[unique]
            raise
        finally:
            for sibling_stem, before in kept.items():
                if before is None:
                    sys.modules.pop(sibling_stem, None)
                else:
                    sys.modules[sibling_stem] = before
        return module

    def stop(self):
        for stop in self.stops:
            try:
                stop()
            except Exception:  # noqa: BLE001
                print(f'Workbench: a module failed to stop:\n{traceback.format_exc()}', file=sys.stderr, flush=True)

    # The page

    def on(self):
        return [name for name in self.loaded if self.states[name][0] == 'on']

    def page_list(self):
        """What the page is told about the modules that are on (window.WB_MODULES)."""
        return [{'name': name, 'title': self.manifests[name]['title'], 'views': self.manifests[name].get('views', []),
                 'offers': self.manifests[name].get('offers', [])} for name in self.on()]

    def page(self, html):
        """index.html with each loaded module's styles, icons and scripts put in, in load order."""
        def url(name, path):
            return f'/m/{name}/{path}'

        styles = ''.join(f'  <link rel="stylesheet" href="{url(n, p)}">\n' for n in self.on() for p in self.manifests[n].get('styles', []))
        scripts = ''.join(f'  <script src="{url(n, p)}"></script>\n' for n in self.on() for p in self.manifests[n].get('scripts', []))
        icons = ''.join(self.icons(n) for n in self.on() if self.manifests[n].get('icons'))
        listed = json.dumps(self.page_list()).replace('</', '<\\/')
        return (html.replace('  <!-- modules: styles -->\n', styles)
                    .replace('      <!-- modules: icons -->\n', icons)
                    .replace('  <!-- modules: list -->\n', f'  <script>window.WB_MODULES = {listed};</script>\n')
                    .replace('  <!-- modules: scripts -->\n', scripts))

    def icons(self, name):
        try:
            with open(os.path.join(self.place(name), self.manifests[name]['icons']), encoding='utf-8') as file:
                return ''.join(f'      {symbol}\n' for symbol in re.findall(r'<symbol\b.*?</symbol>', file.read(), re.S))
        except OSError:
            return ''

    def file(self, name, path):
        """The full path of a page file of a module that's on, or None."""
        if name not in self.on() or not path.startswith('web/'):
            return None
        folder = os.path.realpath(os.path.join(self.place(name), 'web'))
        full = os.path.realpath(os.path.join(self.place(name), path))
        return full if os.path.commonpath([full, folder]) == folder and os.path.isfile(full) else None

    # Settings → Modules

    def describe(self, off_now):
        data, off_now = self.data or '', renamed(self.manifests, off_now)
        modules = [{'name': name, 'title': manifest.get('title') or name, 'about': manifest.get('about') or '',
                    'needs': manifest.get('needs', []), 'parent': self.places[name][1],
                    'state': self.states[name][0], 'why': self.states[name][1], 'savedOn': name not in off_now,
                    'keeps': [{'path': path, 'size': size_of(os.path.join(data, path))} for path in manifest.get('data', [])
                              if data and os.path.exists(os.path.join(data, path))]}
                   for name, manifest in sorted(self.manifests.items())]
        return {'modules': modules, 'restartNeeded': off_now != self.off_at_start, 'leftBehind': self.left_behind()}

    def health(self, off_now):
        """For the Workbench view: how many modules are on, the ones that aren't on though not turned off (failed or
        blocked) with why, and whether a switch in Settings waits for a restart."""
        return {'on': len(self.on()), 'restartNeeded': renamed(self.manifests, off_now) != self.off_at_start,
                'trouble': [{'name': name, 'title': self.manifests[name].get('title') or name, 'state': state, 'why': why}
                            for name, (state, why) in sorted(self.states.items()) if state in ('failed', 'blocked')]}

    def switch(self, name, on, off_now):
        if name not in self.manifests:
            raise LookupError(f'No module called {name}.')
        return switched(self.manifests, renamed(self.manifests, off_now), name, on)

    def remember(self):
        """Adds what each installed module declares to the record of data and config modules keep. One whose module.json
        can't be used keeps what it declared before."""
        record = self.record()
        for name, manifest in self.manifests.items():
            if name in self.problems:
                continue
            record[name] = {'title': manifest.get('title') or name, 'data': list(manifest.get('data', [])),
                            'config': list(manifest.get('config', []))}
        try:
            with open(os.path.join(self.data, RECORD), 'w', encoding='utf-8') as file:
                json.dump(record, file, indent=1)
        except OSError:
            pass

    def record(self):
        try:
            with open(os.path.join(self.data, RECORD), encoding='utf-8') as file:
                found = json.load(file)
        except (OSError, ValueError):
            found = {}
        return {**RETIRED, **(found if isinstance(found, dict) else {})}

    def left_behind(self):
        """Data of modules that are off or gone: [{module, title, path, size, installed}]. Never what another installed
        module keeps (it may have been renamed, or have taken a feature over), nor of one that only failed to load; and
        nothing of modules that are gone while an installed one can't say what it keeps."""
        if not self.data:
            return []
        record, found = self.record(), []
        silent = any(name not in record for name in self.manifests)
        for name, declared in sorted(record.items()):
            installed = name in self.manifests
            if self.states[name][0] != 'off' if installed else silent:
                continue
            kept = [path for other in self.manifests if other != name for path in record.get(other, {}).get('data', [])]
            for path in declared.get('data', []):
                full = os.path.join(self.data, path)
                if self.inside_data(full) and os.path.exists(full) and not any(overlap(path, other) for other in kept):
                    found.append({'module': name, 'title': declared.get('title') or name, 'path': path,
                                  'size': size_of(full), 'installed': installed})
        return found

    def inside_data(self, path):
        data = os.path.realpath(self.data)
        return os.path.commonpath([os.path.realpath(path), data]) == data and os.path.realpath(path) != data

    def trash(self, name, path):
        """Moves one item of left-behind data to the Trash, where it can be put back from."""
        if not any(item['module'] == name and item['path'] == path for item in self.left_behind()):
            raise LookupError("That isn't data a module left behind.")
        source = os.path.join(self.data, path.rstrip('/'))
        trash = os.path.expanduser('~/.Trash')
        os.makedirs(trash, exist_ok=True)
        base = os.path.basename(source)
        target = os.path.join(trash, base)
        if os.path.exists(target):
            stem, extension = os.path.splitext(base)
            target = os.path.join(trash, f"{stem} {time.strftime('%H.%M.%S')}{extension}")
        shutil.move(source, target)
        return {'ok': True, 'trashed': target}
