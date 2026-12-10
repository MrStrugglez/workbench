"""Handing merged tickets to testing: each one's card moves to its board's testing column, one after another
(docs/ticket-revamp/specs/my-tickets.md, "Handing several to testing")."""

import wb_board_columns as board

NOT_READY = "It isn't merged, or testing already has it."


class BoardChanged(ValueError):
    """The board's testing column isn't the one you were shown, so nothing moved."""


def hand_over(tickets, read_board, move):
    """[{key, moved, why}], a ticket each. `tickets`: {key, projectId, iid, columns (the board as it was shown), next}.
    read_board(project id) → its columns now; move(ticket, column, columns) → None, or why it didn't."""
    ready = [ticket for ticket in tickets if is_ready(ticket)]
    boards = {project_id: read_board(project_id) for project_id in dict.fromkeys(ticket['projectId'] for ticket in ready)}
    for ticket in ready:
        if board.testing(boards[ticket['projectId']]) != board.testing(ticket['columns']):
            raise BoardChanged('The board changed')
    return [handed(ticket, boards, move) for ticket in tickets]


def is_ready(ticket):
    return any(line['kind'] == 'hand' for line in ticket['next']['lines'])


def handed(ticket, boards, move):
    if not is_ready(ticket):
        return {'key': ticket['key'], 'moved': False, 'why': NOT_READY}
    columns = boards[ticket['projectId']]
    why = move(ticket, board.testing(columns), columns)
    return {'key': ticket['key'], 'moved': not why, 'why': why}
