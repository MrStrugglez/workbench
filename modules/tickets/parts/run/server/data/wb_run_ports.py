"""Who listens on a port, so a .NET start that finds it taken can say "Port 5000 is used by ControlCenter" (docs/ticket-revamp/specs/run.md,
rule 35). Workbench never stops a process it didn't start."""

import subprocess


def listener(port):
    """The name of the program listening on the port, or None."""
    try:
        text = subprocess.run(['lsof', '-nP', f'-iTCP:{int(port)}', '-sTCP:LISTEN'], capture_output=True, text=True, timeout=10,
                              stdin=subprocess.DEVNULL).stdout
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    lines = text.splitlines()[1:]
    return lines[0].split()[0].replace('\\x20', ' ') if lines else None
