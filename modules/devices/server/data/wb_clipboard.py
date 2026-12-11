"""The Mac's clipboard: one picture as a picture, several as files in the given order (docs/ticket-revamp/specs/run.md, rule 38). A browser
can put one picture there only, and only right after a press, so the server does it. A Workbench under test (WORKBENCH_OFFLINE) never
touches the real clipboard: what it would copy goes on a line of $WORKBENCH_OFFLINE_CLIPBOARD."""

import json
import os
import subprocess

PICTURE = """ObjC.import('AppKit');
function run(argv) {
  const board = $.NSPasteboard.generalPasteboard;
  const data = $.NSData.dataWithContentsOfFile(argv[0]);
  if (!data || data.isNil()) throw new Error('The picture is gone');
  board.clearContents;
  if (!board.setDataForType(data, $.NSPasteboardTypePNG)) throw new Error('The clipboard took nothing');
  return 'ok';
}"""
FILES = """ObjC.import('AppKit');
function run(argv) {
  const board = $.NSPasteboard.generalPasteboard;
  const urls = $.NSMutableArray.alloc.init;
  argv.forEach((path) => urls.addObject($.NSURL.fileURLWithPath(path)));
  board.clearContents;
  if (!board.writeObjects(urls)) throw new Error('The clipboard took nothing');
  return 'ok';
}"""


def copy(paths):
    """Puts the files on the clipboard: one PNG as a picture, several as files. RuntimeError in osascript's words when it couldn't."""
    if not paths:
        raise RuntimeError('Nothing to copy')
    if os.environ.get('WORKBENCH_OFFLINE'):
        record = os.environ.get('WORKBENCH_OFFLINE_CLIPBOARD')
        if record:
            with open(record, 'a', encoding='utf-8') as file:
                file.write(json.dumps({'as': 'picture' if len(paths) == 1 else 'files', 'paths': list(paths)}) + '\n')
        return
    script = PICTURE if len(paths) == 1 else FILES
    done = subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', script, *paths], capture_output=True, text=True, timeout=20,
                          stdin=subprocess.DEVNULL)
    if done.returncode:
        raise RuntimeError(done.stderr.strip().splitlines()[-1] if done.stderr.strip() else f'osascript failed (exit {done.returncode})')
