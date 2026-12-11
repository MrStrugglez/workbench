"""A ticket's pipelines as its screen gets them (wb_ci_ticket): the newest in full with which jobs deploy, how far it is and how long
it has left, why it failed from its test report or its log, and why an earlier one failed asked for once."""

import time
import unittest
from datetime import datetime, timezone
from unittest import mock

import wb_ci_gitlab as ci
import wb_pipelines


def iso(seconds_ago):
    return datetime.fromtimestamp(time.time() - seconds_ago, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def job(id_, name, stage, status='success', **more):
    return {'id': id_, 'name': name, 'stage': stage, 'status': status, 'allowFailure': False, 'bridge': False, 'duration': 60, **more}


def detail(status, jobs, started=600):
    stages = {}
    for each in jobs:
        stages.setdefault(each['stage'], []).append(each)
    return {'pipeline': {'id': 9, 'status': status, 'ref': 'b', 'startedAt': iso(started), 'source': 'push'},
            'stages': [{'name': name, 'status': ci.stage_status(found), 'jobs': found} for name, found in stages.items()]}


ROWS = [{'id': 9, 'status': 'running', 'at': iso(600), 'sha': 'a', 'mr': None, 'source': 'push'},
        {'id': 8, 'status': 'success', 'duration': 1000, 'at': iso(9000), 'sha': 'b', 'mr': None, 'source': 'web'},
        {'id': 7, 'status': 'success', 'duration': 1200, 'at': iso(9900), 'sha': 'c', 'mr': 177, 'source': 'merge_request_event'}]
LOG = 'section_start:1:step_script\r\x1b[0K$ flutter build\nError: env.staging has no URL\nsection_end:1:step_script\r\x1b[0K\nERROR: Job failed: exit code 1\n'


class TicketTest(unittest.TestCase):
    def setUp(self):
        self.patches = [mock.patch.object(wb_pipelines, 'loaded_tickets', return_value=[]), mock.patch.object(ci, 'failing_tests', return_value={}),
                        mock.patch.object(ci, 'trace', return_value=LOG),
                        mock.patch.object(wb_pipelines, 'my_username', return_value='me')]
        for patch in self.patches:
            patch.start()
        self.pipelines = wb_pipelines.Pipelines(mock.Mock(data='/nonexistent'))

    def tearDown(self):
        for patch in self.patches:
            patch.stop()

    def branch(self, found, rows=ROWS, deploying=({'deploy-staging': 'staging'}, set()), base=()):
        with mock.patch.object(ci, 'rows', return_value=[dict(row) for row in rows]), mock.patch.object(ci, 'pipeline', return_value=found), \
                mock.patch.object(ci, 'deploying', return_value=deploying) as asked, mock.patch.object(ci, 'passed_on', return_value=list(base)) as based, \
                mock.patch.object(ci, 'has_any', return_value=False):
            answer = self.pipelines.branch({'project': 'group/app', 'ref': 'b', 'mr': '177', 'target': 'develop'})
        return answer, asked, based

    def test_the_newest_in_full_with_progress_time_left_and_deploys(self):
        running = detail('running', [job(1, 'analyze', 'check'), job(2, 'unit', 'test'), job(3, 'macos', 'build', 'running'), job(4, 'deploy-staging', 'deploy', 'created')])
        answer, _, based = self.branch(running)
        facts = answer['shown']['facts']
        self.assertEqual((answer['newest'], facts['progress']), (9, {'done': 2, 'total': 4}))
        self.assertTrue(400 <= facts['left'] <= 500, facts['left'])
        based.assert_not_called()
        deploys = {each['name']: each['deploys'] for stage in answer['shown']['stages'] for each in stage['jobs']}
        self.assertEqual(deploys, {'analyze': False, 'unit': False, 'macos': False, 'deploy-staging': True})
        self.assertEqual([row['who'] for row in answer['runs']], ['pushed it', 'started it', 'merge request'])

    def test_the_bases_runs_when_the_branch_has_fewer_than_two_passed(self):
        rows = [ROWS[0], {**ROWS[1], 'status': 'failed'}]
        answer, _, based = self.branch(detail('running', [job(3, 'macos', 'build', 'running')], started=60), rows=rows,
                                       base=[{'status': 'success', 'duration': 600}, {'status': 'success', 'duration': 700}])
        based.assert_called_once_with('group/app', 'develop')
        self.assertTrue(500 <= answer['shown']['facts']['left'] <= 600)

    def test_a_failed_job_says_why_from_its_log(self):
        failed = detail('failed', [job(1, 'analyze', 'check'), job(3, 'macos', 'build', 'failed')])
        answer, _, _ = self.branch(failed, rows=[{**ROWS[0], 'status': 'failed'}])
        self.assertEqual(answer['shown']['facts']['failed'], [{'id': 3, 'name': 'macos', 'stage': 'build', 'duration': 60, 'why': 'Error: env.staging has no URL'}])
        self.assertIsNone(answer['shown']['facts']['left'])

    def test_which_jobs_deploy_is_asked_once_per_pipeline(self):
        running = detail('running', [job(3, 'macos', 'build', 'running')])
        _, first, _ = self.branch(running)
        _, again, _ = self.branch(running)
        self.assertEqual((first.call_count, again.call_count), (1, 0))

    def test_why_an_earlier_one_failed_is_asked_for_once(self):
        failed = detail('failed', [job(3, 'macos', 'build', 'failed')])
        with mock.patch.object(ci, 'pipeline', return_value=failed) as asked:
            first = self.pipelines.why({'project': 'group/app', 'id': '9'})
            self.pipelines.pipelines.items.clear()
            again = self.pipelines.why({'project': 'group/app', 'id': '9'})
        self.assertEqual((first, again, asked.call_count), ({'why': 'Error: env.staging has no URL', 'job': 'macos'},) * 2 + (1,))

    def test_a_finished_pipeline_is_asked_again_after_a_minute(self):
        with mock.patch.object(ci, 'pipeline', return_value=detail('success', [job(1, 'a', 'check')])) as asked:
            self.pipelines.one({'project': 'group/app', 'id': '9'})
            for key, (at, value) in list(self.pipelines.pipelines.items.items()):
                self.pipelines.pipelines.items[key] = (at - 61, value)
            self.pipelines.one({'project': 'group/app', 'id': '9'})
        self.assertEqual(asked.call_count, 2)


class DeployKnownTest(TicketTest):
    """Review of phase 9, server 4, 5 and 6 (page 6): which jobs deploy is looked for among the deployments since the pipeline
    was made, never kept when GitLab couldn't say (and then every job asks), and nothing of a project is trusted after a write."""

    def test_an_older_pipelines_deployments_are_found_past_the_newest_hundred(self):
        asked = []

        def pages(path, max_pages=20):
            asked.append(path)
            return [{'deployable': {'name': 'deploy-staging', 'pipeline': {'id': 9}}, 'environment': {'name': 'staging'}}]
        with mock.patch.object(ci.wb_gitlab, 'api_pages', side_effect=pages), \
                mock.patch.object(ci.wb_gitlab, 'graphql', return_value={'project': {'pipeline': {'jobs': {'nodes': []}}}}):
            found = ci.deploying('group/app', 9, '2026-12-01T10:00:00Z')
        self.assertEqual(found, ({'deploy-staging': 'staging'}, set()))
        self.assertIn('updated_after=2026-12-01T09%3A59%3A00Z', asked[0])
        self.assertIn('order_by=updated_at', asked[0])

    def test_when_gitlab_cant_say_every_job_asks_and_its_asked_again(self):
        running = detail('failed', [job(1, 'unit', 'test', 'failed'), job(2, 'deploy-staging', 'deploy', 'success')])
        with mock.patch.object(ci.wb_gitlab, 'api_pages', return_value=[]), mock.patch.object(ci.wb_gitlab, 'graphql', return_value={}):
            self.assertRaises(ci.wb_gitlab.GitLabError, ci.deploying, 'group/app', 9)
        with mock.patch.object(ci, 'rows', return_value=[dict(row) for row in ROWS]), mock.patch.object(ci, 'pipeline', return_value=running), \
                mock.patch.object(ci, 'deploying', side_effect=ci.wb_gitlab.GitLabError('down')) as asked, \
                mock.patch.object(ci, 'passed_on', return_value=[]), mock.patch.object(ci, 'has_any', return_value=False):
            first = self.pipelines.branch({'project': 'group/app', 'ref': 'b', 'mr': '177'})
            self.pipelines.pipelines.forget(lambda key: True)
            self.pipelines.branch({'project': 'group/app', 'ref': 'b', 'mr': '177'})
        self.assertEqual([j['deploys'] for s in first['shown']['stages'] for j in s['jobs']], [True, True])
        self.assertEqual(asked.call_count, 2)

    def test_a_write_forgets_the_projects_jobs(self):
        failed = {'id': 11, 'name': 'unit', 'stage': 'test', 'status': 'failed', 'pipelineId': 9, 'artifacts': [], 'allowFailure': False}
        with mock.patch.object(ci, 'job', side_effect=[failed, dict(failed, status='pending')]) as asked, \
                mock.patch.object(ci, 'failed_tests', return_value=[]), mock.patch.object(ci, 'act'), \
                mock.patch.object(ci, 'deploying', return_value=({}, set())), mock.patch.object(ci, 'pipeline', return_value=detail('failed', [failed])):
            self.pipelines.job({'project': 'group/app', 'id': '11'})
            self.pipelines.act({'project': 'group/app', 'kind': 'pipeline', 'id': '9', 'action': 'retry'})
            again = self.pipelines.job({'project': 'group/app', 'id': '11'})
        self.assertEqual((asked.call_count, again['job']['status']), (2, 'pending'))


if __name__ == '__main__':
    unittest.main()
