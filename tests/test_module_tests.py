"""Runs every module's and part's own tests (its tests/test_*.py) with core's, so one `unittest discover -s tests`
(and the control centre's Run tests) covers both. A module's tests import its server files by their plain names, and
core's test helpers as tests.*."""

import os
import sys
import unittest

import wb_modules

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_tests(loader, standard_tests, pattern):
    suite = unittest.TestSuite()
    for place, _ in wb_modules.find(os.path.join(ROOT, 'modules')).values():
        folder = os.path.join(place, 'tests')
        if not os.path.isdir(folder):
            continue
        for server in (os.path.join(place, 'server', layer) for layer in ('domain', 'data', '')):
            if os.path.isdir(server) and server not in sys.path:
                sys.path.insert(0, server)
        suite.addTests(unittest.TestLoader().discover(folder, pattern='test_*.py', top_level_dir=folder))
    return suite
