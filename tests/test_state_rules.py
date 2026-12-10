"""The parts of docs/state.md a test can see, in every page script (core's web/*.js, and each script a module's
module.json lists; other files in its web/, like the Office's generated engine, are its own business):

- no innerHTML (or insertAdjacentHTML): components draw, and WB.ui.Html takes HTML made by core's escaping drawers;
- no setInterval: resources poll, components use WB.ui.useEvery (core's clock, connection banner and useEvery aside);
- no empty catch: a failure is shown, or kept with WB.quiet;
- no view registered with mount(): views register { component };
- no script over 400 lines: it splits by part of the screen.

ALLOWED is for a script that must break a rule for a while, with why, and only ever shrinks: a script that
keeps to a rule must come off it for that rule."""

import glob
import os
import re
import unittest

import wb_modules
from tests.boot import ROOT

LONGEST = 400
RULES = {
    'innerHTML': re.compile(r'\.innerHTML\s*[+]?=|insertAdjacentHTML|outerHTML\s*='),
    'setInterval': re.compile(r'\bsetInterval\('),
    'empty catch': re.compile(r'catch\s*(\([^)]*\))?\s*\{\s*\}'),
    'mount': re.compile(r'registerView\([^)]*?\{\s*mount', re.S),
}
# The pieces the rules are about, which may do what they stand in for.
CORE_PIECES = {
    'web/clock.js': {'setInterval'},
    'web/connection.js': {'setInterval'},
    'web/ui.js': {'setInterval'},
    'web/gloop.js': {'innerHTML', 'long'},  # a drawing engine: SVG made from numbers, drawn many times a second
}
ALLOWED = {
    'modules/agents/web/map-engine.js': {'long'},  # one closure of moving parts, 37 lines over: split it when next changed
}


def page_scripts():
    modules = os.path.join(ROOT, 'modules')
    places, (manifests, _) = wb_modules.find(modules), wb_modules.read(modules)
    paths = glob.glob(os.path.join(ROOT, 'web', '*.js'))
    paths += [os.path.join(places[name][0], script) for name, manifest in manifests.items() for script in manifest.get('scripts', [])]
    return sorted(os.path.relpath(path, ROOT) for path in paths)


def broken(path):
    with open(os.path.join(ROOT, path), encoding='utf-8') as file:
        text = file.read()
    found = {rule for rule, pattern in RULES.items() if pattern.search(text)}
    if len(text.splitlines()) > LONGEST:
        found.add('long')
    return found - CORE_PIECES.get(path, set())


class StateRulesTest(unittest.TestCase):
    def test_scripts_keep_to_the_standard(self):
        for path in page_scripts():
            with self.subTest(script=path):
                extra = broken(path) - ALLOWED.get(path, set())
                self.assertEqual(sorted(extra), [], f'{path} breaks docs/state.md: {", ".join(sorted(extra))}')

    def test_the_allowed_list_only_shrinks(self):
        scripts = set(page_scripts())
        for path, rules in ALLOWED.items():
            with self.subTest(script=path):
                kept = rules - broken(path) if path in scripts else rules
                self.assertEqual(sorted(kept), [], f'{path} keeps to these now (or is gone): take them off ALLOWED')
