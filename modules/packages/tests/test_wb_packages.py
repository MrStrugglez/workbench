"""Packages: versions grouped by package, newest first, with the pipeline that built each; a project whose registry is
off counts as empty; tags newest first; deleting only a version or a tag of a cloned project, by a name GitLab takes."""

import unittest
from unittest import mock

import wb_packages
from wb_gitlab import GitLabError


class Repos:
    def by_project(self):
        return {'group/api': '/x/api', 'group/web': '/x/web'}


class App:
    def service(self, name):
        assert name == 'repos'
        return Repos()


def version(id_, name, number, at, pipeline=None):
    return {'id': id_, 'name': name, 'version': number, 'package_type': 'npm', 'created_at': at, 'project_id': 3,
            'pipeline': pipeline}


class PackagesTest(unittest.TestCase):
    def setUp(self):
        # Your projects are your clones here: no tickets, and GitLab has them all.
        patcher = mock.patch.object(wb_packages.wb_gitlab, 'projects_for_you', side_effect=sorted)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_versions_are_grouped_newest_first_with_their_pipeline(self):
        found = wb_packages.grouped([version(1, '@g/ui', '1.0.0', '2026-12-01'), version(3, '@g/api', '0.1.0', '2026-12-02'),
                                     version(2, '@g/ui', '1.1.0', '2026-12-05', {'id': 40, 'ref': 'main', 'user': {'name': 'Sam'}})])
        self.assertEqual([p['name'] for p in found], ['@g/ui', '@g/api'])
        self.assertEqual([(v['version'], v['pipelineId'], v['by']) for v in found[0]['versions']], [('1.1.0', 40, 'Sam'), ('1.0.0', None, None)])

    def test_a_closed_registry_counts_as_empty(self):
        def api(path):
            if 'group%2Fweb' in path:
                raise GitLabError('403 Forbidden')
            return [{'id': 5, 'path': 'group/api/app', 'location': 'reg/group/api/app', 'tags_count': 2}]
        packages = wb_packages.Packages(App())
        with mock.patch.object(wb_packages.wb_gitlab, 'api', side_effect=api), \
                mock.patch.object(wb_packages.wb_gitlab, 'api_pages', return_value=[]), \
                mock.patch.object(packages, 'projects', return_value=['group/api', 'group/web']):
            api_found, web_found = packages.overview({'project': 'group/api'}), packages.overview({'project': 'group/web'})
            self.assertEqual(packages.overview({})['found'], api_found['found'])
        self.assertEqual(([f['project'] for f in api_found['found']], web_found['found'], web_found['empty']), (['group/api'], [], ['group/web']))

    def test_tags_come_newest_first(self):
        details = {'old': '2026-01-01', 'new': '2026-12-01'}
        with mock.patch.object(wb_packages.wb_gitlab, 'api_pages', return_value=[{'name': 'old'}, {'name': 'new'}]), \
                mock.patch.object(wb_packages.wb_gitlab, 'api', side_effect=lambda path: {'created_at': details[path.rsplit('/', 1)[1]], 'total_size': 10}):
            found = wb_packages.Packages(App()).tags({'project': 'group/api', 'repo': '5'})
        self.assertEqual([t['name'] for t in found['tags']], ['new', 'old'])

    def test_deleting_is_one_version_or_one_tag_of_a_cloned_project(self):
        packages = wb_packages.Packages(App())
        with mock.patch.object(wb_packages.wb_gitlab, 'api') as asked:
            packages.delete({'project': 'group/api', 'kind': 'version', 'id': 9})
            packages.delete({'project': 'group/api', 'kind': 'tag', 'repo': 5, 'tag': 'v1.2'})
        self.assertEqual([c.args[0] for c in asked.call_args_list],
                         ['projects/group%2Fapi/packages/9', 'projects/group%2Fapi/registry/repositories/5/tags/v1.2'])
        self.assertTrue(all(c.kwargs['method'] == 'DELETE' for c in asked.call_args_list))
        with self.assertRaises(wb_packages.Conflict):
            packages.delete({'project': 'other/repo', 'kind': 'version', 'id': 9})
        for bad in ({'kind': 'tag', 'repo': 5, 'tag': '../x'}, {'kind': 'everything'}):
            with self.assertRaises(ValueError):
                packages.delete({'project': 'group/api', **bad})


if __name__ == '__main__':
    unittest.main()
