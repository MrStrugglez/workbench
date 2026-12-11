"""The boundaries between core and modules, read from the code:

- code outside modules/ never names a module: not its name or view ids as a string, its routes, its server files,
  the WB.* names its scripts define, its CSS classes or the slots it offers (core can't know whether it's on);
- a module's scripts use only the WB.* names of core, itself and the modules in its "needs" (a module in "fills" only
  behind ?., since it may be off), and fill only slots core offers or those modules offer;
- a module's Python imports only lib/, wb_shared and its own files, and asks app.service() only for its needs and
  fills (a module in "fills" may be off, so its service may be None), never as app.<module>."""

import ast
import glob
import os
import re
import unittest

import wb_app
import wb_modules

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODULES = os.path.join(ROOT, 'modules')
PLACES = wb_modules.find(MODULES)
LIB = {os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(ROOT, 'server', 'lib', '*.py'))}
# Slots core offers (docs/modules.md).
CORE_SLOTS = {'rail', 'bar', 'settings.sections', 'settings.rows.notifications', 'settings.rows.chats', 'chat.places', 'chat.sending', 'chat.userText', 'chat.scopes',
              'chat.told', 'chat.incoming', 'chat.replied', 'files.roots', 'settings.values', 'settings.save', 'folders.shown', 'agents.hidden', 'folder.busy',
              'chat.turn', 'chat.turnEnd'}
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
        self.folder = PLACES[name][0]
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
        cls.modules = {name: Module(name, manifest) for name, manifest in manifests.items() if name not in problems}

    def test_nothing_outside_modules_names_a_module(self):
        for path in outside_files():
            text = read(os.path.join(ROOT, path))
            for module in self.modules.values():
                for thing in module.named_in(text, path.endswith('.py')):
                    with self.subTest(file=path, module=module.name):
                        self.fail(f'{path} names {thing} of the {module.name} module')

    def test_a_modules_scripts_use_only_what_they_may(self):
        moved_names = {name: module.wb_names for name, module in self.modules.items()}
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

    def test_a_module_fills_only_slots_it_can_reach(self):
        for name, module in self.modules.items():
            reachable = set(CORE_SLOTS)
            for other in {*module.manifest.get('needs', []), *module.manifest.get('fills', []), name}:
                reachable |= set(self.modules[other].manifest.get('offers', []) if other in self.modules else [])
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
                    reaches = {name, *module.manifest.get('needs', []), *module.manifest.get('fills', [])}
                    self.assertEqual(sorted(set(SERVICE.findall(text)) - reaches), [])

    def test_a_module_never_reaches_another_as_an_app_attribute(self):
        attributes = {name.replace('-', '_') for name in self.modules} - set(dir(wb_app.App))
        for name, module in self.modules.items():
            for path, text in module.server.items():
                with self.subTest(module=name, file=path):
                    self.assertEqual(sorted(set(APP_ATTRIBUTE.findall(text)) & attributes), [], f'{path}: use app.service()')


if __name__ == '__main__':
    unittest.main()
