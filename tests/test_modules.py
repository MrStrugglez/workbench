"""Modules (wb_modules): every real manifest is valid, and made-up modules in a temporary folder show that a module
that's broken (bad manifest, failing import, a need that's missing, needs in a circle, a route already taken) is
reported and left out while the rest load and Workbench starts."""

import contextlib
import glob
import io
import json
import os
import tempfile
import unittest
from unittest import mock

import wb_modules
import wb_slots
from tests.boot import BootedServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def manifest(name, **fields):
    return {'name': name, 'title': name.capitalize(), 'about': f'The {name} module.', **fields}


# name → (module.json, {file: text})
FAKES = {
    'good': (manifest('good', server=['server/wb_good_words.py', 'server/wb_good.py'], scripts=['web/good.js'],
                      styles=['web/good.css'], icons='web/icons.svg', routes=['GET /api/good'], offers=['good.things'],
                      data=['good.json'], views=[{'id': 'good', 'label': 'Good', 'icon': 'good'}]),
             {'server/wb_good_words.py': "WORD = 'fine'\n",
              'server/wb_good.py': "import wb_good_words\n\n\ndef routes(app):\n    return {'GET /api/good': lambda query: {'word': wb_good_words.WORD}}\n\n\n"
                                   "def fills(app):\n    return {'chat.replied': lambda chat, text: None}\n\n\n"
                                   "def service(app):\n    return {'word': wb_good_words.WORD}\n",
              'web/good.js': "WB.good = true;\n", 'web/good.css': '.good { color: green; }\n',
              'web/icons.svg': '<svg><symbol id="i-good" viewBox="0 0 24 24"><path d="M1 1"/></symbol></svg>\n'}),
    'user': (manifest('user', needs=['good'], server=['server/wb_user.py'], routes=['GET /api/user']),
             {'server/wb_user.py': "def routes(app):\n    good = app.service('good')\n    return {'GET /api/user': lambda query: good}\n"}),
    'nosy': (manifest('nosy', server=['server/wb_nosy.py']),
             {'server/wb_nosy.py': "def routes(app):\n    app.service('good')\n    return {}\n"}),
    'broken': (manifest('broken', server=['server/wb_broken.py'], scripts=['web/broken.js']),
               {'server/wb_broken.py': "raise RuntimeError('broken on purpose')\n", 'web/broken.js': 'WB.broken = true;\n'}),
    'after-broken': (manifest('after-broken', needs=['broken']), {}),
    'needy': (manifest('needy', needs=['absent']), {}),
    'ping': (manifest('ping', needs=['pong']), {}),
    'pong': (manifest('pong', needs=['ping']), {}),
    'clash': (manifest('clash', server=['server/wb_clash.py'], routes=['GET /api/version']),
              {'server/wb_clash.py': "def routes(app):\n    return {'GET /api/version': lambda query: {}}\n"}),
    'twin': (manifest('twin', server=['server/wb_twin.py'], routes=['GET /api/good']),
             {'server/wb_twin.py': "def routes(app):\n    return {'GET /api/good': lambda query: {}}\n"}),
    'unlisted': (manifest('unlisted', server=['server/wb_unlisted.py']),
                 {'server/wb_unlisted.py': "def routes(app):\n    return {'GET /api/unlisted': lambda query: {}}\n"}),
    'sloppy': ({'name': 'sloppy', 'title': 'Sloppy', 'script': []}, {}),
    'resting': (manifest('resting', data=['resting/']), {}),
}
EXPECTED = {'good': 'on', 'user': 'on', 'nosy': 'failed', 'broken': 'failed', 'after-broken': 'blocked',
            'needy': 'blocked', 'ping': 'failed', 'pong': 'failed', 'clash': 'failed', 'twin': 'failed',
            'unlisted': 'failed', 'sloppy': 'failed', 'resting': 'off'}


def write_fakes(folder):
    for name, (found, files) in FAKES.items():
        os.makedirs(os.path.join(folder, name))
        with open(os.path.join(folder, name, 'module.json'), 'w', encoding='utf-8') as file:
            json.dump(found, file)
        for path, text in files.items():
            os.makedirs(os.path.dirname(os.path.join(folder, name, path)), exist_ok=True)
            with open(os.path.join(folder, name, path), 'w', encoding='utf-8') as file:
                file.write(text)


class RealManifestsTest(unittest.TestCase):
    def test_every_module_json_is_valid(self):
        manifests, problems = wb_modules.read(os.path.join(ROOT, 'modules'))
        self.assertEqual(problems, {})
        states = wb_modules.plan(manifests, problems, set())
        self.assertEqual({name: state for name, (state, _) in states.items() if state != 'on'}, {})

    def test_no_route_data_path_or_slot_is_claimed_twice(self):
        manifests, _ = wb_modules.read(os.path.join(ROOT, 'modules'))
        for key in ('routes', 'data', 'config', 'offers'):
            claimed = [item for found in manifests.values() for item in found.get(key, [])]
            with self.subTest(key=key):
                self.assertEqual(sorted(claimed), sorted(set(claimed)))

    def test_every_file_a_module_has_is_listed(self):
        """Its server files and the top level of web/ are listed in module.json; tests/ and web/'s subfolders (files
        its own page parts load, like the Office's frame) are its own."""
        manifests, _ = wb_modules.read(os.path.join(ROOT, 'modules'))
        for name, found in manifests.items():
            folder = os.path.join(ROOT, 'modules', name)
            listed = {*found.get('server', []), *found.get('scripts', []), *found.get('styles', []),
                      *([found['icons']] if found.get('icons') else [])}
            present = {os.path.relpath(path, folder) for pattern in ('server/*', 'web/*')
                       for path in glob.glob(os.path.join(folder, pattern)) if os.path.isfile(path)}
            with self.subTest(module=name):
                self.assertEqual(sorted(present - listed), [])
                self.assertEqual(sorted(os.listdir(folder)), sorted({'module.json', 'server', 'web', 'tests'} & set(os.listdir(folder))))


class LoadingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.data = tempfile.TemporaryDirectory()
        write_fakes(cls.folder.name)
        cls.leave_data()
        cls.app = mock.MagicMock()
        cls.app.slots = wb_slots.Slots()
        cls.modules = wb_modules.Modules(cls.app, cls.folder.name, off=['resting'], data=cls.data.name)
        cls.table = {'GET /api/version': 'core'}
        with contextlib.redirect_stderr(io.StringIO()):  # the broken modules' tracebacks
            cls.modules.load(cls.table)

    @classmethod
    def leave_data(cls):
        """What the 'resting' module (turned off) leaves behind."""
        os.makedirs(os.path.join(cls.data.name, 'resting'), exist_ok=True)
        with open(os.path.join(cls.data.name, 'resting', 'kept.txt'), 'w', encoding='utf-8') as file:
            file.write('12345')

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()
        cls.data.cleanup()

    def test_each_module_ends_up_as_expected(self):
        self.assertEqual({name: state for name, (state, _) in self.modules.states.items()}, EXPECTED)

    def test_the_good_modules_routes_are_added_and_no_others(self):
        self.assertEqual(sorted(self.table), ['GET /api/good', 'GET /api/user', 'GET /api/version'])
        self.assertEqual(self.table['GET /api/version'], 'core')
        self.assertEqual(self.table['GET /api/good']({}), {'word': 'fine'})

    def test_a_module_reaches_what_it_needs_through_its_service(self):
        self.assertEqual(self.table['GET /api/user']({}), {'word': 'fine'})
        self.assertIn('only reach the modules in its "needs" and "fills"', self.modules.states['nosy'][1])

    def test_why_each_failed(self):
        why = {name: text for name, (_, text) in self.modules.states.items()}
        self.assertIn('broken on purpose', why['broken'])
        self.assertIn('broken, which didn\'t load', why['after-broken'])
        self.assertIn("absent, which isn't installed", why['needy'])
        self.assertIn('ping → pong → ping', why['ping'])
        self.assertIn('claimed twice', why['clash'])
        self.assertIn('claimed twice', why['twin'])
        self.assertIn('not listed', why['unlisted'])
        self.assertIn('"about" must be some text', why['sloppy'])
        self.assertIn('"script" isn\'t a module.json key', why['sloppy'])

    def test_fills_are_registered_under_the_module(self):
        self.assertEqual(self.app.slots.owners('chat.replied'), ['good'])

    def test_the_page_gets_only_the_loaded_modules_parts(self):
        html = self.modules.page('<defs>\n      <!-- modules: icons -->\n</defs>\n  <!-- modules: styles -->\n'
                                 '  <!-- modules: list -->\n  <!-- modules: scripts -->\n')
        self.assertIn('<script src="/m/good/web/good.js"></script>', html)
        self.assertIn('<link rel="stylesheet" href="/m/good/web/good.css">', html)
        self.assertIn('<symbol id="i-good"', html)
        self.assertIn('window.WB_MODULES = [{"name": "good"', html)
        self.assertNotIn('broken', html)

    def test_page_files_are_served_only_from_a_loaded_modules_web_folder(self):
        self.assertTrue(self.modules.file('good', 'web/good.js'))
        self.assertIsNone(self.modules.file('good', 'server/wb_good.py'))
        self.assertIsNone(self.modules.file('good', 'web/../module.json'))
        self.assertIsNone(self.modules.file('broken', 'web/broken.js'))

    def test_settings_lists_every_module_and_what_is_left_behind(self):
        found = self.modules.describe(['resting'])
        self.assertEqual(len(found['modules']), len(FAKES))
        self.assertFalse(found['restartNeeded'])
        self.assertEqual([(item['module'], item['path'], item['size']) for item in found['leftBehind']], [('resting', 'resting/', 5)])
        self.assertTrue(self.modules.describe([])['restartNeeded'])

    def test_the_record_remembers_what_modules_declared(self):
        with open(os.path.join(self.data.name, wb_modules.RECORD), encoding='utf-8') as file:
            record = json.load(file)
        self.assertEqual(record['good']['data'], ['good.json'])
        self.assertEqual(record['inbox']['data'], ['inbox.json'])

    def test_left_behind_data_goes_to_the_trash_and_nothing_else_does(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {'HOME': home}):
            with self.assertRaises(LookupError):
                self.modules.trash('good', 'good.json')
            with self.assertRaises(LookupError):
                self.modules.trash('resting', '../elsewhere')
            try:
                self.modules.trash('resting', 'resting/')
                self.assertFalse(os.path.exists(os.path.join(self.data.name, 'resting')))
                self.assertTrue(os.path.isfile(os.path.join(home, '.Trash', 'resting', 'kept.txt')))
            finally:
                self.leave_data()


class SwitchingTest(unittest.TestCase):
    MANIFESTS = {'a': {}, 'b': {'needs': ['a']}, 'c': {'needs': ['b']}, 'd': {}}

    def test_turning_off_turns_off_what_needs_it(self):
        self.assertEqual(wb_modules.switched(self.MANIFESTS, [], 'a', False), ['a', 'b', 'c'])

    def test_turning_on_turns_on_what_it_needs(self):
        self.assertEqual(wb_modules.switched(self.MANIFESTS, ['a', 'b', 'c', 'd'], 'c', True), ['d'])


class InPlaceTest(unittest.TestCase):
    """A feature not yet moved stands in as a module marked inPlace: no files, and always on."""
    MANIFESTS = {'frame': manifest('frame', inPlace=True, offers=['frame.top']), 'extra': manifest('extra', needs=['frame'])}

    def test_it_needs_no_files_and_stays_on_when_turned_off(self):
        self.assertEqual(wb_modules.check(self.MANIFESTS['frame'], 'frame', '/nowhere'), '')
        states = wb_modules.plan(self.MANIFESTS, {}, {'frame'})
        self.assertEqual({name: state for name, (state, _) in states.items()}, {'frame': 'on', 'extra': 'on'})

    def test_turning_it_off_turns_nothing_off(self):
        self.assertEqual(wb_modules.switched(self.MANIFESTS, [], 'frame', False), [])
        self.assertEqual(wb_modules.switched(self.MANIFESTS, [], 'extra', False), ['extra'])


class BootWithModulesTest(unittest.TestCase):
    """The real server starts with the made-up modules: the good ones answer, the broken ones are reported."""

    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        write_fakes(cls.folder.name)
        cls.server = BootedServer({'modulesOff': ['resting']}, {'WORKBENCH_MODULES': cls.folder.name}).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()
        cls.folder.cleanup()

    def test_the_good_modules_answer(self):
        self.assertEqual(self.server.get('/api/good'), (200, b'{"word": "fine"}'))
        self.assertEqual(self.server.get('/m/good/web/good.js')[0], 200)
        self.assertEqual(self.server.get('/m/broken/web/broken.js')[0], 404)

    def test_core_still_answers(self):
        self.assertEqual(self.server.get('/api/version')[0], 200)
        self.assertEqual(self.server.get('/api/chats')[0], 200)

    def test_settings_shows_each_modules_state(self):
        status, body = self.server.get('/api/modules')
        self.assertEqual(status, 200)
        self.assertEqual({m['name']: m['state'] for m in json.loads(body)['modules']}, EXPECTED)

    def test_the_page_has_the_good_modules_script_only(self):
        page = self.server.get('/')[1].decode('utf-8')
        self.assertIn('/m/good/web/good.js', page)
        self.assertNotIn('/m/broken/', page)
        self.assertNotIn('<!-- modules:', page)


if __name__ == '__main__':
    unittest.main()
