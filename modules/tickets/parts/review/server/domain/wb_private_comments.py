"""Whose turn a private comment is. Claude never resolves one: what he answered waits for you until you resolve or answer it, and
what he suggested himself until you take it up.

A comment is as wb_reviews keeps it: {status: draft | open | resolved | suggested, by: 'claude' for his own, round: the last one
it went in, replies: [{who: 'you' | 'claude', draft}]}. The page has the same rule (web/domain/review-threads.js), and
tests/test_comment_rules.py holds the two together."""


def waits_for_you(comment):
    if comment['status'] in ('draft', 'resolved'):
        return False
    if comment['replies']:
        return comment['replies'][-1]['who'] == 'claude'
    return comment.get('by') == 'claude' and comment.get('round') is None
