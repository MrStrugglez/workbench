"""Fixture logs for the wb_agents, wb_trace and wb_usage tests: a small Claude Code session (with a subagent) written
into a temporary ~/.claude/projects-like folder that the modules are pointed at."""

import json
import os
import tempfile
import time
import unittest
from datetime import datetime, timezone
from unittest import mock

from tests.helpers import write_jsonl

import wb_agents
import wb_usage

SESSION = '0a1b2c3d-1111-2222-3333-444455556666'
SUBAGENT = 'abc123def'
# The fixtures below are stamped when this file is imported; each test's clock is wound back to then (see setUp), so a
# test run long after discovery (behind the boot and page tests) still sees them as recent.
STAMPED_AT = time.time()


def stamp(seconds_ago):
    moment = datetime.fromtimestamp(time.time() - seconds_ago, timezone.utc)
    return moment.strftime('%Y-%m-%dT%H:%M:%S.') + f'{moment.microsecond // 1000:03d}Z'


def user(text_or_blocks, seconds_ago, **extra):
    return {'type': 'user', 'timestamp': stamp(seconds_ago), 'cwd': '/work/repo', 'gitBranch': '12-fix',
            'entrypoint': 'sdk-cli', 'message': {'role': 'user', 'content': text_or_blocks}, **extra}


def assistant(blocks, seconds_ago, stop=None, usage=None, message_id='msg_1', model='claude-opus-5'):
    message = {'id': message_id, 'model': model, 'role': 'assistant', 'content': blocks, 'stop_reason': stop}
    if usage:
        message['usage'] = usage
    return {'type': 'assistant', 'timestamp': stamp(seconds_ago), 'cwd': '/work/repo', 'gitBranch': '12-fix',
            'entrypoint': 'sdk-cli', 'message': message}


def tool_use(tool_id, name, **tool_input):
    return {'type': 'tool_use', 'id': tool_id, 'name': name, 'input': tool_input}


def tool_result(tool_id, text='ok', error=False):
    return {'type': 'tool_result', 'tool_use_id': tool_id, 'content': text, 'is_error': error}


# A finished turn: a prompt, a file read, a failing command, a subagent, then the answer.
FINISHED = [
    {'type': 'ai-title', 'aiTitle': 'Fix the login page'},
    user('<system-reminder>not a prompt</system-reminder>', 120, isMeta=True),
    user('Please fix the login page', 100),
    assistant([tool_use('t1', 'Read', file_path='/work/repo/login.js')], 95),
    user([tool_result('t1')], 94),
    assistant([tool_use('t2', 'Bash', command='npm test', description='Run the tests')], 90),
    user([tool_result('t2', 'boom', error=True)], 85),
    assistant([tool_use('t3', 'Agent', description='Look around')], 80),
    user([tool_result('t3')], 60),
    assistant([{'type': 'text', 'text': 'Fixed it.'}], 50, stop='end_turn'),
    {'type': 'cost-state', 'totalCostUSD': 1.25},
]
SUBAGENT_LOG = [
    user('Look around', 79),
    assistant([tool_use('s1', 'Grep', pattern='login')], 75),
    user([tool_result('s1')], 74),
    assistant([{'type': 'text', 'text': 'Found it.'}], 70, stop='end_turn'),
]


class LogsTestCase(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.projects = os.path.join(self.folder.name, 'projects')
        for module in (wb_agents, wb_usage):
            patch = mock.patch.object(module, 'PROJECTS', self.projects)
            patch.start()
            self.addCleanup(patch.stop)
        self.session_log = os.path.join(self.projects, '-work-repo', f'{SESSION}.jsonl')
        real_time, behind = time.time, time.time() - STAMPED_AT
        clock = mock.patch('time.time', lambda: real_time() - behind)
        clock.start()
        self.addCleanup(clock.stop)

    def write_session(self, entries=FINISHED, with_subagent=True):
        write_jsonl(self.session_log, entries)
        if with_subagent:
            folder = os.path.join(self.projects, '-work-repo', SESSION, 'subagents')
            write_jsonl(os.path.join(folder, f'agent-{SUBAGENT}.jsonl'), SUBAGENT_LOG)
            with open(os.path.join(folder, f'agent-{SUBAGENT}.meta.json'), 'w', encoding='utf-8') as file:
                json.dump({'description': 'Look around', 'agentType': 'Explore', 'toolUseId': 't3', 'finished': True}, file)
