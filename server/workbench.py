#!/usr/bin/env python3
"""Workbench: a local app for working through your GitLab tickets with Claude. Tickets, branches, the diff with
line comments, the Claude chat itself, and creating the merge request.

  workbench.py serve <port> <data folder>

Started with Workbench.app (or the workbench script beside it) and stopped with the page's ⏻ button. It runs apart from any editor or
Claude session, so chats keep going whatever else is open. It only answers this computer (127.0.0.1), checks the
Host header against DNS rebinding, and takes changes (POST) only with the X-Workbench header, which another
website's page can't send.

This file starts the server, guards requests, serves the page's files (index.html with the modules that are on put
in) and holds the route table: core's routes below, each feature file's routes(app), and each module's (wb_modules).
The core App is in wb_app.py; shared libraries are in lib/.
"""

import json
import os
import re
import signal
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

SERVER_FOLDER = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [SERVER_FOLDER, os.path.join(SERVER_FOLDER, 'lib')]

import wb_agents_view  # noqa: E402
import wb_app  # noqa: E402
import wb_board  # noqa: E402
import wb_branch  # noqa: E402
import wb_clones  # noqa: E402
import wb_commits  # noqa: E402
import wb_control  # noqa: E402
import wb_dashboard  # noqa: E402
import wb_flow  # noqa: E402
import wb_general  # noqa: E402
import wb_lessons  # noqa: E402
import wb_loose  # noqa: E402
import wb_modules  # noqa: E402
import wb_review_tabs  # noqa: E402
import wb_scopes  # noqa: E402
import wb_ticket_cost  # noqa: E402
import wb_ticket_writes  # noqa: E402
import wb_tickets  # noqa: E402
import wb_worktree_actions  # noqa: E402
from wb_chats import PERMISSION_MODES  # noqa: E402
from wb_git import GitError  # noqa: E402
from wb_gitlab import GitLabError  # noqa: E402
import wb_setup  # noqa: E402
from wb_shared import Conflict, NotFound, Raw  # noqa: E402

VERSION = 3
# Features not yet moved into modules/. Each has routes(app), returning {'GET /api/x': handler(query), 'POST /api/y':
# handler(body)}, and may have fills(app), returning {'slot name': function} (wb_slots), as a module's files do. A path
# ending in * is a prefix; its handler finds the rest of the path in query['*'].
FEATURES = (wb_general, wb_worktree_actions, wb_tickets, wb_commits, wb_ticket_writes, wb_review_tabs,
            wb_board, wb_dashboard, wb_agents_view, wb_branch, wb_lessons, wb_loose, wb_flow,
            wb_ticket_cost, wb_control)
WEB_FOLDER = os.path.join(os.path.dirname(SERVER_FOLDER), 'web')
STATIC_TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
                '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
                '.webmanifest': 'application/manifest+json'}
MODULE_FILE = re.compile(r'^/m/([a-z][a-z0-9-]*)/((?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+)$')


def build_app(data):
    """The core App with the features hung on it that others reach through it, their slot fills, and the modules
    found (loaded with the route table)."""
    app = wb_app.App(data)
    app.repos = wb_clones.Clones(app)
    app.general = wb_general.General(app)
    app.worktrees = wb_worktree_actions.Worktrees(app)
    app.tickets = wb_tickets.Tickets(app)
    app.review = wb_review_tabs.Review(app)
    for feature in FEATURES:
        for slot, function in (feature.fills(app) if hasattr(feature, 'fills') else {}).items():
            app.slots.fill(slot, function, feature.__name__)
    app.modules = wb_modules.Modules(app, off=modules_off(app.config()), data=data)
    return app


def modules_off(config):
    off = config.get('modulesOff')
    return [name for name in off if isinstance(name, str)] if isinstance(off, list) else []


class Server(ThreadingHTTPServer):
    # A page asks for every script and style at once (more with each module); 5, the default, can turn some away.
    request_queue_size = 64


class Stream:
    """A route's answer that is a chat's events, sent as they come until the page goes away."""

    def __init__(self, chat, after):
        self.chat, self.after = chat, after


def core_routes(app, holder):
    def set_mode(body):
        if body.get('mode') not in PERMISSION_MODES:
            raise Conflict('Unknown mode.')
        app.chat(body.get('chatId')).set_mode(body['mode'])
        return {'ok': True}

    def stop_chat(body):
        app.chat(body.get('chatId')).interrupt()
        return {'ok': True}

    def chat_file(query):
        found = app.chat_file(query.get('id'), query.get('path') or '')
        if found is None:
            raise NotFound("That file isn't in a repo Workbench knows or in this chat's log.")
        return Raw(*found)

    def switch_module(body):
        config = app.config()
        try:
            config['modulesOff'] = app.modules.switch(body.get('name'), bool(body.get('on')), modules_off(config))
        except LookupError as error:
            raise NotFound(str(error))
        app.write_config(config)
        return app.modules.describe(config['modulesOff'])

    def pick_folder(body):
        try:
            return {'path': wb_setup.pick_folder(body.get('prompt'))}
        except OSError as error:
            raise Conflict(str(error))

    def trash_module_data(body):
        try:
            return app.modules.trash(body.get('module'), body.get('path'))
        except LookupError as error:
            raise NotFound(str(error))
        except OSError as error:
            raise Conflict(f"Couldn't move it to the Trash: {error}")

    def shut_down(body, restart):
        if app.chats.any_running() and not body.get('force'):
            raise Conflict('Claude is working in a chat. Restarting stops it; it can carry on afterwards.' if restart
                           else 'Claude is working in a chat. Stopping Workbench stops it too.')
        if restart:
            holder['restart'] = True
        threading.Timer(0.5, holder['server'].shutdown).start()
        return {'ok': True}

    return {
        'GET /api/version': lambda query: {'version': VERSION, 'runningChats': app.chats.any_running()},
        'GET /api/chats': lambda query: app.chats.all_summaries(),
        'GET /api/chat/events': lambda query: Stream(app.chat(query.get('chat')), int(query.get('after') or 0)),
        'GET /api/chat/scope': lambda query: wb_scopes.describe(app.chat(query.get('chat')).meta, app.scope_edits()),
        'GET /api/chat/file': chat_file,
        'GET /api/waiting': lambda query: app.waiting(),
        'GET /api/images/*': lambda query: Raw(*app.image(query['*'])),
        'GET /api/scopes': lambda query: app.scopes(),
        'GET /api/workbench': lambda query: app.workbench_info(),
        'GET /api/workbench/log': lambda query: {'log': wb_control.log_tail(app.data, min(1000, int(query.get('lines') or 200)))},
        'GET /api/modules': lambda query: app.modules.describe(modules_off(app.config())),
        'GET /api/config': lambda query: app.settings(),
        'POST /api/config': app.save_settings,
        'POST /api/reveal': app.reveal,
        'POST /api/pick-folder': pick_folder,
        'POST /api/images': app.save_image,
        'POST /api/chat/send': app.send,
        'POST /api/chat/answer': app.answer,
        'POST /api/chat/stop': stop_chat,
        'POST /api/chat/mode': set_mode,
        'POST /api/scopes/save': app.save_scope_text,
        'POST /api/scopes/redraft': app.redraft_scope_text,
        'POST /api/workbench/chat': app.workbench_chat,
        'POST /api/workbench/rebuild': lambda body: wb_control.rebuild_app(),
        'POST /api/modules/switch': switch_module,
        'POST /api/modules/trash': trash_module_data,
        'POST /api/workbench/restart': lambda body: shut_down(body, True),
        'POST /api/quit': lambda body: shut_down(body, False),
    }


def route_table(app, holder):
    """Core's routes, every feature's, then every module's as they're loaded. A route claimed twice by core or a
    feature is a bug, so it stops start-up; a module claiming a taken route fails on its own (wb_modules)."""
    table = core_routes(app, holder)
    for feature in FEATURES:
        for route, handler in feature.routes(app).items():
            if route in table:
                raise SystemExit(f'{route} is claimed twice (again by {feature.__name__}).')
            table[route] = handler
    app.modules.load(table)
    app.collect_scopes()
    return table


def find_route(table, method, path, values):
    """The handler for a request, with a prefix route's rest of the path put in values['*'], or None."""
    handler = table.get(f'{method} {path}')
    if handler:
        return handler, values
    for route, handler in table.items():
        prefix = route[len(method) + 1:-1]
        if route.endswith('*') and route.startswith(f'{method} ') and path.startswith(prefix):
            return handler, {**values, '*': path[len(prefix):]}
    return None


# HTTP

def make_handler(app, port, holder):
    allowed_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
    allowed_origins = {f'http://{host}' for host in allowed_hosts}
    table = route_table(app, holder)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *args):
            pass

        def _allowed(self, needs_header):
            if self.headers.get('Host') not in allowed_hosts:
                return False
            origin = self.headers.get('Origin')
            if origin and origin not in allowed_origins:
                return False
            return not needs_header or self.headers.get('X-Workbench') == '1'

        def do_GET(self):
            if not self._allowed(False):
                return self.send_json(403, {'error': 'Forbidden'})
            url = urlparse(self.path)
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            self.run(lambda: self.get(url.path, query))

        def do_POST(self):
            if not self._allowed(True):
                return self.send_json(403, {'error': 'Forbidden'})
            length = int(self.headers.get('Content-Length') or 0)
            try:
                body = json.loads(self.rfile.read(length) or b'{}')
            except ValueError:
                return self.send_json(400, {'error': 'Bad JSON'})
            self.run(lambda: self.answer('POST', urlparse(self.path).path, body))

        def run(self, action):
            try:
                result = action()
                if isinstance(result, Raw):
                    self.send(200, result.body, result.content_type)
                elif isinstance(result, Stream):
                    self.stream_events(result.chat, result.after)
                elif result is not None:
                    self.send_json(200, result)
            except NotFound as error:
                self.send_json(404, {'error': str(error)})
            except Conflict as error:
                self.send_json(409, {'error': str(error), 'details': error.details})
            except GitLabError as error:
                self.send_json(503, {'error': str(error), 'kind': error.kind, 'command': error.command})
            except (GitError, ValueError, KeyError) as error:
                self.send_json(500, {'error': str(error) or error.__class__.__name__})
            except (BrokenPipeError, ConnectionResetError):
                pass

        def get(self, path, query):
            if path == '/' or (path.count('/') == 1 and os.path.splitext(path)[1] in STATIC_TYPES):
                return self.static('index.html' if path == '/' else path[1:])
            module_file = MODULE_FILE.match(path)
            if module_file and os.path.splitext(path)[1] in STATIC_TYPES:
                return self.module_file(*module_file.groups())
            return self.answer('GET', path, query)

        def answer(self, method, path, values):
            found = find_route(table, method, path, values)
            if not found:
                raise NotFound('Not found')
            handler, values = found
            return handler(values)

        def static(self, name):
            path = os.path.realpath(os.path.join(WEB_FOLDER, name))
            folder = os.path.realpath(WEB_FOLDER)
            if os.path.commonpath([path, folder]) != folder or not os.path.isfile(path):
                raise NotFound('Not found')
            with open(path, 'rb') as file:
                body = file.read()
            if name == 'index.html':
                body = app.modules.page(body.decode('utf-8')).encode('utf-8')
            self.send(200, body, STATIC_TYPES[os.path.splitext(name)[1]])

        def module_file(self, name, rest):
            path = app.modules.file(name, rest)
            if not path:
                raise NotFound('Not found')
            with open(path, 'rb') as file:
                self.send(200, file.read(), STATIC_TYPES[os.path.splitext(path)[1]])

        def stream_events(self, chat, after):
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Connection', 'close')
            self.end_headers()
            self.close_connection = True
            seq, live_version = after, None
            try:
                while True:
                    events, live, version = chat.events_after(seq, live_version, 15)
                    for event in events:
                        self.wfile.write(f'data: {json.dumps(event)}\n\n'.encode('utf-8'))
                    if events:
                        seq = events[-1]['seq']
                    if version != live_version:
                        self.wfile.write(f'event: live\ndata: {json.dumps(live)}\n\n'.encode('utf-8'))
                    elif not events:
                        self.wfile.write(b': ping\n\n')
                    live_version = version
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                return None

        def send_json(self, status, value):
            self.send(status, json.dumps(value).encode('utf-8'), 'application/json')

        def send(self, status, body, content_type):
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            if content_type == 'application/octet-stream':
                self.send_header('Content-Disposition', 'attachment')
            self.end_headers()
            self.wfile.write(body)

    return Handler


def serve(port, data):
    os.makedirs(data, exist_ok=True)
    app = build_app(data)
    holder = {}
    try:
        server = Server(('127.0.0.1', port), make_handler(app, port, holder))
    except OSError as error:
        raise SystemExit(f'Port {port} is taken: {error}')
    server.daemon_threads = True
    holder['server'] = server

    def stop(*_):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    try:
        server.serve_forever()
    finally:
        app.modules.stop()
        app.chats.close_all()
        server.server_close()
    # A restart from the control centre runs the server's code again in this same process (same pid), so the
    # workbench script and the app still find it.
    if holder.get('restart'):
        os.execv(sys.executable, [sys.executable, '-I', os.path.abspath(__file__), 'serve', str(port), data])


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'serve':
        serve(int(sys.argv[2]), os.path.expanduser(sys.argv[3]))
    else:
        raise SystemExit(__doc__)
