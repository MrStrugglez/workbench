"""Runs every module's own tests (modules/<name>/tests/test_*.py) with core's, so one `unittest discover -s tests`
(and the control centre's Run tests) covers both. A module's tests import its server files by their plain names, and
core's test helpers as tests.*."""

import glob
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_tests(loader, standard_tests, pattern):
    suite = unittest.TestSuite()
    for folder in sorted(glob.glob(os.path.join(ROOT, 'modules', '*', 'tests'))):
        server = os.path.join(os.path.dirname(folder), 'server')
        if server not in sys.path:
            sys.path.insert(0, server)
        suite.addTests(unittest.TestLoader().discover(folder, pattern='test_*.py', top_level_dir=folder))
    return suite
