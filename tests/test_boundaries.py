"""The boundaries between core and modules, read from the code:

- code outside modules/ never names a module: not its name or view ids as a string, its routes, its server files,
  the WB.* names its scripts define, its CSS classes or the slots it offers (core can't know whether it's on);
- a module's scripts use only the WB.* names of core, itself and the modules in its "needs" (a module in "fills" only
  behind ?., since it may be off), and fill only slots core offers or those modules offer;
- a module's Python imports only lib/, wb_shared and its own files, and asks app.service() only for its needs;
  it reaches a feature not yet moved (app.repos, …) only as APP_REACHES allows.

While the migration runs, features not yet moved still live in server/ and web/ (NOT_YET_MOVED). They're held to the
first rule like core; REACHES lists what they're allowed to name until they move. Both lists shrink as modules move
and are empty at the end."""

import ast
import glob
import os
import re
import unittest

import wb_modules

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODULES = os.path.join(ROOT, 'modules')
LIB = {os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(ROOT, 'server', 'lib', '*.py'))}
# Slots core offers (docs/restructure-plan.md, 3.5).
CORE_SLOTS = {'rail', 'bar', 'settings.sections', 'settings.rows.notifications', 'settings.rows.chats', 'chat.places', 'chat.sending', 'chat.userText', 'chat.scopes',
              'chat.told', 'chat.incoming', 'chat.replied', 'files.roots', 'settings.values', 'settings.save', 'folders.shown', 'agents.hidden',
              'setup.checks'}
# Feature files still in server/ and web/, waiting for their module's phase.
NOT_YET_MOVED = {
    'server/wb_board.py', 'server/wb_clones.py', 'server/wb_commits.py',
    'server/wb_compare.py', 'server/wb_context.py', 'server/wb_flow.py',
    'server/wb_lessons.py',
    'server/wb_review_tabs.py', 'server/wb_reviews.py',
    'server/wb_skills.py', 'server/wb_testing.py', 'server/wb_ticket_writes.py',
    'server/wb_ticket_folders.py', 'server/wb_tickets.py',
    'web/boards.js', 'web/changes.js', 'web/compare.js',
    'web/diff-matches.js', 'web/diff-view.js', 'web/flow.js',
    'web/lessons.js', 'web/review.js',
    'web/threads.js', 'web/ticket-chat.js', 'web/ticket-writes.js', 'web/tickets.js', 'web/workspace.js',
}
# (file outside modules/, what of a module it names) allowed until that file moves.
REACHES = {
    ('web/tickets.js', 'slot palette.sources'), ('web/tickets.js', 'slot palette.actions'),
    ('web/ticket-chat.js', 'slot palette.actions'), ('web/ticket-writes.js', 'slot palette.actions'),
    ('server/wb_clones.py', '"repos"'), ('server/wb_ticket_folders.py', '"worktrees"'),
    ('web/workspace.js', '/api/folder/open'), ('web/workspace.js', '/api/worktree/open'),
    ('web/workspace.js', '/api/worktree/lend'), ('web/workspace.js', '/api/worktree/remove'),
    ('server/wb_tickets.py', '"worktrees"'),
    ('server/wb_tickets.py', 'slot dashboard.attention'), ('server/wb_review_tabs.py', 'slot dashboard.attention'),
    ('web/tickets.js', 'slot dashboard.ticketRow'),
}
# Features not yet moved hang on the core App (workbench.build_app) as app.<name>; a module's Python may reach one
# only as listed here, (module, name), until that feature is a module it can name in "needs" and ask app.service() for.
APP_FEATURES = {'repos', 'worktrees', 'tickets', 'review'}
APP_REACHES = {('branch-health', 'tickets'), ('dashboard', 'tickets'), ('mentions', 'tickets'), ('worktrees', 'tickets')}
APP_ATTRIBUTE = re.compile(r'\bapp\.([A-Za-z_]\w*)')
WB_DEFINED = re.compile(r'\bWB\.([A-Za-z_$][\w$]*)\s*=(?!=)')
WB_USED = re.compile(r'\bWB\.([A-Za-z_$][\w$]*)(\?\.)?')
PAGE_FILL = re.compile(r"\bWB\.fill\(\s*['\"]([\w.]+)['\"]")
SERVICE = re.compile(r"\bapp\.service\(\s*['\"]([\w-]+)['\"]")
CSS_CLASS = re.compile(r'\.([A-Za-z][\w-]*)')


def read(path):
    with open(path, encoding='utf-8') as file:
        return file.read()


def outside_files():
    """Every file outside modules/ that the running app uses, relative to ROOT."""
    patterns = ('server/*.py', 'server/lib/*.py', 'web/*.js', 'web/*.html', 'web/*.css')
    return sorted(os.path.relpath(path, ROOT) for pattern in patterns for path in glob.glob(os.path.join(ROOT, pattern)))


def css_classes(text):
    return set(CSS_CLASS.findall(re.sub(r'\{[^}]*\}', '{}', re.sub(r'/\*.*?\*/', '', text, flags=re.S))))


class Module:
    """What one module owns, as others would name it."""

    def __init__(self, name, manifest):
        self.name, self.manifest = name, manifest
        self.folder = os.path.join(MODULES, name)
        self.scripts = {path: read(os.path.join(self.folder, path)) for path in manifest.get('scripts', [])}
        self.server = {path: read(os.path.join(self.folder, path)) for path in manifest.get('server', [])}
        self.stems = {os.path.splitext(os.path.basename(path))[0] for path in self.server}
        self.wb_names = {name for text in self.scripts.values() for name in WB_DEFINED.findall(text)}
        core_classes = css_classes(read(os.path.join(ROOT, 'web', 'workbench.css')))
        self.classes = {c for path in manifest.get('styles', []) for c in css_classes(read(os.path.join(self.folder, path)))} - core_classes
        self.strings = {name, *(view['id'] for view in manifest.get('views', []))}
        self.paths = {route.split(' ', 1)[1].rstrip('*') for route in manifest.get('routes', [])}
        self.slots = set(manifest.get('offers', []))

    def named_in(self, text, python):
        """Each thing of this module's that `text` names."""
        found = {f'"{s}"' for s in self.strings if re.search(rf'[\'"]{re.escape(s)}[\'"]', text)}
        for slot in self.slots:
            quoted = re.compile(rf'[\'"]{re.escape(slot)}[\'"]')
            if quoted.search(text):
                found.add(f'slot {slot}')
                text = quoted.sub("''", text)
        found |= {path for path in self.paths if path in text}
        found |= {f'WB.{name}' for name in self.wb_names if re.search(rf'\bWB\.{re.escape(name)}\b', text)}
        found |= {f'.{c}' for c in self.classes if re.search(rf'(?<![\w-]){re.escape(c)}(?![\w-])', text)}
        if python:
            found |= {f'import {stem}' for stem in self.stems & imports(text)}
        return found


def imports(text):
    names = set()
    for node in ast.walk(ast.parse(text)):
        if isinstance(node, ast.Import):
            names |= {alias.name.split('.')[0] for alias in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            names.add(node.module.split('.')[0])
    return names


def server_fills(text):
    """The slot names a server file's fills(app) returns, when it returns a dict written out."""
    for node in ast.walk(ast.parse(text)):
        if isinstance(node, ast.FunctionDef) and node.name == 'fills':
            return {key.value for ret in ast.walk(node) if isinstance(ret, ast.Return) and isinstance(ret.value, ast.Dict)
                    for key in ret.value.keys if isinstance(key, ast.Constant)}
    return set()


class BoundariesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        manifests, problems = wb_modules.read(MODULES)
        cls.modules = {name: Module(name, manifest) for name, manifest in manifests.items() if name not in problems
                       and not manifest.get('inPlace')}
        # Features not yet moved, standing in as modules so others can need or fill them: only their slots count.
        cls.in_place = {name: manifest for name, manifest in manifests.items() if manifest.get('inPlace')}

    def test_nothing_outside_modules_names_a_module(self):
        used = set()
        for path in outside_files():
            text = read(os.path.join(ROOT, path))
            for module in self.modules.values():
                for thing in module.named_in(text, path.endswith('.py')):
                    if (path, thing) in REACHES:
                        used.add((path, thing))
                        continue
                    with self.subTest(file=path, module=module.name):
                        self.fail(f'{path} names {thing} of the {module.name} module')
        self.assertEqual(sorted(REACHES - used), [], 'REACHES has entries nothing needs any more: remove them')

    def test_not_yet_moved_only_lists_files_that_exist(self):
        self.assertEqual(sorted(p for p in NOT_YET_MOVED if not os.path.isfile(os.path.join(ROOT, p))), [])

    def test_a_modules_scripts_use_only_what_they_may(self):
        moved_names = {name: module.wb_names for name, module in self.modules.items()}
        waiting = {name for path in NOT_YET_MOVED if path.endswith('.js')
                   for name in WB_DEFINED.findall(read(os.path.join(ROOT, path)))}
        for name, module in self.modules.items():
            needs, fills = set(module.manifest.get('needs', [])), set(module.manifest.get('fills', []))
            for path, text in module.scripts.items():
                for used, guarded in set(WB_USED.findall(text)):
                    if used in module.wb_names:
                        continue
                    owners = {other for other, names in moved_names.items() if used in names and other != name}
                    allowed = owners and owners <= needs | (fills if guarded else set())
                    with self.subTest(module=name, file=path, name=used):
                        self.assertFalse(owners and not allowed, f'WB.{used} belongs to {owners}, not in its needs')
                        self.assertFalse(not owners and used in waiting, f'WB.{used} belongs to a feature not yet moved')

    def test_a_module_fills_only_slots_it_can_reach(self):
        for name, module in self.modules.items():
            reachable = set(CORE_SLOTS)
            for other in {*module.manifest.get('needs', []), *module.manifest.get('fills', []), name}:
                found = self.modules[other].manifest if other in self.modules else self.in_place.get(other, {})
                reachable |= set(found.get('offers', []))
            slots = {slot for text in module.scripts.values() for slot in PAGE_FILL.findall(text)}
            slots |= {slot for text in module.server.values() for slot in server_fills(text)}
            with self.subTest(module=name):
                self.assertEqual(sorted(slots - reachable), [])

    def test_a_modules_python_imports_only_lib_shared_and_its_own(self):
        core_and_features = {os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(ROOT, 'server', '*.py'))}
        others = {stem for module in self.modules.values() for stem in module.stems}
        for name, module in self.modules.items():
            forbidden = (core_and_features - {'wb_shared'}) | (others - module.stems)
            for path, text in module.server.items():
                with self.subTest(module=name, file=path):
                    self.assertEqual(sorted(imports(text) & forbidden - LIB), [])
                    self.assertEqual(sorted(set(SERVICE.findall(text)) - set(module.manifest.get('needs', []))), [])

    def test_a_module_reaches_features_not_yet_moved_only_as_allowed(self):
        used = set()
        for name, module in self.modules.items():
            for path, text in module.server.items():
                for attribute in set(APP_ATTRIBUTE.findall(text)) & APP_FEATURES:
                    used.add((name, attribute))
                    with self.subTest(module=name, file=path):
                        self.assertIn((name, attribute), APP_REACHES, f'{path} reaches app.{attribute}')
        self.assertEqual(sorted(APP_REACHES - used), [], 'APP_REACHES has entries nothing needs any more: remove them')


if __name__ == '__main__':
    unittest.main()
