"""What the phase 7 review found on the page, each in a real WebKit page with the stand-in devices (tests/run_page.py): the header's buttons
on both ticket pages, presses that land on another device or app (a row that moved, a list that reflowed, ↩ twice), the old page's own
app once another ticket runs, the log that jumps while you read back, device lists asked for with none open, long names, and the focus after
Stop."""

import json
import os
import shutil
import threading
import unittest

from tests.run_page import LAUNCH, PIXEL, PIXEL_XL, TACKLE, RunServer
from tests.test_page import build_page_check
from tests.test_ticket_page import probe
from tests.test_ticket_start_page import HANDS
from tests.ticket_page import look, write

TOOLS = HANDS + """
const till = async (test, what, n = 300) => { for (let i = 0; i < n; i += 1) { const found = test(); if (found) return found; await wait(50); } throw new Error('never: ' + what); };
const row = (name) => [...document.querySelectorAll('.dv-picker .dv-row')].find((each) => each.querySelector('.dv-main')?.innerText.includes(name));
const starts = [];
const fetched = [];
const real = window.fetch;
window.fetch = (url, options) => { fetched.push(String(url)); if (String(url).includes('/api/run/start')) starts.push(Date.now()); return real(url, options); };
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class RunReviewPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def serve(self, *running):
        server = RunServer()
        server.__enter__()
        self.addCleanup(server.__exit__)
        self.addCleanup(lambda: [server.post('/api/run/stop', run=run['id']) for run in server.runs() if run['state'] in ('starting', 'running')])
        for iid, device in running:
            server.start(iid, device)
            server.wait(lambda iid=iid: server.run_of(iid, 'running'), f'#{iid} running')
        return server

    def look(self, server, address, body, size='1512x945', new_page=True):
        report = look(server, address, probe(TOOLS + body), size, seconds='1', frames=True, new_page=new_page, timeout=180)
        self.assertEqual(report['errors'], [], report)
        return report['probe']

    def test_the_header_buttons_work_on_both_pages(self):
        # Review 1: the run part took WB.tickets.run, the header's own.
        server = self.serve()
        seen = self.look(server, '#t/101/355', """
          const where = await till(() => [...document.querySelectorAll('button')].find((each) => each.textContent.trim() === 'In its worktree'), 'Where');
          await click(where); await wait(600);
          return typeof WB.tickets.run;""", new_page=False)
        self.assertEqual(seen, 'function')
        self.assertEqual(self.look(server, '#t/101/355/run', "await till(() => $('.rn-screen'), 'Run'); return [typeof WB.tickets.run, typeof WB.tickets.runApp.Screen];"),
                         ['function', 'function'])

    def test_a_row_that_moves_under_the_pointer_presses_nothing(self):
        # Review 2: Pixel 9 Pro XL comes on above them; the press aimed at optimi tackle's Stop app lands on Pixel 8's.
        server = self.serve()
        server.wait(lambda: any(each['id'] == PIXEL_XL for each in server.ask('/api/devices')['devices']), 'Pixel 9 Pro XL listed')
        self.assertEqual(server.post('/api/devices/usual', device=PIXEL_XL, on=True)[0], 200)  # first of your usual devices
        for iid, device in ((355, PIXEL), (14, TACKLE)):
            server.start(iid, device)
            server.wait(lambda iid=iid: server.run_of(iid, 'running'), f'#{iid} running')
        seen = self.look(server, '#t/101/355', """
          await click(await till(() => $('.dv-phone'), 'the phone'));
          const rowOf = (name) => [...document.querySelectorAll('.dv-panel .dv-row')].find((each) => each.querySelector('b')?.innerText === name);
          const aim = (await till(() => rowOf('optimi tackle')?.querySelector('.dv-stop'), "optimi tackle's Stop app")).getBoundingClientRect();
          const x = aim.left + aim.width / 2, y = aim.top + aim.height / 2;
          await hand({ mouse: 'move', x, y }); await wait(1000);
          const names = () => [...document.querySelectorAll('.dv-panel .dv-row b')].map((each) => each.innerText);
          WB.api('/api/devices/chore', { device: 'avd:Pixel_9_Pro_XL', chore: 'start' }).catch(() => undefined);
          await till(() => names()[0] === 'Pixel 9 Pro XL', 'Pixel 9 Pro XL on top', 600);
          const under = document.elementFromPoint(x, y)?.closest('.dv-row')?.querySelector('b')?.innerText;
          for (const mouse of ['down', 'up']) await hand({ mouse, x, y });
          await wait(2000);
          return [under];""")
        self.assertIsInstance(seen, list, seen)
        self.assertNotEqual(seen, ['optimi tackle'])  # something else had slid under the pointer
        self.assertEqual([bool(server.run_of(355, 'running')), bool(server.run_of(14, 'running'))], [True, True])

    def test_a_double_press_runs_on_the_row_pressed(self):
        # Review 3: choosing moved the row to "Also on or plugged in", so the second press hit the heading.
        server = self.serve()
        found = server.world()
        found['avds'].update({'Alpha_Phone': {'running': False}, 'Beta_Phone': {'running': False}})
        server.set_world(found)
        seen = self.look(server, '#t/101/355/run', """
          await till(() => $('.dv-picker .dv-row'), 'the rows');
          WB.devices.filter.value = 'android';
          const section = await till(() => [...document.querySelectorAll('.dv-picker .dv-section')].find((each) => /Other emulators/.test(each.innerText)), 'Other emulators');
          await wait(1000);
          const target = section.querySelector('.dv-row .dv-main');
          const aimed = target.querySelector('b').innerText;
          const at = target.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2;
          await click(target);
          // The second press of a double press goes to what is there now (page-check's presses don't make a dblclick of their own).
          const under = document.elementFromPoint(x, y)?.closest('.dv-main');
          under?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
          await till(() => /^(Starting the emulator|#355 is (starting|running) on)/.test($('.rn-title')?.innerText || ''), 'a run', 200);
          return [aimed, under?.querySelector('b')?.innerText];""")
        self.assertIsInstance(seen, list, seen)
        self.assertEqual(seen[0], seen[1])
        self.assertEqual(server.run_of(355)['device'], 'avd:' + seen[0].replace(' ', '_'))

    def test_the_old_run_tab_keeps_its_own_app_when_another_ticket_runs(self):
        # Review 4 and server 5: #14 started after #355; #355's old Run tab still shows, stops and reloads its own app.
        server = self.serve((355, PIXEL), (14, TACKLE))
        seen = self.look(server, '#t/101/355', """
          const tab = await till(() => [...document.querySelectorAll('[role=tab], button, a')].find((each) => /^Run\\b/.test(each.innerText.trim())), 'the Run tab');
          await click(tab);
          const stop = await till(() => $('.ar-stop'), "its own app's Stop");
          const head = $('.ar-launch').innerText;
          await click(stop); await wait(2500);
          return /Pixel 8/.test(head);""", new_page=False)
        self.assertTrue(seen)
        self.assertEqual([server.run_of(355)['state'], server.run_of(14)['state']], ['stopped', 'running'])

    def test_return_twice_on_a_row_starts_once(self):
        # Review 5: ↩ went past the Run button's guard.
        server = self.serve()
        seen = self.look(server, '#t/101/355/run', """
          await click((await till(() => row('Pixel 8'), 'Pixel 8')).querySelector('.dv-main'));
          await wait(1200);
          row('Pixel 8').querySelector('.dv-main').focus();
          await hand({ key: 'Enter' }); await wait(60); await hand({ key: 'Enter' });
          await till(() => /running on Pixel 8/.test($('.rn-title')?.innerText || ''), 'running', 300);
          await wait(1000);
          return [starts.length, [...document.querySelectorAll('.toast')].map((each) => each.innerText)];""")
        self.assertEqual(seen, [1, []])

    def test_reading_back_the_log_stays_on_the_same_line(self):
        # Review 6: lines falling off the top of the log's window moved the text under you.
        server = self.serve((355, PIXEL))
        path = os.path.join(server.data, 'modules', 'app-run', 'runs', f"{server.run_of(355)['id']}.log")
        with open(path, 'a', encoding='utf-8') as file:
            file.writelines(f'I/flutter (1234): line {n:05d} ' + 'x' * 40 + '\n' for n in range(4000))
        done = threading.Event()
        self.addCleanup(done.set)

        def more():
            n = 4000
            while not done.wait(0.25):
                with open(path, 'a', encoding='utf-8') as file:
                    file.writelines(f'I/flutter (1234): line {n + k:05d} ' + 'x' * 40 + '\n' for k in range(40))
                n += 40
        threading.Thread(target=more, daemon=True).start()
        seen = self.look(server, '#t/101/355/run', """
          await click(await till(() => $('[data-act=log]'), 'Log'));
          const box = await till(() => /line 03999/.test($('.rn-log-body')?.innerText || '') && $('.rn-log-body'), 'the log');
          box.scrollTop = box.scrollHeight / 2; box.dispatchEvent(new Event('scroll')); await wait(300);
          const top = () => { const at = box.getBoundingClientRect(); return document.elementFromPoint(at.left + 60, at.top + 10)?.closest('.arl-entry')?.innerText.match(/line \\d+/)?.[0]; };
          const before = top();
          await wait(3000);
          return [before, top(), Boolean($('.ar-log-end'))];""")
        done.set()
        self.assertIsInstance(seen, list, seen)
        self.assertEqual(seen[1], seen[0])
        self.assertTrue(seen[2])

    def test_no_device_list_is_asked_for_with_none_on_the_page(self):
        # Review 7: Run's presses reloaded every device list ever made, so the server looked at devices with no list open.
        server = self.serve()
        seen = self.look(server, '#t/101/355', """
          await till(() => $('.cr-paper [data-new]'), 'the diff');
          await hand({ key: 'd' }); await till(() => row('Pixel 8'), 'the list');
          await hand({ key: 'Escape' }); await till(() => !$('.dv-picker'), 'the list gone'); await wait(500);
          fetched.length = 0;
          WB.devices.again(); await wait(800);
          return fetched.filter((url) => url.includes('/api/devices') && !url.includes('/used'));""")
        self.assertEqual(seen, [])

    def test_long_names_leave_stop_on_the_log_panel(self):
        # Review 8: a long configuration and device name pushed Stop past the panel's edge.
        long_name = 'Pixel_9_Pro_XL_API_36_with_Google_Play_and_sixteen_KB_pages_arm64'
        config = 'Local Debug against the staging backend with verbose network logging enabled'
        server = self.serve()
        found = server.world()
        found['android'][0]['model'] = long_name
        server.set_world(found)
        write(server.worktree, '.vscode/launch.json', LAUNCH.replace('"Local Debug"', json.dumps(config)))
        self.assertEqual(server.start(355, PIXEL, config=config)[0], 200)
        server.wait(lambda: server.run_of(355, 'running'), 'running')
        seen = self.look(server, '#t/101/355/run', """
          await click(await till(() => $('[data-act=log]'), 'Log'));
          await till(() => $('.rn-log-run .rn-stop'), 'the log'); await wait(800);
          const edge = $('.side-panel').getBoundingClientRect().right + 1;
          return [...$('.rn-log-run').querySelectorAll('button')].map((each) => [each.innerText.trim(), each.getBoundingClientRect().right <= edge]);""",
                         size='1280x800')
        self.assertEqual(seen, [['Hot reload', True], ['Hot restart', True], ['Stop', True]])

    def test_after_stop_the_focus_is_on_run(self):
        # Review 9: it landed on the screen.
        server = self.serve((355, PIXEL))
        seen = self.look(server, '#t/101/355/run', """
          const stop = await till(() => $('[data-act=stop]'), 'Stop'); await wait(1000);
          await click(stop);
          await till(() => $('[data-act=run]') && !$('[data-act=stop]'), 'Run back'); await wait(600);
          return document.activeElement?.dataset.act || document.activeElement?.className;""")
        self.assertEqual(seen, 'run')


if __name__ == '__main__':
    unittest.main()
