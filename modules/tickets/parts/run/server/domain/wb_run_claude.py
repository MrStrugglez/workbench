"""What Claude may do with the app (docs/ticket-revamp/specs/run.md, rules 44 and 45): stop its own ticket's run only, never replace another
ticket's, and run only where nobody else is. Its refusals say who has the place and which devices are free."""

from wb_run_choice import is_live


def may_stop(run, ticket):
    """Why Claude can't stop this run, or None."""
    if not run:
        return 'That run is no longer kept.'
    if run.get('ticket') != ticket:
        return f"That's #{run.get('iid')}'s app. Only the user stops another ticket's app."
    return None


def blocked(runs, ticket, place, devices):
    """Why Claude can't start there: another ticket's live run holds the place. Names it and the free devices; None when it may."""
    other = next((run for run in runs if is_live(run) and run.get('place') == place and run.get('ticket') != ticket), None)
    if not other:
        return None
    free = [device for device in devices if device['state'] in ('on', 'off') and not any(is_live(run) and run.get('place') == device['id'] for run in runs)]
    where = other.get('deviceName') or place.replace('port:', 'port ')
    names = ', '.join(f"{device['name']} ({device['id']})" for device in free[:8]) or 'none'
    return (f"#{other.get('iid')}'s app ({other.get('config')}) is running on {where}, and only the user replaces another ticket's app. "
            f"Free devices: {names}.")
