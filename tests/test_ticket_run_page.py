"""Run with stand-in devices and build tools (tests/run_page.py): two tickets on two devices at once, one app per device decided by the server
(rule 15, also for two presses at the same moment), replacing, reload, a start that fails, .NET, and screenshots; and in a real WebKit page,
job 11 of docs/ticket-revamp/usability.md: run the app on a chosen device, hot reload it, read its log, and get back to the same line of the diff."""

import os
import shutil
import threading
import unittest

from tests.run_page import PIXEL, PIXEL_XL, SIM, TACKLE, RunServer
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.test_ticket_start_page import HANDS
from tests.ticket_page import look, write


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def flutter_pid(server, run):
    """The pid the stand-in flutter wrote in the run's own pid file."""
    with open(os.path.join(server.data, 'modules', 'app-run', 'runs', f"{run['id']}.pid"), encoding='utf-8') as file:
        return int(file.read())


class RunServerTest(unittest.TestCase):
    maxDiff = None

    def serve(self, **how):
        server = RunServer(**how)
        server.__enter__()
        self.addCleanup(server.__exit__)
        self.addCleanup(lambda: [server.post('/api/run/stop', run=run['id']) for run in server.runs() if run['state'] in ('starting', 'running')])
        return server

    def screen(self, server, iid=355):
        return server.ask(f'/api/run/screen?projectId=101&iid={iid}')

    def test_two_tickets_on_two_devices_at_once(self):
        server = self.serve()
        answers = {}
        starts = [threading.Thread(target=lambda iid=iid, device=device: answers.__setitem__(iid, server.start(iid, device))) for iid, device in ((355, PIXEL), (14, TACKLE))]
        for each in starts:
            each.start()
        for each in starts:
            each.join()
        self.assertEqual([answers[355][0], answers[14][0]], [200, 200], answers)
        mine, theirs = server.wait(lambda: (server.run_of(355, 'running'), server.run_of(14, 'running')) if server.run_of(355, 'running') and server.run_of(14, 'running') else None, 'both running')
        self.assertEqual((mine['deviceName'], theirs['deviceName']), ('Pixel 8', 'optimi tackle'))
        self.assertEqual([chip['state'] for chip in mine['chips']], ['done', 'done', 'done'])
        used = server.ask('/api/devices/used')['users']
        self.assertEqual({device: user['href'] for device, user in used.items()}, {PIXEL: '#t/101/355/run', TACKLE: '#t/101/14/run'})

        # What Run says for each device, with #14 on the emulator.
        buttons = server.wait(lambda: self.screen(server)['buttons'].get(PIXEL_XL) and self.screen(server)['buttons'], 'the buttons')
        self.assertEqual({device: (buttons[device]['label'], buttons[device]['tone']) for device in (PIXEL, TACKLE, PIXEL_XL)},
                         {PIXEL: ('Run again', None), TACKLE: ('Replace #14 and run', 'warn'), PIXEL_XL: ('Run here instead', None)})
        self.assertEqual(buttons[TACKLE]['line'], "#14's app (Local Debug) is running there. Both tickets install the same app, so yours takes its place.")
        self.assertEqual(sorted(buttons[TACKLE]['replaces']), sorted([theirs['id'], mine['id']]))
        self.assertEqual(buttons[PIXEL_XL]['line'], '#355 stops on Pixel 8 first. Pixel 9 Pro XL is off, so it starts too.')
        self.assertEqual(buttons[SIM]['line'], '#355 stops on Pixel 8 first. iPhone 18 Pro is off, so it starts too.')

        # Someone else's app is on the device the request didn't say it would replace: refused, and nothing stops.
        status, answer = server.start(14, PIXEL)
        self.assertEqual((status, answer['error']), (409, "#355's app (Local Debug) is running on Pixel 8 now."))
        self.assertTrue(server.run_of(355, 'running') and server.run_of(14, 'running'))

        # Hot reload goes to #355's own flutter, and its words come back.
        self.assertEqual(server.post('/api/run/send', run=mine['id'], what='reload')[0], 200)
        said = server.wait(lambda: (server.run_of(355).get('noteNow') or {}).get('tone') == 'ok' and server.run_of(355)['noteNow'], 'reloaded')
        self.assertTrue(said['words'].startswith('Reloaded 3 of 912 libraries'), said)
        self.assertIsNone(server.run_of(14).get('noteNow'))

        # #14 takes the Pixel 8, saying so: #355 stops with why, #14's run on the emulator stops too (one per ticket), the emulator stays on.
        pids = [flutter_pid(server, run) for run in (mine, theirs)]
        status, answer = server.start(14, PIXEL, replaces=[mine['id'], theirs['id']])
        self.assertEqual(status, 200, answer)
        server.wait(lambda: (server.run_of(14) or {}).get('state') == 'running' and server.run_of(14)['device'] == PIXEL, '#14 on the Pixel 8')
        old = {run['id']: run for run in server.runs()}
        self.assertEqual((old[mine['id']]['state'], old[mine['id']].get('why')), ('stopped', 'Replaced by #14'))
        self.assertEqual(old[theirs['id']]['state'], 'stopped')
        self.assertFalse(any(alive(pid) for pid in pids), pids)
        self.assertNotIn('kill emulator-5554', server.world()['did'])

        # Two presses at the same moment for the same free device: one wins, the other is told who has it.
        results = []
        both = [threading.Thread(target=lambda iid=iid: results.append(server.start(iid, TACKLE, replaces=[r['id'] for r in server.runs() if r['ticket'] == f'101-{iid}' and r['state'] in ('starting', 'running')]))) for iid in (355, 14)]
        for each in both:
            each.start()
        for each in both:
            each.join()
        self.assertEqual(sorted(status for status, _ in results), [200, 409], results)
        live = [run for run in server.runs() if run['state'] in ('starting', 'running')]
        self.assertEqual(len([run for run in live if run['place'] == TACKLE]), 1, live)

    def test_a_start_that_fails_says_why_in_the_tools_words(self):
        server = self.serve()
        write(server.worktree, '.offline-flutter-fails', 'yes\n')
        self.assertEqual(server.start(355, PIXEL)[0], 200)
        run = server.wait(lambda: server.run_of(355, 'failed'), 'failed')
        self.assertEqual(run['error'], "Didn't start on Pixel 8: the build failed")
        self.assertIn("Error: The getter 'fallbackWindow' isn't defined", '\n'.join(run['errorLines']))
        self.assertEqual([chip['state'] for chip in run['chips']], ['bad', 'wait', 'wait'])
        self.assertEqual(self.screen(server)['buttons'][PIXEL]['label'], 'Run again')

    def test_a_reload_that_doesnt_compile_says_so(self):
        server = self.serve()
        server.start(355, PIXEL)
        run = server.wait(lambda: server.run_of(355, 'running'), 'running')
        write(server.worktree, '.offline-reload-fails', 'yes\n')
        server.post('/api/run/send', run=run['id'], what='reload')
        said = server.wait(lambda: (server.run_of(355).get('noteNow') or {}).get('tone') == 'bad' and server.run_of(355)['noteNow'], 'red')
        self.assertEqual(said['words'], "The code doesn't compile. The log says where.")

    def test_the_api_builds_listens_and_says_its_address(self):
        server = self.serve(api=True)
        screen = self.screen(server, 14)
        self.assertEqual((screen['api']['port'], screen['api']['button']['label'], screen['api']['button']['line']),
                         (5181, 'Run', "Builds the API, then starts it. Its address shows here when it's ready."))
        self.assertEqual(server.start(14)[0], 200)
        run = server.wait(lambda: server.run_of(14, 'running'), 'listening')
        self.assertEqual((run['address'], run['openUrl'], run['openLabel'], run['steps']),
                         ('http://localhost:5181', 'http://localhost:5181/scalar', 'Open API reference', ['Building the API', 'Starting the API']))
        log = server.wait(lambda: 'Book 24 has no cover' in (server.ask(f"/api/run/log?run={run['id']}")['text']) and server.ask(f"/api/run/log?run={run['id']}")['text'], 'the log')
        self.assertIn('Build succeeded.', log)
        self.assertIn('fail: OptimiAppApi.Books[3]', log)
        # Its settings' values are secrets: the log, and so Claude, never sees them (review 3).
        self.assertNotIn('sk_live_abc', log)
        self.assertIn('Stripe__Key', log)

    def test_screenshots_are_kept_for_the_ticket_and_copied(self):
        server = self.serve()
        server.start(355, PIXEL)
        server.wait(lambda: server.run_of(355, 'running'), 'running')
        for _ in range(2):
            status, answer = server.post('/api/devices/shot', device=PIXEL)
            self.assertEqual((status, answer['copied']), (200, True), answer)
        shots = self.screen(server)['shots']
        self.assertEqual([shot['deviceName'] for shot in shots], ['Pixel 8', 'Pixel 8'])
        # Nobody's app on the emulator: copied, not kept.
        self.assertEqual(server.post('/api/devices/shot', device=TACKLE)[1]['kept'], None)
        self.assertEqual(server.post('/api/run/shots/copy', projectId=101, iid=355, names=[shot['name'] for shot in shots])[0], 200)
        copied = server.copied()
        self.assertEqual([len(each['paths']) for each in copied], [1, 1, 1, 2])
        self.assertLess(copied[-1]['paths'][0], copied[-1]['paths'][1])  # in the order they were taken


# Job 11, with the real mouse and keys.
RUN = """
const till = async (test, what, n = 300) => { for (let i = 0; i < n; i += 1) { const found = test(); if (found) return found; await wait(100); } throw new Error('never: ' + what + ' | ' + ($('.rn-screen')?.innerText.slice(0, 600) || document.body.innerText.slice(0, 600))); };
const row = (name) => [...document.querySelectorAll('.dv-picker .dv-row')].find((each) => each.querySelector('.dv-main')?.innerText.includes(name));
const key = async (key, shift = false) => { await hand({ key, ...(shift ? { shift: true } : {}) }); await wait(150); };
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class RunPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def test_job_11_run_reload_read_the_log_and_back_to_the_same_line(self):
        for size in SIZES:
            with self.subTest(size=size):
                server = RunServer()
                server.__enter__()
                self.addCleanup(server.__exit__)
                report = look(server, '#t/101/355', probe(HANDS + RUN + """
                  await till(() => $('.cr-paper [data-new]'), 'the diff');
                  const scroller = $('.cr-paper'); scroller.scrollTop = 160; await wait(300);
                  const top = scroller.scrollTop, seen = {};
                  await key('d'); await till(() => screen() === 'run', 'the Run screen');
                  await till(() => row('Pixel 8'), 'Pixel 8 in the list');
                  await click(row('Pixel 8').querySelector('.dv-main'));
                  await till(() => $('.rn-device')?.innerText.includes('Pixel 8'), 'Pixel 8 chosen');
                  await wait(800);
                  seen.button = $('[data-act=run]').innerText.trim();
                  await click($('[data-act=run]'));
                  await till(() => $('.rn-title')?.innerText === '#355 is running on Pixel 8', 'running');
                  seen.tab = $('[data-panel=run] .tf-tab').innerText.replace(/\\s*\\n\\s*/g, ' | ');
                  await wait(800);
                  await key('r');
                  await till(() => /Reloaded 3 of 912/.test($('.rn-line')?.innerText || ''), 'reloaded');
                  seen.line = $('.rn-line').innerText.split(',')[0];
                  await key('l');
                  await till(() => $('.rn-log .arl-entry'), 'the log');
                  await till(() => /Reloaded 3 of 912/.test($('.rn-log-body').innerText), 'the reload in the log');
                  seen.log = [$('.rn-log-run').innerText.split('\\n')[0], $('.rn-errors')?.innerText];
                  await key('Escape'); await till(() => !$('.rn-log'), 'the log closed');
                  await key('Escape'); await till(() => screen() === null, 'back to the diff');
                  seen.back = scroller.isConnected && scroller.scrollTop === top;
                  seen.wide = document.documentElement.scrollWidth <= window.innerWidth;
                  return seen;"""), size, seconds='1', frames=True, timeout=180)
                self.assertEqual(report['errors'], [], report)
                self.assertEqual(report['probe'], {'button': 'Run', 'tab': 'Run | ▶ Pixel 8 | Local Debug', 'line': 'Reloaded 3 of 912 libraries in 402ms (compile: 38 ms',
                                                   'log': ['Local Debug on Pixel 8', '1 error'], 'back': True, 'wide': True}, report)


if __name__ == '__main__':
    unittest.main()
