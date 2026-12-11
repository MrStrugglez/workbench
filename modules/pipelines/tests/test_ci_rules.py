"""The rules of a ticket's pipelines (specs/pipelines.md): the newest, a stage's state, progress and time left, which jobs deploy and
ask first, who started one, why one failed, and which log line is the error."""

import unittest

import wb_ci_error
import wb_ci_log
import wb_ci_rules as rules


def run(id_, at, sha='a1', mr=None, status='success', duration=600):
    return {'id': id_, 'at': at, 'sha': sha, 'mr': mr, 'status': status, 'duration': duration}


def job(name, status='success', allow=False):
    return {'name': name, 'status': status, 'allowFailure': allow}


class NewestTest(unittest.TestCase):
    def test_the_one_made_last_wins(self):
        runs = [run(5, '2026-12-08T10:00:00Z'), run(4, '2026-12-08T11:00:00Z', sha='b2')]
        self.assertEqual(rules.newest(runs)['id'], 4)

    def test_of_two_one_push_made_the_merge_requests_is_followed(self):
        runs = [run(7, '2026-12-08T10:00:01Z', sha='c3'), run(6, '2026-12-08T10:00:00Z', sha='c3', mr=177), run(5, '2026-12-07T10:00:00Z')]
        self.assertEqual(rules.newest(runs)['id'], 6)

    def test_none_without_runs(self):
        self.assertIsNone(rules.newest([]))


class StageTest(unittest.TestCase):
    def test_the_first_state_in_the_order_wins(self):
        self.assertEqual(rules.stage_state([job('a'), job('b', 'running'), job('c', 'failed')]), 'failed')
        self.assertEqual(rules.stage_state([job('a', 'canceled'), job('b', 'manual')]), 'manual')
        self.assertEqual(rules.stage_state([job('a', 'skipped'), job('b')]), 'success')

    def test_a_job_allowed_to_fail_counts_as_passed(self):
        self.assertEqual(rules.stage_state([job('a', 'failed', allow=True), job('b')]), 'success')

    def test_progress_counts_passed_and_skipped_stages(self):
        stages = [{'status': 'success'}, {'status': 'success'}, {'status': 'running'}, {'status': 'created'}]
        self.assertEqual(rules.progress(stages), {'done': 2, 'total': 4})


class TimeLeftTest(unittest.TestCase):
    def test_the_median_of_the_branchs_last_five_passed(self):
        branch = [run(n, '', duration=d) for n, d in enumerate([600, 700, 800, 900, 1000, 5000])] + [run(9, '', status='failed', duration=10)]
        self.assertEqual(rules.typical(branch, []), 800)

    def test_the_base_when_the_branch_has_fewer_than_two(self):
        self.assertEqual(rules.typical([run(1, '', duration=300)], [run(2, '', duration=900), run(3, '', duration=1100)]), 1000)

    def test_nothing_to_compare_says_nothing(self):
        self.assertIsNone(rules.typical([run(1, '', duration=300)], []))
        self.assertIsNone(rules.time_left(None, 30))

    def test_under_a_minute_or_over_is_nearly_done(self):
        self.assertEqual(rules.time_left(800, 300), 500)
        self.assertEqual(rules.time_left(800, 770), 0)
        self.assertEqual(rules.time_left(800, 900), 0)


class DeployTest(unittest.TestCase):
    def test_an_environment_or_a_manual_job_deploys_also_after_it_started(self):
        self.assertTrue(rules.deploys(job('deploy-staging', 'running'), {'deploy-staging'}, set()))
        self.assertTrue(rules.deploys(job('upload', 'manual'), set(), set()))
        self.assertTrue(rules.deploys(job('upload', 'success'), set(), {'upload'}))
        self.assertFalse(rules.deploys(job('unit', 'failed'), set(), set()))

    def test_playing_always_asks_retrying_and_cancelling_only_a_deploy(self):
        self.assertTrue(rules.asks_first(job('unit', 'manual'), 'play', set(), set()))
        self.assertTrue(rules.asks_first(job('deploy', 'failed'), 'retry', {'deploy'}, set()))
        self.assertFalse(rules.asks_first(job('unit', 'failed'), 'retry', set(), set()))
        self.assertFalse(rules.asks_first(job('unit', 'running'), 'cancel', set(), set()))


class WordsTest(unittest.TestCase):
    def test_who_started_it(self):
        self.assertEqual([rules.who_did(s) for s in ('push', 'web', 'merge_request_event', 'schedule', 'parent_pipeline', None)],
                         ['pushed it', 'started it', 'merge request', 'schedule', 'started it', ''])

    def test_why_the_first_failing_test_then_the_error_then_gitlabs_reason(self):
        self.assertEqual(rules.why_failed(job('w'), ['cover loads once'], 'Error: x'), 'cover loads once failed')
        self.assertEqual(rules.why_failed(job('w'), ['a', 'b', 'c'], None), '3 tests failed: a')
        self.assertEqual(rules.why_failed(job('w'), [], 'Error: env.staging has no URL'), 'Error: env.staging has no URL')
        self.assertEqual(rules.why_failed({**job('w'), 'failureReason': 'runner_system_failure'}, [], None), 'The runner failed, not the script')
        self.assertIsNone(rules.why_failed({**job('w'), 'failureReason': 'script_failure'}, [], None))


LOG = '\n'.join([
    'section_start:1:prepare_executor\r\x1b[0KPreparing the "shell" executor', 'error: this one is the runner\'s',
    'section_end:1:prepare_executor\r\x1b[0K',
    'section_start:2:step_script\r\x1b[0K$ flutter pub get', 'could not resolve a mirror', 'Got dependencies!',
    'section_end:2:step_script\r\x1b[0K',
    'section_start:3:build\r\x1b[0K$ flutter build macos', 'Building macOS application...', 'warning: deprecated API',
    'Error: config/env/env.staging has no ARTIFACT_SERVICE_URL', 'Error: second', 'Build process failed.',
    'section_end:3:build\r\x1b[0K',
    'section_start:4:cleanup_file_variables\r\x1b[0KCleaning up project directory', 'section_end:4:cleanup_file_variables\r\x1b[0K',
    'ERROR: Job failed: exit code 1'])


class ErrorLineTest(unittest.TestCase):
    def line(self, text):
        found = wb_ci_error.error_line(wb_ci_log.sectioned_lines(text))
        return found and found[1]

    def test_the_first_outright_error_of_the_last_section_with_one(self):
        self.assertEqual(self.line(LOG), 'Error: config/env/env.staging has no ARTIFACT_SERVICE_URL')

    def test_a_line_that_only_sounds_wrong_when_none_says_error(self):
        self.assertEqual(self.line('section_start:2:step_script\r\x1b[0K$ x\nCould not reach pub.dev\nok\nERROR: Job failed: exit code 1'), 'Could not reach pub.dev')

    def test_else_the_scripts_last_line(self):
        self.assertEqual(self.line('section_start:2:step_script\r\x1b[0K$ make\nbuilt 3 of 4\nsection_end:2:step_script\r\x1b[0K\nERROR: Job failed: exit code 2'), 'built 3 of 4')

    def test_runner_sections_and_job_failed_never_count(self):
        self.assertIsNone(self.line('section_start:1:get_sources\r\x1b[0Kfatal: no\nsection_end:1:get_sources\r\x1b[0K\nERROR: Job failed: exit code 1'))


class CancelingTest(unittest.TestCase):
    def test_a_stage_whose_job_is_cancelling_isnt_done(self):
        # Review of phase 9, server 7.
        self.assertEqual(rules.stage_state([{'status': 'canceling', 'allowFailure': False}]), 'canceling')
        self.assertEqual(rules.stage_state([{'status': 'success', 'allowFailure': False}, {'status': 'waiting_for_callback', 'allowFailure': False}]), 'waiting_for_callback')
        stages = [{'status': 'success'}, {'status': 'canceling'}]
        self.assertEqual(rules.progress(stages)['done'], 1)

    def test_not_knowing_whether_a_job_deploys_asks(self):
        self.assertTrue(rules.deploys({'name': 'unit', 'status': 'failed'}, None, None))


if __name__ == '__main__':
    unittest.main()
