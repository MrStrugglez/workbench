"""Where a line of the ticket's diff is in its merge request's diff on GitLab, whose numbers differ once there's work GitLab
doesn't have. Lines are whole-file diffs, as parse_diff gives them; none at all means both sides are the same."""


class NotOnGitLab(ValueError):
    """The line can't take a comment on GitLab, with the reason."""


def position(side, number, text, moved, merge_request):
    """{old, new} in the merge request's diff for line `number` of a file. side 'new': a line of the file now, and `moved`
    is the diff from the merge request's last commit to now; 'old': a removed line, and `moved` is the diff from where the
    merge request starts to where the branch does."""
    there = carried_back(moved, number)
    found = there and next((line for line in merge_request if line[side] == there), None)
    if side == 'old' and (not found or found['type'] != 'del'):
        raise NotOnGitLab("Removing this line isn't on GitLab yet: push it first, or keep the comment private.")
    if not found:
        raise NotOnGitLab("This line isn't in the merge request's changes on GitLab yet: push it first, or keep the comment private.")
    if text is not None and found['text'] != text:
        raise NotOnGitLab('The file changed since this page read it: refresh and try again.')
    return {'old': found['old'], 'new': found['new']}


def carried_back(moved, number):
    """A line's number before `moved`, or None when the line is new there."""
    if not moved:
        return number
    return next((line['old'] for line in moved if line['new'] == number and line['type'] == 'context'), None)
