"""Pipelines: a list from GraphQL, default-branch health and since when it's red, variables and running a pipeline,
watching (a push watches the pipeline it starts, each ended one told once), jobs grouped into stages in the order they run, a parallel job's failing tests, a
log handed out bit by bit and read plainly (no colours, sections or runner timestamps, split lines joined), what
Claude is told, which ticket a pipeline is yours by, and Ask Claude going to the ticket's chat or back for a general one."""

import os
import tempfile
import time
import unittest
from unittest import mock

import wb_ci_ask
import wb_ci_watch
import wb_ci_gitlab as ci
import wb_ci_log
import wb_pipelines

NODE = {'id': 'gid://gitlab/Ci::Pipeline/84739', 'iid': '138', 'status': 'FAILED', 'ref': 'refs/merge-requests/14/head',
        'sha': '984f31c99ef4f0a86e6429172c7aa7321ff084d1', 'duration': 33, 'createdAt': '2026-12-07T16:05:41Z',
        'source': 'merge_request_event', 'user': {'username': 'me', 'name': 'Me'}, 'commit': {'title': 'Log to files'},
        'stages': {'nodes': [{'name': 'build', 'status': 'success'}, {'name': 'test', 'status': 'failed'}]}}


def job(id_, name, stage, status='success', allow=False):
    return {'id': id_, 'name': name, 'stage': stage, 'status': status, 'allow_failure': allow}


TICKET = {'projectId': 682, 'iid': 13, 'project': 'group/api', 'title': 'Log to files',
          'mergeRequests': [{'iid': 14, 'state': 'opened', 'sourceBranch': '13-log-to-files', 'pipeline': 'failed'}]}

LOG = ('2026-11-19T07:04:19.687275Z 00O section_start:1795071859:step_script\r\x1b[0K\n'
       '2026-11-19T07:04:19.687282Z 00O+\x1b[0K\x1b[36;1mExecuting step\x1b[0;m\n'
       '2026-11-19T07:04:21.241046Z 01E Cloning into \'x\'...\n'
       '2026-11-19T07:04:21.241046Z 01E fatal: unable to \x1b[31maccess\x1b[0m\n'
       '2026-11-19T07:04:21.241046Z 01O progress 10%\rprogress 100%\n'
       '2026-11-19T07:04:22.460679Z 00O section_end:1795071862:step_script\r\x1b[0K\n'
       'ERROR: Job failed: exit status 128\n')


class ListTest(unittest.TestCase):
    def test_a_graphql_pipeline_becomes_a_list_item(self):
        item = ci.list_item(NODE, 'group/api')
        self.assertEqual((item['id'], item['status'], item['mr'], item['sha'], item['title']), (84739, 'failed', 14, '984f31c9', 'Log to files'))
        self.assertEqual([s['status'] for s in item['stages']], ['success', 'failed'])

    def test_one_request_asks_for_every_project(self):
        with mock.patch.object(ci.wb_gitlab, 'graphql', return_value={'p1': {'pipelines': {'nodes': [NODE]}}}) as asked:
            found = ci.latest(['group/web', 'group/api'], 'me')
        self.assertEqual(asked.call_count, 1)
        self.assertIn('username: "me"', asked.call_args[0][0])
        self.assertEqual((found['group/web'], [p['id'] for p in found['group/api']]), ([], [84739]))

    def test_bad_projects_and_ids_are_refused(self):
        for bad in ('', 'one', '../x', 'a/b c'):
            with self.assertRaises(ValueError):
                ci.project_path(bad)
        with self.assertRaises(ValueError):
            ci.number('1; rm')
        with self.assertRaises(ValueError):
            ci.act('group/api', 'job', 1, 'erase')


class StagesTest(unittest.TestCase):
    def test_stages_come_in_the_order_their_jobs_were_made(self):
        found = ci.stages([job(5, 'deploy', 'deploy', 'manual'), job(1, 'compile', 'build'), job(3, 'unit', 'test', 'failed'),
                           job(2, 'lint', 'test')])
        self.assertEqual([s['name'] for s in found], ['build', 'test', 'deploy'])
        self.assertEqual([j['name'] for j in found[1]['jobs']], ['lint', 'unit'])
        self.assertEqual([s['status'] for s in found], ['success', 'failed', 'manual'])

    def test_a_retried_job_keeps_its_stage_in_place(self):
        # Review of phase 9, page 8: GitLab gives a retry a new, higher id; the old try comes too (include_retried).
        found = ci.stages([job(1, 'compile', 'build', 'failed'), job(2, 'unit', 'test'), job(3, 'store', 'deploy', 'skipped'),
                           job(9, 'compile', 'build', 'running')])
        self.assertEqual([s['name'] for s in found], ['build', 'test', 'deploy'])
        self.assertEqual([(j['id'], j['status']) for j in found[0]['jobs']], [(9, 'running')])

    def test_a_job_allowed_to_fail_doesnt_fail_its_stage(self):
        self.assertEqual(ci.stages([job(1, 'audit', 'test', 'failed', allow=True), job(2, 'unit', 'test')])[0]['status'], 'success')


class TestsTest(unittest.TestCase):
    def test_a_parallel_jobs_failing_tests_come_from_its_suite(self):
        report = {'test_suites': [
            {'name': 'rspec', 'test_cases': [{'status': 'failed', 'name': 'rejects empty', 'classname': 'Login', 'system_output': 'expected 400'},
                                             {'status': 'success', 'name': 'ok'}]},
            {'name': 'jest', 'test_cases': [{'status': 'failed', 'name': 'other'}]}]}
        found = ci.tests_for(report, 'rspec 2/3')
        self.assertEqual([(t['classname'], t['name'], t['message']) for t in found], [('Login', 'rejects empty', 'expected 400')])


class LogTest(unittest.TestCase):
    def test_plain_lines_drop_marks_colours_and_stamps_and_join_split_lines(self):
        self.assertEqual(wb_ci_log.plain_lines(LOG)[:5],
                         ['Executing step', "Cloning into 'x'...", 'fatal: unable to access', 'progress 100%', ''])

    def test_an_excerpt_is_around_the_line_the_page_showed(self):
        self.assertTrue(wb_ci_log.excerpt(LOG, 'fatal: unable to access', before=1, after=0).startswith("Cloning into 'x'"))
        self.assertTrue(wb_ci_log.excerpt(LOG, 'no such line').endswith('exit status 128'))

    def test_the_page_gets_only_what_it_hasnt_shown(self):
        fetched = []
        logs = wb_ci_log.Logs(lambda path, job_id: fetched.append(job_id) or 'one\ntwo\n')
        first = logs.since('g/p', 1, 0, done=True)
        self.assertEqual((first['text'], first['next'], first['reset']), ('one\ntwo\n', 8, True))
        self.assertEqual(logs.since('g/p', 1, 4, done=True)['text'], 'two\n')
        self.assertEqual(fetched, [1])

    def test_a_long_logs_first_answer_is_its_end_from_a_line_start(self):
        logs = wb_ci_log.Logs(lambda path, job_id: 'x' * 10 + '\n' + 'y' * 10)
        with mock.patch.object(wb_ci_log, 'FIRST_SEND', 15):
            part = logs.since('g/p', 1, 0, done=False)
        self.assertEqual((part['text'], part['cut']), ('y' * 10, True))


class AskTest(unittest.TestCase):
    JOB = {'id': 9, 'name': 'unit', 'stage': 'test', 'ref': '13-log', 'pipelineId': 84739, 'webUrl': 'https://x/-/jobs/9',
           'failureReason': 'script_failure'}

    def test_a_failing_test_is_named_with_its_output(self):
        text = wb_ci_ask.message(self.JOB, 'group/api', 'test', {'classname': 'Login', 'name': 'rejects', 'message': 'expected 400'})
        self.assertIn('Failing test: Login › rejects', text)
        self.assertIn('expected 400', text)
        self.assertIn('glab ci trace 9 -R group/api', text)

    def test_a_runner_failure_says_so(self):
        text = wb_ci_ask.message({**self.JOB, 'failureReason': 'runner_system_failure'}, 'group/api', 'job', log='boom')
        self.assertIn('GitLab says: runner system failure', text)
        self.assertIn('The end of its log', text)


class AppStub:
    def __init__(self, tickets):
        self.found = tickets
        self.data = tempfile.mkdtemp()

    def service(self, name):
        return self.found if name == 'tickets' else None


class TicketsStub:
    def __init__(self, folder='/tmp/wt'):
        self.folder, self.sent = folder, []

    def require_repo(self, project_id, iid):
        return {'key': f'{project_id}-{iid}', 'folder': self.folder}

    def ticket(self, project_id, iid):
        return TICKET

    def ticket_chat(self, ticket, workspace, chat_id):
        stub = mock.Mock(id='c1', meta={'ticket': workspace['key']})
        stub.send.side_effect = self.sent.append
        return stub


class RoutingTest(unittest.TestCase):
    def test_a_pipeline_is_a_tickets_by_its_branch_or_its_mr(self):
        self.assertEqual(wb_pipelines.ticket_of([TICKET], 'group/api', '13-log-to-files'), '682-13')
        self.assertEqual(wb_pipelines.ticket_of([TICKET], 'group/api', 'refs/merge-requests/14/head'), '682-13')
        self.assertEqual(wb_pipelines.ticket_of([TICKET], 'group/api', '13-other-start'), '682-13')
        self.assertIsNone(wb_pipelines.ticket_of([TICKET], 'group/web', '13-log-to-files'))
        self.assertIsNone(wb_pipelines.ticket_of([TICKET], 'group/api', 'main'))

    def ask(self, tickets, ref):
        pipelines = wb_pipelines.Pipelines(AppStub(tickets))
        found = {**AskTest.JOB, 'ref': ref, 'status': 'failed', 'artifacts': []}
        with mock.patch.object(wb_pipelines, 'loaded_tickets', return_value=[TICKET]), \
                mock.patch.object(ci, 'job', return_value=found), mock.patch.object(ci, 'trace', return_value=LOG):
            pipelines.logs.fetch = ci.trace
            return pipelines.ask({'project': 'group/api', 'id': '9', 'what': 'error', 'line': 'fatal: unable to access'})

    def test_ask_goes_to_the_tickets_chat(self):
        tickets = TicketsStub()
        self.assertEqual(self.ask(tickets, '13-log-to-files'), {'chatId': 'c1', 'key': '682-13'})
        self.assertIn('fatal: unable to access', tickets.sent[0])

    def test_without_a_ticket_or_the_tickets_module_the_words_come_back(self):
        self.assertIn('text', self.ask(TicketsStub(), 'main'))
        self.assertIn('text', self.ask(None, '13-log-to-files'))

    def test_a_ticket_not_checked_out_anywhere_is_refused(self):
        with self.assertRaises(wb_pipelines.Conflict):
            self.ask(TicketsStub(folder=None), '13-log-to-files')

    def test_the_badge_counts_open_mrs_whose_pipeline_failed(self):
        merged = {**TICKET, 'iid': 14, 'mergeRequests': [{'iid': 15, 'state': 'merged', 'sourceBranch': 'x', 'pipeline': 'failed'}]}
        with mock.patch.object(wb_pipelines, 'loaded_tickets', return_value=[TICKET, merged]):
            self.assertEqual(wb_pipelines.Pipelines(AppStub(None)).failed({})['count'], 1)


class KeptTest(unittest.TestCase):
    """Something that's over is asked of GitLab once; something still running, each time; an action forgets it."""

    def setUp(self):
        self.pipelines = wb_pipelines.Pipelines(AppStub(None))
        self.patches = [mock.patch.object(wb_pipelines, 'loaded_tickets', return_value=[]),
                        mock.patch.object(ci, 'failing_tests', return_value={}), mock.patch.object(ci, 'deploying', return_value=({}, set())),
                        mock.patch.object(wb_pipelines, 'my_username', return_value='me')]
        for patch in self.patches:
            patch.start()

    def tearDown(self):
        for patch in self.patches:
            patch.stop()

    def detail(self, status):
        return {'pipeline': {'id': 5, 'status': status, 'ref': 'main'}, 'stages': []}

    def test_a_finished_pipeline_is_asked_for_once(self):
        with mock.patch.object(ci, 'pipeline', return_value=self.detail('failed')) as asked:
            first = self.pipelines.one({'project': 'group/api', 'id': '5'})
            first['stages'].append('changed by the caller')
            again = self.pipelines.one({'project': 'group/api', 'id': '5'})
        self.assertEqual(asked.call_count, 1)
        self.assertEqual(again['stages'], [])

    def test_a_running_pipeline_is_asked_for_each_time(self):
        with mock.patch.object(ci, 'pipeline', return_value=self.detail('running')) as asked:
            self.pipelines.one({'project': 'group/api', 'id': '5'})
            self.pipelines.one({'project': 'group/api', 'id': '5'})
        self.assertEqual(asked.call_count, 2)

    def test_retrying_forgets_the_pipeline(self):
        with mock.patch.object(ci, 'pipeline', return_value=self.detail('failed')) as asked, mock.patch.object(ci, 'act'):
            self.pipelines.one({'project': 'group/api', 'id': '5'})
            self.pipelines.act({'project': 'group/api', 'kind': 'pipeline', 'id': 5, 'action': 'retry'})
            self.pipelines.one({'project': 'group/api', 'id': '5'})
        self.assertEqual(asked.call_count, 2)

    def test_a_finished_job_is_asked_for_once_until_retried(self):
        job = {**AskTest.JOB, 'status': 'success', 'artifacts': []}
        with mock.patch.object(ci, 'job', return_value=job) as asked, mock.patch.object(ci, 'act'):
            self.pipelines.job({'project': 'group/api', 'id': '9'})
            self.pipelines.job({'project': 'group/api', 'id': '9'})
            self.pipelines.act({'project': 'group/api', 'kind': 'job', 'id': 9, 'action': 'retry'})
            self.pipelines.job({'project': 'group/api', 'id': '9'})
        self.assertEqual(asked.call_count, 2)

    def test_the_branch_shows_the_picked_run(self):
        runs = [{'id': 7, 'status': 'success'}, {'id': 5, 'status': 'failed'}]
        with mock.patch.object(ci, 'rows', return_value=runs), mock.patch.object(ci, 'deploying', return_value=({}, set())), \
                mock.patch.object(ci, 'pipeline', return_value=self.detail('failed')) as asked:
            found = self.pipelines.branch({'project': 'group/api', 'ref': 'main', 'id': '5'})
        asked.assert_called_once_with('group/api', 5)
        self.assertEqual((found['shown']['pipeline']['id'], [r['id'] for r in found['runs']]), (5, [7, 5]))


def run_(status, id_=1, user='Sam'):
    return {'id': id_, 'status': status, 'at': f'2026-12-0{id_}T10:00:00Z', 'user': user, 'sha': f'sha{id_}', 'title': f't{id_}'}


class HealthTest(unittest.TestCase):
    def test_red_since_is_the_first_failure_of_the_streak(self):
        runs = [run_('running', 6), run_('failed', 5), run_('canceled', 4), run_('failed', 3, 'Kim'), run_('success', 2), run_('failed', 1)]
        self.assertEqual(ci.red_since(runs)['id'], 3)
        self.assertEqual(ci.red_since(runs)['user'], 'Kim')

    def test_green_or_unknown_is_not_red(self):
        self.assertIsNone(ci.red_since([run_('failed', 2), run_('success', 3)][::-1]))
        self.assertIsNone(ci.red_since([run_('running', 1)]))
        self.assertIsNone(ci.red_since([]))

    def test_health_asks_for_each_projects_default_branch(self):
        answers = [{'p0': {'repository': {'rootRef': 'develop'}}}, {'p0': {'pipelines': {'nodes': [NODE]}}}]
        ci._roots.clear()
        with mock.patch.object(ci.wb_gitlab, 'graphql', side_effect=answers) as asked:
            found = ci.health(['group/api'])
        self.assertIn('ref: "develop"', asked.call_args[0][0])
        self.assertEqual((found[0]['branch'], found[0]['redSince']['id']), ('develop', 84739))


class RunTest(unittest.TestCase):
    def test_variables_drop_empty_rows_and_refuse_bad_names(self):
        self.assertEqual(ci.variables([{'key': 'DEPLOY', 'value': '1'}, {'key': '', 'value': ''}]), [{'key': 'DEPLOY', 'value': '1'}])
        for bad in ('1ST', 'A-B', 'A B'):
            with self.assertRaises(ValueError):
                ci.variables([{'key': bad, 'value': 'x'}])

    def test_a_pipeline_runs_with_its_variables_and_is_watched(self):
        pipelines = wb_pipelines.Pipelines(AppStub(None))
        pipelines.projects = lambda: ['group/api']
        with mock.patch.object(ci.wb_gitlab, 'api_json', return_value={'id': 77, 'ref': 'main', 'status': 'created'}) as sent:
            started = pipelines.run({'project': 'group/api', 'ref': 'main', 'variables': [{'key': 'X', 'value': '1'}]})
        self.assertEqual(sent.call_args[0][1], {'ref': 'main', 'variables': [{'key': 'X', 'value': '1', 'variable_type': 'env_var'}]})
        self.assertEqual((started['id'], pipelines.watches.listed()[0]['id']), (77, 77))
        with self.assertRaises(wb_pipelines.Conflict):
            pipelines.run({'project': 'other/repo', 'ref': 'main'})

    def test_a_manual_job_plays_with_variables(self):
        with mock.patch.object(ci.wb_gitlab, 'api_json') as sent:
            ci.act('group/api', 'job', 5, 'play', [{'key': 'ENV', 'value': 'qa'}])
        self.assertEqual(sent.call_args[0], ('projects/group%2Fapi/jobs/5/play', {'job_variables_attributes': [{'key': 'ENV', 'value': 'qa'}]}))


class WatchTest(unittest.TestCase):
    def setUp(self):
        self.status = {}
        self.newest = {}
        self.watches = wb_ci_watch.Watches(tempfile.mkdtemp(), lambda path, ref: self.newest.get(ref),
                                           lambda path, id_: {'status': self.status.get(id_, 'running')})

    def test_a_push_waits_for_its_pipeline_then_is_told_once_when_it_ends(self):
        self.watches.add('group/api', '13-log', mr=14, title='Pushed 13-log')
        self.assertEqual(self.watches.check()['finished'], [])
        made = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        self.newest['refs/merge-requests/14/head'] = {'id': 90, 'at': made}
        self.newest['13-log'] = {'id': 89, 'at': made}
        self.assertEqual(self.watches.check()['watching'][0]['id'], 90)
        self.status[90] = 'failed'
        self.assertEqual([(w['id'], w['status']) for w in self.watches.check()['finished']], [(90, 'failed')])
        self.assertEqual(self.watches.check(), {'finished': [], 'watching': []})

    def test_a_pipeline_from_before_the_push_isnt_taken_for_it(self):
        self.watches.add('group/api', 'main')
        self.newest['main'] = {'id': 5, 'at': '2026-01-01T00:00:00Z'}
        self.assertIsNone(self.watches.check()['watching'][0]['id'])

    def test_a_pipeline_stopped_at_a_manual_job_counts_as_ended_and_a_deleted_one_is_dropped(self):
        self.watches.add('group/api', 'main', 7)
        self.watches.add('group/api', 'main', 8)
        self.status[7] = 'manual'
        self.watches.status_of = lambda path, id_: ({'status': 'manual'} if id_ == 7 else (_ for _ in ()).throw(ci.wb_gitlab.GitLabError('404 Not Found')))
        found = self.watches.check()
        self.assertEqual(([w['id'] for w in found['finished']], found['watching']), ([7], []))

    def test_a_check_while_one_runs_tells_nothing_twice(self):
        self.watches.add('group/api', 'main', 7)
        self.status[7] = 'success'
        self.watches.checking.acquire()
        self.assertEqual(self.watches.check()['finished'], [])
        self.watches.checking.release()
        self.assertEqual(len(self.watches.check()['finished']), 1)

    def test_unwatching(self):
        self.watches.add('group/api', 'main', 7)
        self.watches.remove('group/api', 7)
        self.assertEqual(self.watches.listed(), [])

    def test_a_push_from_workbench_is_watched(self):
        app = AppStub(None)
        wb_pipelines._made.clear()
        wb_pipelines.fills(app)['ticket.pushed']('group/api', '13-log', 14)
        self.assertEqual([(w['ref'], w['mr']) for w in wb_pipelines.the_pipelines(app).watches.listed()], [('13-log', 14)])
        self.assertTrue(os.path.exists(os.path.join(app.data, 'modules', 'pipelines', 'watched.json')))
        wb_pipelines._made.clear()


class FailingTestsTest(unittest.TestCase):
    def detail(self, *jobs):
        return {'pipeline': {'id': 5}, 'stages': [{'name': 'test', 'jobs': [dict(j, bridge=False) for j in jobs]}]}

    def test_each_failed_jobs_failing_tests_from_one_report(self):
        report = {'test_suites': [{'name': 'unit', 'test_cases': [{'name': 'adds', 'status': 'failed'}, {'name': 'subtracts', 'status': 'success'}]}]}
        with mock.patch.object(ci.wb_gitlab, 'api', return_value=report) as api:
            found = ci.failing_tests('group/api', self.detail({'name': 'unit', 'status': 'failed'}, {'name': 'lint', 'status': 'failed'}))
        self.assertEqual(found, {'unit': ['adds']})
        self.assertEqual(api.call_count, 1)

    def test_no_failed_job_asks_nothing(self):
        with mock.patch.object(ci.wb_gitlab, 'api') as api:
            self.assertEqual(ci.failing_tests('group/api', self.detail({'name': 'unit', 'status': 'success'})), {})
        api.assert_not_called()

if __name__ == '__main__':
    unittest.main()
