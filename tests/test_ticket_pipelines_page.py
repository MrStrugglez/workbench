"""The ticket's Pipelines screen in a real WebKit page (tests/pipelines_page.py), with the real mouse button: job 12 of
docs/ticket-revamp/usability.md, the states of specs/pipelines.md, and that nothing reaches GitLab before its question is answered, once."""

import shutil
import unittest

from tests.pipelines_page import ADDRESS, PipelinesServer
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.test_ticket_start_page import HANDS
from tests.ticket_page import look

CI = """
const till = async (test, what) => { for (let n = 0; n < 200; n += 1) { const found = test(); if (found) return found; await wait(100); } throw new Error('never: ' + what + ' | ' + ($('.cis')?.innerText || '').slice(0, 600)); };
const job = (name) => [...document.querySelectorAll('.cig-job')].find((each) => each.querySelector('.ci-job-name').innerText === name);
const named = (words, inside = 'body') => [...document.querySelectorAll(`${inside} button`)].find((each) => each.innerText.trim() === words);
const dialog = () => $('.dialog')?.innerText.replace(/\\s*\\n\\s*/g, ' | ') ?? null;
const flat = (q) => $(q)?.innerText.replace(/\\s*\\n\\s*/g, ' | ') ?? null;
await till(() => $('.cis'), 'the screen');
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketPipelinesPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def serve(self, state='failed', change=None):
        self.server = PipelinesServer(state)
        if change:
            self.server.change(change)
        self.server.__enter__()
        self.addCleanup(self.server.__exit__)
        return self.server

    def see(self, body, size=SIZES[0]):
        report = look(self.server, ADDRESS, probe(HANDS + CI + body), size, seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if r['status'] not in (200, 304) and '/api/ticket/activity' not in r['url']], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def test_job_12_why_it_failed_and_handing_it_over(self):
        self.serve()
        for size in SIZES:
            seen = self.see("""
              await till(() => $('.cih-failed'), 'the failure');
              const failure = flat('.cih-failed');
              await till(() => $('.ci-row-why'), 'why an earlier one failed');
              const whys = [...document.querySelectorAll('.ci-row-why')].map((each) => each.innerText);
              await click(named('Show the log'));
              await till(() => $('.cil-error') && $('.jl-row'), 'the log');
              const error = flat('.cil-error');
              await press('Escape');
              await till(() => !$('.cil'), 'the log closed');
              await click(job('unit'));
              await till(() => $('.cil-head .cil-name')?.innerText === 'unit', 'the log of unit');
              await press('Escape');
              await till(() => !$('.cil'), 'closed again');
              return { failure, whys, error, back: document.activeElement === job('unit'), arm: Boolean($('.cih-failed .gloop, .cih-failed [class*=arm]')) };
            """, size)
            self.assertEqual(seen['failure'], 'macos-staging failed after 2m 33s | Error: config/env/env.staging has no ARTIFACT_SERVICE_URL, which config/env/env.example asks for. | Show the log')
            self.assertEqual(seen['whys'], ['3 tests failed: asks for its cover once'])
            self.assertIn('First error | Error: config/env/env.staging has no ARTIFACT_SERVICE_URL', seen['error'])
            self.assertTrue(seen['back'])
        self.assertEqual(self.server.writes(), [])

    def test_a_manual_job_asks_first_and_runs_once(self):
        self.serve('passed')
        seen = self.see("""
          await till(() => job('deploy-staging'), 'the manual job');
          await wait(800);
          await click(job('deploy-staging').querySelector('.cig-act'));
          await till(() => dialog(), 'the question');
          const asked = dialog();
          const focus = document.activeElement.innerText;
          await click(named('Run job', '.dialog'), 2);
          await till(() => !dialog(), 'the dialog closed');
          return { asked, focus };
        """)
        self.assertIn('Run deploy-staging? | Runs the manual job deploy-staging (stage deploy). It deploys to staging.', seen['asked'])
        self.assertEqual(seen['focus'], 'Cancel')
        self.assertEqual([(w['action'], w['kind']) for w in self.server.writes()], [('play', 'job')])

    def test_a_deploy_is_retried_and_cancelled_only_after_the_question(self):
        def deploys(state):
            for each in state['pipelines']:
                for one in each['jobs']:
                    if one['name'] in ('macos-staging', 'ios-staging'):
                        one['environment'] = 'staging-mac'
        self.serve('running', deploys)
        seen = self.see("""
          await till(() => job('ios-staging'), 'the running job');
          await wait(800);
          await click(job('ios-staging').querySelector('.cig-act'));
          await till(() => dialog(), 'the question');
          const asked = dialog();
          await click(named('Keep it', '.dialog'));
          await till(() => !dialog(), 'kept');
          await click(job('ios-staging').querySelector('.cig-act'));
          await till(() => dialog(), 'asked again');
          await click(named('Cancel ios-staging', '.dialog'));
          await till(() => !dialog(), 'cancelled');
          return { asked };
        """)
        self.assertIn('Cancel ios-staging? | Stops it: the job ios-staging (stage build). It deploys to staging-mac.', seen['asked'])
        self.assertEqual([(w['action'], w['kind']) for w in self.server.writes()], [('cancel', 'job')])

    def test_retry_failed_is_still_for_a_moment_then_sends_once(self):
        self.serve()
        seen = self.see("""
          const retry = await till(() => named('Retry failed', '.cih-head'), 'Retry failed');
          await click(retry);
          await wait(300);
          const early = retry.getAttribute('aria-busy');
          await wait(600);
          await click(named('Retry failed', '.cih-head'), 2);
          await till(() => [...document.querySelectorAll('.toast')].some((t) => t.innerText.includes('Retrying')), 'retrying');
          return { early };
        """)
        self.assertIsNone(seen['early'])
        self.assertEqual([(w['action'], w['kind'], w['id']) for w in self.server.writes()], [('retry', 'pipeline', 84757)])

    def test_an_earlier_pipeline_in_place_and_back(self):
        self.serve()
        seen = self.see("""
          const row = await till(() => $('[data-ci-run="84688"]'), 'the row');
          await click(row);
          await till(() => $('.cis-crumb') && $('.cih-head h1')?.innerText === 'Cover: same fallback as downloads', 'the earlier one');
          await till(() => $('.cih-failed .muted'), 'why');
          const why = flat('.cih-failed');
          await press('Escape');
          await till(() => $('.cis-top'), 'back');
          return { why, focus: document.activeElement?.dataset.ciRun };
        """)
        self.assertEqual(seen['why'], 'widget failed after 3m 05s | 3 tests failed: asks for its cover once | Show the log')
        self.assertEqual(seen['focus'], '84688')

    def test_none_yet_runs_one_with_variables(self):
        self.serve('none')
        seen = self.see("""
          await till(() => $('.cis-calm'), 'none yet');
          const says = flat('.cis-calm');
          await click(named('Run pipeline'));
          await till(() => dialog(), 'the question');
          await type('FLAVOUR');
          document.querySelector('.dialog [name=value]').focus();
          await type('staging');
          await click(named('Run pipeline', '.dialog'));
          await till(() => !dialog(), 'started');
          return { says };
        """)
        self.assertEqual(seen['says'], 'No pipeline yet. One starts when you push the branch. | Run pipeline | Go to Git')
        self.assertEqual(self.server.writes(), [{'kind': 'pipeline', 'id': None, 'action': 'run', 'sent': {
            'ref': '355-fall-back-to-the-artifact-service', 'variables': [{'key': 'FLAVOUR', 'value': 'staging', 'variable_type': 'env_var'}]}}])

    def test_a_project_without_ci(self):
        self.serve('noci')
        self.assertEqual(self.see("return { says: await till(() => flat('.cis-calm'), 'no ci') };")['says'], 'This project has no pipelines.')


if __name__ == '__main__':
    unittest.main()
