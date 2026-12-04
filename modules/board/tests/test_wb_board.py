"""The Board's server side: moving a ticket (a column that went away is refused, closing leaves the note), the
projects it shows, and each card's age in its column from the ticket's label events."""

import unittest
from types import SimpleNamespace
from unittest import mock

import wb_board
import wb_board_ages
from wb_shared import Conflict

BOARD = {'columns': [{'name': 'Doing'}, {'name': 'Review'}]}


class FakeApp:
    def __init__(self, clones):
        self.repos = SimpleNamespace(by_project=lambda: clones)

    def service(self, name):
        return self.repos if name == 'repos' else None


class MoveTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch('wb_board.wb_gitlab')
        self.gitlab = patcher.start()
        self.gitlab.board.return_value = BOARD
        self.addCleanup(patcher.stop)

    def test_moves_to_a_column_with_the_boards_column_names(self):
        self.assertEqual(wb_board.move({'projectId': '101', 'iid': '7', 'column': 'Review'}), {'ok': True})
        self.gitlab.move_ticket.assert_called_once_with(101, 7, 'Review', ['Doing', 'Review'])
        self.gitlab.comment_on_ticket.assert_not_called()

    def test_a_column_no_longer_on_the_board_is_refused(self):
        with self.assertRaises(Conflict):
            wb_board.move({'projectId': 101, 'iid': 7, 'column': 'Gone'})
        self.gitlab.move_ticket.assert_not_called()

    def test_closing_leaves_the_note_as_a_comment(self):
        wb_board.move({'projectId': 101, 'iid': 7, 'column': 'closed', 'note': '  Fixed in !3 '})
        self.gitlab.move_ticket.assert_called_once_with(101, 7, 'closed', ['Doing', 'Review'])
        self.gitlab.comment_on_ticket.assert_called_once_with(101, 7, 'Fixed in !3')


class ProjectsTest(unittest.TestCase):
    def test_projects_with_your_tickets_and_clones_that_exist_on_gitlab(self):
        app = FakeApp({'group/app': '/x/app', 'group/gone': '/x/gone', 'Group/Zed': '/x/zed'})
        with mock.patch('wb_board.wb_gitlab.tickets', return_value=[{'project': 'group/app'}, {'project': 'other/lib'}]), \
                mock.patch('wb_board.wb_gitlab.projects_that_exist', side_effect=lambda paths: [p for p in paths if p != 'group/gone']) as exist:
            self.assertEqual(wb_board.projects(app), ['group/app', 'Group/Zed', 'other/lib'])
        exist.assert_called_once_with(['Group/Zed', 'group/gone'])

    def test_routes_are_the_ones_its_manifest_lists(self):
        found = set(wb_board.routes(FakeApp({}))) | set(wb_board_ages.routes(FakeApp({})))
        self.assertEqual(found, {'GET /api/boards/projects', 'GET /api/boards/tickets', 'POST /api/board/move',
                                 'POST /api/boards/take', 'GET /api/flow/board'})


def issue(iid, labels, updated='u1', created='2026-11-01T00:00:00Z'):
    return {'project_id': 101, 'iid': iid, 'labels': labels, 'updated_at': updated, 'created_at': created}


def event(at, name, action):
    return {'created_at': at, 'label': {'name': name}, 'action': action}


class AgesTest(unittest.TestCase):
    def setUp(self):
        self.issues = [issue(1, ['Doing']), issue(2, []), issue(3, ['bug'])]
        self.events = {
            1: [event('2026-11-02T00:00:00Z', 'Doing', 'add'), event('2026-11-05T00:00:00Z', 'Doing', 'remove'),
                event('2026-11-09T00:00:00Z', 'Doing', 'add')],
            2: [event('2026-11-03T00:00:00Z', 'Review', 'add'), event('2026-11-04T00:00:00Z', 'Review', 'remove')],
            3: [],
        }
        self.reads = []

        def pages(path, count):
            if path.endswith('resource_label_events'):
                iid = int(path.split('/')[3])
                self.reads.append(iid)
                return self.events[iid]
            return self.issues

        for name, value in {'board': mock.Mock(return_value=BOARD), 'api_pages': pages,
                            'project_path_id': mock.Mock(return_value=101)}.items():
            patcher = mock.patch(f'wb_board_ages.wb_gitlab.{name}', value)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = mock.patch('wb_board_ages.project_path_id', return_value=101)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.ages = wb_board_ages.BoardAges()
        self.addCleanup(self.ages.pool.shutdown)

    def test_since_when_each_ticket_has_been_in_its_column(self):
        found = {t['iid']: t for t in self.ages.for_project('group/app')['tickets']}
        millis = wb_board_ages._millis
        self.assertEqual(found[1], {'iid': 1, 'column': 'Doing', 'since': millis('2026-11-09T00:00:00Z')})
        self.assertEqual(found[2], {'iid': 2, 'column': 'open', 'since': millis('2026-11-04T00:00:00Z')})
        self.assertEqual(found[3], {'iid': 3, 'column': 'open', 'since': millis('2026-11-01T00:00:00Z')})

    def test_events_are_read_again_only_when_the_ticket_changed(self):
        self.ages.for_project('group/app')
        self.issues[0] = issue(1, ['Doing'], updated='u2')
        self.ages.for_project('group/app')
        self.assertEqual(sorted(self.reads), [1, 1, 2, 3])


if __name__ == '__main__':
    unittest.main()
