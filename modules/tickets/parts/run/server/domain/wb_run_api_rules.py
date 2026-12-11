""".NET's run (docs/ticket-revamp/specs/run.md, rules 30 to 35): the command, its environment, the port before it runs, the address once it
listens, and what Open opens."""

import re

LISTENING = r'Now listening on:\s+(https?://\S+)'
NO_HOST = re.compile(r'^(https?://)(0\.0\.0\.0|\[::\]|\*|\+)(?=[:/]|$)')
DEFAULT_PORT = 5000
QUIET_SECONDS = 60


def command(program, args):
    """[the words to run]: `dotnet <program> <args>` for a .dll, else the program itself."""
    words = [str(a) for a in args or []]
    return ['dotnet', program, *words] if program.endswith('.dll') else [program, *words]


def profile(settings, wanted, given):
    """The launch profile: the one named in launchSettingsProfile, else the first with commandName Project. given: whether the key was
    there at all; null or empty then means none."""
    profiles = (settings or {}).get('profiles') or {}
    if given and not wanted:
        return None
    if wanted:
        return profiles.get(wanted)
    return next((each for each in profiles.values() if isinstance(each, dict) and each.get('commandName') == 'Project'), None)


def environment(login, chosen_profile, config_env):
    """Later wins: your login shell, the profile's environmentVariables, its applicationUrl as ASPNETCORE_URLS, the configuration's env."""
    env = dict(login or {})
    env.update({str(k): str(v) for k, v in ((chosen_profile or {}).get('environmentVariables') or {}).items()})
    if (chosen_profile or {}).get('applicationUrl'):
        env['ASPNETCORE_URLS'] = str(chosen_profile['applicationUrl'])
    env.update({str(k): str(v) for k, v in (config_env or {}).items()})
    return env


def port_of(url):
    found = re.search(r':(\d+)(?:/|$)', url.split(';')[0].strip())
    if found:
        return int(found.group(1))
    return 443 if url.strip().startswith('https') else 80


def port(args, env):
    """The port before it runs, only to keep one API per port (rule 34): --urls in args, else ASPNETCORE_URLS, else 5000."""
    words = [str(a) for a in args or []]
    for n, word in enumerate(words):
        if word == '--urls' and n + 1 < len(words):
            return port_of(words[n + 1])
        if word.startswith('--urls='):
            return port_of(word.split('=', 1)[1])
    urls = (env or {}).get('ASPNETCORE_URLS')
    return port_of(urls) if urls else DEFAULT_PORT


def address(line, pattern=None):
    """The address a line says it listens on, shown with localhost for 0.0.0.0, [::], * and +; None when it doesn't."""
    try:
        found = re.search(pattern or LISTENING, line)
    except re.error:
        found = re.search(LISTENING, line)
    if not found:
        return None
    url = found.group(1) if found.groups() else found.group(0)
    return NO_HOST.sub(r'\1localhost', url.rstrip('/'))


def open_target(ready_action, url):
    """(what Open opens, its label): uriFormat with the address for %s, else the address (rule 33)."""
    form = (ready_action or {}).get('uriFormat')
    target = form.replace('%s', url) if form and '%s' in form else url
    reference = re.search(r'scalar|swagger', target.split('://', 1)[-1].partition('/')[2], re.I)
    return target, 'Open API reference' if reference else 'Open'


def in_use(text):
    """Whether the API failed because its port is taken."""
    return 'address already in use' in text.lower()
