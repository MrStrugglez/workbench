"""What a board's columns mean (docs/ticket-revamp/states.md, part 5): which one is In progress, Review and Testing, which one
a ticket's card is in, and whether that's past testing. A column is a label; `columns` are their names in board order."""

import re

IN_PROGRESS = re.compile(r'^development|\bin progress\b|\bdoing\b', re.IGNORECASE)
TESTING = re.compile(r'\b(testing|test|qa)\b', re.IGNORECASE)
REVIEW = re.compile(r'\breview\b', re.IGNORECASE)


def in_progress(columns):
    return first(columns, IN_PROGRESS)


def testing(columns):
    return first(columns, TESTING)


def review(columns):
    """A review after testing is the store's, not your colleagues'."""
    last = testing(columns)
    return first(columns[:columns.index(last)] if last else columns, REVIEW)


def first(columns, pattern):
    return next((name for name in columns if pattern.search(name)), None)


def card_column(columns, labels):
    """The column the card is in, None for no column; with several, the last of them."""
    return next((name for name in reversed(columns) if name in labels), None)


def past_testing(columns, labels):
    last, card = testing(columns), card_column(columns, labels)
    return bool(last and card) and columns.index(card) > columns.index(last)
