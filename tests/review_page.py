"""The made-up project of tests/ticket_page.py with a review under way, for trying the diff: Dart files of real lengths with
long lines, files already reviewed, one that changed after, private and GitLab comments, and #348's merged commits.

    python3 -I tests/review_page.py shot out.png '#t/101/355/since' [1512x945] [probe] [dark: 1 or 0]
    python3 -I tests/review_page.py scroll [files per folder, default 20, about 110 files]    how smoothly the diff scrolls"""

import json
import os
import random
import sys

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

import http.client  # noqa: E402
import subprocess  # noqa: E402

from tests.test_page import build_page_check  # noqa: E402
from tests.ticket_page import TicketServer, git, look, merge_request, write  # noqa: E402

KEY = '101-355'
LENGTHS = (60, 140, 320, 90, 520, 210, 45, 900, 170, 260)


def dart(name, changed=False, length=None):
    """A made-up Dart file, the same each time for a name: classes, comments, long calls. `changed`: some of it rewritten."""
    dice = random.Random(name)
    length = length or LENGTHS[dice.randrange(len(LENGTHS))]
    lines = ["import 'dart:async';", "import 'package:dio/dio.dart';", '', '/** What the reader sees of a book,', ' *  whatever it came from. */', f'class {name} {{']
    n = 0
    while len(lines) < length:
        n += 1
        picked = dice.random() < 0.18
        edit = changed and (picked or n == 2)
        lines += [f'  /// Loads chapter {n}, from the cache first.' + (' Then from the artifact service, unless the reader cancelled it in the meantime.' if edit else ''),
                  f'  Future<Chapter> load{n}(String bookId, {{required CancelToken token}}) async {{',
                  f"    final response = await _dio.get<Map<String, dynamic>>('$_base/books/$bookId/chapters/{n}', cancelToken: token, options: _options{'WithFallback' if edit else ''});",
                  f'    if (response.statusCode != {204 if edit else 200}) {{']
        lines += [f"      _log.warning('Chapter {n} failed', response.statusCode);", '      return _fallback(bookId);'] if edit else [f"      throw ServerException('Chapter {n} failed');"]
        lines += ['    }', '    return Chapter.fromJson(response.data!);', '  }', '']
    return '\n'.join(lines + ['}', ''])


class ReviewServer(TicketServer):
    """`review`: whether a review is under way."""

    def __init__(self, files=3, review=True, source=dart):
        super().__init__(files=files, source=source)
        self.review = review

    def __enter__(self):
        super().__enter__()
        try:
            if self.review:
                self.start_review()
        except BaseException:
            self.__exit__()  # `with` doesn't, when entering fails
            raise
        return self

    def post(self, path, body):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=60)
        headers = {'Host': f'127.0.0.1:{self.port}', 'Content-Type': 'application/json', 'X-Workbench': '1'}
        connection.request('POST', path, json.dumps(body), headers)
        response = connection.getresponse()
        answer = json.loads(response.read())
        connection.close()
        if response.status != 200:
            raise RuntimeError(answer)
        return answer

    def changes(self, level='all'):
        return json.loads(self.get(f'/api/changes?projectId=101&iid=355&level={level}', timeout=120)[1])

    def mark(self, files, on=True):
        return self.post('/api/review/change', {'projectId': 101, 'iid': 355, 'action': 'mark' if on else 'unmark',
                                                'files': [{'path': f['path'], 'oldPath': f['oldPath'], 'version': f['nowVersion']} for f in files]})

    def review_data(self, key=KEY):
        try:
            with open(os.path.join(self.data, 'reviews', f'{key}.json'), encoding='utf-8') as file:
                return json.load(file)
        except FileNotFoundError:
            return {}

    def start_review(self):
        files = {file['path']: file for file in self.changes()['files']}
        path = self.paths
        self.mark([files[p] for p in (path[0], path[1], path[5], path[-1])])
        # path[5] changed after it was reviewed, and half of path[4]'s change is uncommitted.
        for each in (path[5], path[4]):
            self.edit(each, lambda text: text.replace("import 'dart:async';", "import 'dart:async';\nimport 'dart:math';", 1))
        self.comment(path[3], 'Does this also run when the reader cancels?', 'Yes. A cancel arrives here as a DioException too.')
        self.comment(path[6], 'Say why in the comment.')

    def edit(self, path, change):
        with open(os.path.join(self.clone, path), encoding='utf-8') as file:
            text = file.read()
        write(self.clone, path, change(text))

    def comment(self, path, text, answer=None):
        """A private comment on the file's first changed line; with an answer, as Claude gives one."""
        file = next(f for f in self.changes()['files'] if f['path'] == path)
        line = next(line for hunk in file['hunks'] for line in hunk['lines'] if line['type'] == 'add')
        data = self.post('/api/review/change', {'projectId': 101, 'iid': 355, 'action': 'create', 'path': path, 'side': 'new', 'line': line['new'],
                                                'snippet': [line['text']], 'body': text})
        if answer:
            data['threads'][-1].update(status='open', replies=[{'who': 'claude', 'verdict': 'answered', 'body': answer, 'at': 1796900000000, 'round': 1}])
            with open(os.path.join(self.data, 'reviews', f'{KEY}.json'), 'w', encoding='utf-8') as out:
                json.dump(data, out)

    def merge_348(self):
        """#348's merged commits, as GitLab names them."""
        def commit(name):
            return subprocess.run(['git', '-C', self.clone, 'rev-parse', name], check=True, capture_output=True, text=True).stdout.strip()
        git(self.clone, 'fetch', '-q', 'origin')
        with open(self.answers_file, encoding='utf-8') as file:
            answers = json.load(file)
        answers.insert(0, {'match': r'merge_requests/170$', 'out': {**merge_request(170, 348, 'merged', '348-hide-unassigned-books'), 'diff_refs': {'base_sha': commit('origin/develop'), 'head_sha': commit('HEAD')}}})
        with open(self.answers_file, 'w', encoding='utf-8') as file:
            json.dump(answers, file)


# Scrolls through the whole diff and back, STEP px a frame, and counts the frames that came late.
SCROLL = """(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(r)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  while (!window.WB?.state || !document.querySelector('.cr-line')) await frame();
  const firstLines = Math.round(performance.now());
  const asked = performance.getEntriesByType('resource').filter((r) => /api.changes.*level=all$/.test(r.name))[0];
  await wait(1500);
  const paper = document.querySelector('.cr-paper'), result = { files: document.querySelectorAll('.cr-file').length, px: paper.scrollHeight, firstLines, diffAnswered: Math.round(asked?.responseEnd), diffKB: Math.round(asked?.decodedBodySize / 1024) };
  const seen = () => { // whether the middle of the screen shows lines, not an empty block
    const at = paper.getBoundingClientRect(), there = document.elementFromPoint(at.left + 200, at.top + at.height / 2);
    return !(there?.classList.contains('cr-block') && !there.firstChild);
  };
  for (const [name, step] of [['reading', 12], ['fast', 120], ['back', -120], ['flung', 600]]) {
    paper.scrollTop = step > 0 ? 0 : paper.scrollHeight; await wait(500);
    const times = [], jumps = []; let empty = 0, last = await frame();
    // A line on screen must move by exactly what was scrolled.
    const middle = () => { const at = paper.getBoundingClientRect(); return document.elementFromPoint(at.left + 200, at.top + at.height / 2)?.closest('.cr-line'); };
    for (let n = 0; n < 600; n += 1) {
      const from = paper.scrollTop, line = middle(), was = line?.getBoundingClientRect().top;
      paper.scrollTop += step; const to = paper.scrollTop;
      if (to === from) break;
      const now = await frame(); times.push(now - last); last = now;
      const off = line?.isConnected ? line.getBoundingClientRect().top - was + (to - from) : 0;
      if (Math.abs(off) > 1.5) jumps.push(Math.round(off));
      if (!seen()) empty += 1;
    }
    times.sort((a, b) => a - b);
    result[name] = { frames: times.length, median: times[times.length >> 1], p99: times[Math.floor(times.length * 0.99)], longest: times[times.length - 1],
                     over20ms: times.filter((t) => t > 20).length, over50ms: times.filter((t) => t > 50).length, empty, jumps };
  }
  return { ...result, drawnLines: document.querySelectorAll('.cr-line').length };
})()"""


def main(args):
    build_page_check()
    if args[0] == 'scroll':
        with ReviewServer(files=int(args[1]) if len(args) > 1 else 20, review=False) as server:
            print(json.dumps(look(server, '#t/101/355', SCROLL, '1512x945', seconds='0.5', frames=True)['probe'], indent=1))
        return
    with ReviewServer() as server:
        server.merge_348()
        size, probe, dark = (args[3:] + ['1512x945', 'null', '1'][len(args[3:]):])
        report = look(server, args[2], probe, size, os.path.abspath(args[1]), dark=dark, frames=True)
        print(json.dumps({name: report[name] for name in ('errors', 'requests', 'probe')}, indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
