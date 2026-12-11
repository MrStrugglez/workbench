"""The ticket's Pipelines screen after the review of phase 9 (page findings 1-5, 7, 9 and the cut time at 1280): a deploy's
question acts on what was pressed, an earlier pipeline asks and follows a write the way the newest does, a write isn't done (and
can't be pressed again) until what's shown has been asked again, and going back keeps your place."""

import shutil
import unittest

from tests import test_ticket_pipelines_page as base

OPEN = """
  await click(await till(() => $('[data-ci-run="84688"]'), 'the row'));
  await till(() => $('.cis-crumb') && $('.cih-head h1')?.innerText === 'Cover: same fallback as downloads', 'the earlier one');
  await till(() => job('widget'), 'widget');
  await wait(900);
"""
ANSWER = "await click(await till(() => $('.dialog button.public'), 'the answer'));"


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class FixesPageTest(unittest.TestCase):
    maxDiff = None
    setUpClass = base.TicketPipelinesPageTest.setUpClass
    serve, see = base.TicketPipelinesPageTest.serve, base.TicketPipelinesPageTest.see

    def writes(self):
        return [(w['action'], w['kind'], w['id']) for w in self.server.writes()]

    def test_retry_failed_with_a_deploy_among_them_retries_the_pipeline(self):
        def change(state):
            for job in state['pipelines'][0]['jobs']:
                if job['name'] == 'macos-staging':
                    job['environment'] = 'staging-mac'
                if job['name'] == 'unit':
                    job.update(status='failed', duration=20)
        self.serve('failed', change)
        seen = self.see(f"""
          const retry = await till(() => named('Retry failed', '.cih-head'), 'Retry failed'); await wait(800);
          await click(retry); await till(() => dialog(), 'the question'); const asked = dialog();
          {ANSWER} await till(() => !dialog(), 'closed'); return {{ asked }};""")
        self.assertIn('Retry failed jobs?', seen['asked'])
        self.assertIn('It deploys to staging-mac', seen['asked'])
        self.assertEqual(self.writes(), [('retry', 'pipeline', 84757)])

    def test_cancel_with_a_deploy_running_cancels_the_pipeline(self):
        def change(state):
            for job in state['pipelines'][0]['jobs']:
                if job['name'] == 'ios-staging':
                    job['environment'] = 'staging-ios'
        self.serve('running', change)
        self.see(f"""
          const cancel = await till(() => named('Cancel', '.cih-head'), 'Cancel'); await wait(800);
          await click(cancel); await till(() => dialog(), 'the question');
          {ANSWER} await till(() => !dialog(), 'closed'); return {{}};""")
        self.assertEqual([w[1] for w in self.writes()], ['pipeline'])

    def test_an_earlier_pipelines_deploy_asks_first(self):
        def change(state):
            for pipeline in state['pipelines']:
                if pipeline['id'] == 84688:
                    for job in pipeline['jobs']:
                        if job['name'] == 'widget':
                            job['environment'] = 'staging-mac'
        self.serve('failed', change)
        seen = self.see(OPEN + """
          await click(job('widget').querySelector('.cig-act'));
          await till(() => dialog(), 'the question'); return { asked: dialog() };""")
        self.assertIn('Retry widget?', seen['asked'])
        self.assertEqual(self.writes(), [])

    def test_an_earlier_pipeline_follows_its_retry_and_cant_be_pressed_twice(self):
        self.serve('failed')
        seen = self.see(OPEN + """
          const act = job('widget').querySelector('.cig-act');
          await click(act); await wait(200);
          if (act.isConnected && !act.disabled) await click(act);
          await till(() => !job('widget')?.querySelector('.cig-retry'), 'widget runs again');
          return { head: flat('.cih-head .ci-dhead-line') };""")
        self.assertNotIn('Failed', seen['head'])
        self.assertEqual(self.writes(), [('retry', 'job', 846883)])

    def test_a_second_press_during_the_reload_sends_nothing(self):
        self.serve('failed')
        self.see("""
          await till(() => job('macos-staging'), 'the job'); await wait(900);
          const act = job('macos-staging').querySelector('.cig-act');
          await click(act); await wait(150);
          if (act.isConnected && !act.disabled) await click(act);
          await wait(1500); return {};""")
        self.assertEqual(self.writes(), [('retry', 'job', 847576)])

    def test_back_from_an_earlier_pipeline_keeps_the_place(self):
        self.serve()
        seen = self.see("""
          const row = await till(() => $('[data-ci-run="84688"]'), 'the row');
          const body = $('.tf-body'); body.scrollTop = body.scrollHeight; await wait(300);
          const before = body.scrollTop;
          await click(row);
          await till(() => $('.cis-crumb') && $('.cih-head h1')?.innerText === 'Cover: same fallback as downloads', 'the earlier one');
          await wait(200); const picked = body.scrollTop;
          await press('Escape'); await till(() => $('.cis-top'), 'back'); await wait(300);
          return { before, picked, after: body.scrollTop, focused: document.activeElement?.dataset.ciRun };""", size='1280x600')
        self.assertGreater(seen['before'], 0)
        self.assertEqual((seen['picked'], seen['after'], seen['focused']), (0, seen['before'], '84688'))

    def test_a_running_earlier_pipeline_says_how_far_it_is(self):
        def change(state):
            for pipeline in state['pipelines']:
                if pipeline['id'] == 84688:
                    pipeline['status'] = 'running'
                    for job in pipeline['jobs']:
                        if job['stage'] in ('build', 'deploy'):
                            job.update(status='created', duration=None)
                        elif job['name'] == 'widget':
                            job.update(status='running', duration=None, startedAt=pipeline['at'])
        self.serve('failed', change)
        seen = self.see(OPEN.replace("await till(() => job('widget'), 'widget');", '') + "return { facts: flat('.cih-progress') };")
        self.assertIn('1 of 4 stages done', seen['facts'])

    def test_a_running_jobs_time_is_whole_at_1280(self):
        self.serve('running')
        seen = self.see("""
          const sub = (await till(() => job('android-staging'), 'running')).querySelector('.ci-job-sub');
          await wait(1200); return { cut: sub.scrollWidth > sub.clientWidth + 1, text: sub.innerText };""", size='1280x800')
        self.assertFalse(seen['cut'], seen)
        self.assertRegex(seen['text'], r'running · \d')

    def test_asking_about_a_failing_test_names_the_test(self):
        self.serve('failed')
        seen = self.see(OPEN + """
          const sent = []; const real = window.fetch;
          window.fetch = (url, options) => { if (String(url).includes('/api/pipelines/ask')) sent.push(JSON.parse(options.body)); return real(url, options); };
          await click(job('widget'));
          const ask = await till(() => [...document.querySelectorAll('.cil button')].find((b) => b.innerText.trim() === 'Ask Claude'), 'a test to ask about');
          await click(ask); await till(() => sent.length, 'the ask');
          return { what: sent[0].what, test: sent[0].test?.name };""")
        self.assertEqual((seen['what'], seen['test']), ('test', 'asks for its cover once'))

    def test_a_refused_cancel_says_why_in_words_for_a_cancel(self):
        def change(state):
            state['refuse'] = {'cancel': '400 Bad request - Pipeline cannot be canceled'}
            for job in state['pipelines'][0]['jobs']:
                if job['name'] == 'ios-staging':
                    job['environment'] = 'staging-ios'
        self.serve('running', change)
        report = base.look(self.server, base.ADDRESS, base.probe(base.HANDS + base.CI + f"""
          const cancel = await till(() => named('Cancel', '.cih-head'), 'Cancel'); await wait(800);
          await click(cancel); await till(() => dialog(), 'the question');
          {ANSWER} await till(() => /can't|cannot/.test(dialog() || ''), 'the refusal'); return {{ says: dialog() }};"""), base.SIZES[0], seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        seen = report['probe']
        self.assertIsInstance(seen, dict, report)
        self.assertIn("It can't be cancelled now: it has already ended.", seen['says'])
        self.assertNotIn('running', seen['says'].split('cancelled now')[1])


if __name__ == '__main__':
    unittest.main()
