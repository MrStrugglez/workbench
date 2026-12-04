"""Workbench's own tests (standard library unittest). Run from the repo root:

  python3 -I -m unittest discover -s tests -t .

They never touch data/, your clones, GitLab or Claude: each test works in temporary folders and throwaway git repos."""

import os
import sys

SERVER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'server')
for folder in (os.path.join(SERVER, 'lib'), SERVER):
    if folder not in sys.path:
        sys.path.insert(0, folder)
