"""The layers inside a module (docs/modules.md), read from the code. A file in one of these folders keeps to its layer:

- server/domain: rules. Plain Python and its own domain/: no git, GitLab, files, processes, `app` or data/;
- server/data: git, GitLab, files, processes. lib/ and its own domain/ and data/, never `app`;
- web/domain: page-only logic. No DOM, server calls or components;
- web/state: resources, signals and actions. No components or DOM;
- web/ui: components. They never call the server themselves.

What's at the top of server/ and web/ joins the layers (or is from before them) and isn't checked here."""

import ast
import glob
import os
import re
import unittest

import wb_modules
from tests.boot import ROOT
from tests.test_boundaries import LIB, imports, read

MODULES = os.path.join(ROOT, 'modules')
# What reaches outside the process: files, other programs, the network, the clock's threads.
OUTSIDE = {'os', 'io', 'glob', 'shutil', 'pathlib', 'tempfile', 'subprocess', 'socket', 'http', 'urllib', 'sqlite3', 'threading',
           'signal', 'importlib', 'ctypes', 'fcntl', 'pty', 'select'}
COMPONENTS = re.compile(r'\bhtml`')
DOM = re.compile(r'\bdocument\.|\bwindow\.|\.querySelector|\.addEventListener')
SERVER_CALLS = re.compile(r'\bWB\.(api|resource)\b|\bfetch\(')
PAGE_RULES = {
    'domain': {'draws components': COMPONENTS, 'uses the DOM': DOM, 'calls the server': SERVER_CALLS, 'uses WB.ui': re.compile(r'\bWB\.ui\b')},
    'state': {'draws components': COMPONENTS, 'uses the DOM': DOM},
    'ui': {'calls the server': SERVER_CALLS},
}


def stems(folder):
    return {os.path.splitext(os.path.basename(path))[0] for path in glob.glob(os.path.join(folder, '*.py'))}


def names(text):
    tree = ast.parse(text)
    return {node.id for node in ast.walk(tree) if isinstance(node, ast.Name)} | {node.arg for node in ast.walk(tree) if isinstance(node, ast.arg)}


def server_problems(layer, text, data=(), top=()):
    """What a file of server/<layer> does that its layer may not; data and top: the names of its module's other files."""
    used, named = imports(text), names(text)
    wrong = {f'imports {name}' for name in used & set(top)}
    if 'app' in named:
        wrong.add('uses app')
    if layer == 'domain':
        wrong |= {f'imports {name}' for name in used & (OUTSIDE | LIB | set(data) | {'wb_shared'})}
        if 'open' in named:
            wrong.add('opens a file')
    return sorted(wrong)


def page_problems(layer, text):
    code = re.sub(r'^\s*//.*$', '', text, flags=re.M)
    return sorted(what for what, pattern in PAGE_RULES[layer].items() if pattern.search(code))


class LayersTest(unittest.TestCase):
    def test_server_files_keep_to_their_layer(self):
        for name, (place, _) in wb_modules.find(MODULES).items():
            server = os.path.join(place, 'server')
            data, top = stems(os.path.join(server, 'data')), stems(server)
            for layer in ('domain', 'data'):
                for path in glob.glob(os.path.join(server, layer, '*.py')):
                    with self.subTest(module=name, file=os.path.relpath(path, place)):
                        self.assertEqual(server_problems(layer, read(path), data, top), [])

    def test_scripts_keep_to_their_layer(self):
        for name, (place, _) in wb_modules.find(MODULES).items():
            for layer in PAGE_RULES:
                for path in glob.glob(os.path.join(place, 'web', layer, '*.js')):
                    with self.subTest(module=name, file=os.path.relpath(path, place)):
                        self.assertEqual(page_problems(layer, read(path)), [])


class RulesTest(unittest.TestCase):
    """The checks themselves, on made-up files."""

    def test_domain(self):
        self.assertEqual(server_problems('domain', 'import re\nimport wb_rules\n\n\ndef push(git, branch):\n    return git.push(branch)\n'), [])
        self.assertEqual(server_problems('domain', 'import os\nimport wb_git\nimport wb_store\n\n\ndef f(app):\n    open(1)\n', data={'wb_store'}),
                         ['imports os', 'imports wb_git', 'imports wb_store', 'opens a file', 'uses app'])

    def test_data(self):
        self.assertEqual(server_problems('data', 'import os\nimport wb_git\nimport wb_rules\n'), [])
        self.assertEqual(server_problems('data', 'import wb_top\n\n\ndef f(app):\n    pass\n', top={'wb_top'}), ['imports wb_top', 'uses app'])

    def test_page(self):
        self.assertEqual(page_problems('domain', '// html` in words\nWB.rows = (a) => a;\n'), [])
        self.assertEqual(page_problems('domain', 'WB.api(1); document.x; html`<b>`; WB.ui;'), ['calls the server', 'draws components', 'uses WB.ui', 'uses the DOM'])
        self.assertEqual(page_problems('state', "const { signal } = WB.ui; WB.resource('x', {});"), [])
        self.assertEqual(page_problems('ui', "html`<b>`; WB.resource('x', {});"), ['calls the server'])


if __name__ == '__main__':
    unittest.main()
