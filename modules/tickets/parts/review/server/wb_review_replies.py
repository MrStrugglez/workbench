"""What each of Claude's replies changed in a ticket's folder: the files are noted when a reply starts, and kept with them when it ends
(data/wb_reply_git). The reply's end in the chat then says so (`changes`: its id and how many files), for "See what changed"."""

import threading

import wb_git
import wb_reply_git


class Replies:
    def __init__(self):
        self.started = {}
        self.lock = threading.Lock()

    def turn(self, chat, when):
        key, folder = chat.meta.get('ticket'), chat.meta.get('cwd')
        if not key or not folder or not wb_git.is_repo(folder):
            return {}
        try:
            if when == 'start':
                with self.lock:  # an earlier start's notes never stand in for this one's, also when taking them fails
                    self.started.pop(chat.id, None)
                before = wb_reply_git.snapshot(folder)
                with self.lock:
                    self.started[chat.id] = before
                return {}
            with self.lock:
                before = self.started.pop(chat.id, None)
            kept = wb_reply_git.keep(folder, key, before, wb_reply_git.snapshot(folder)) if before else None
        except wb_git.GitError:
            return {}
        return {'changes': kept} if kept else {}


def fills(app):
    replies = Replies()
    return {'chat.turn': replies.turn}
