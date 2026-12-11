"""Which launch.json configurations Run shows, and what one of them means (docs/ticket-revamp/specs/run.md, rules 2 to 9): Flutter (`dart`) and
.NET (`coreclr`) ones, in the file's order; the mode, the flavor and env file shown beside it, and `flutter run`'s arguments."""

import re

MODE_FLAGS = ('--debug', '--profile', '--release')
DEFINES_FILE = '--dart-define-from-file='
PLATFORM_FOLDERS = ('android', 'ios', 'macos', 'web')
VARIABLE = re.compile(r'\$\{([^}]*)\}')
KNOWN = {'workspaceFolder', 'workspaceRoot', 'workspaceFolderBasename', 'cwd', 'userHome', 'pathSeparator', '/'}
FLUTTER_FIELDS = ('program', 'cwd', 'args', 'toolArgs', 'env')
DOTNET_FIELDS = ('program', 'cwd', 'args', 'env', 'launchSettingsFilePath')


def kind_of(config, platforms):
    """'flutter', 'dotnet' or None (not shown: rule 4)."""
    if not isinstance(config, dict) or not config.get('name') or (config.get('presentation') or {}).get('hidden'):
        return None
    if config.get('type') == 'dart' and config.get('request', 'launch') == 'launch' and not config.get('templateFor') and platforms:
        return 'flutter'
    if config.get('type') == 'coreclr' and config.get('request') == 'launch':
        return 'dotnet'
    return None


def all_args(config):
    return [str(a) for a in (config.get('toolArgs') or []) + (config.get('args') or [])]


def mode(config):
    """debug, profile or release: a mode flag in args or toolArgs wins over flutterMode."""
    flags = [a[2:] for a in all_args(config) if a in MODE_FLAGS]
    return flags[-1] if flags else config.get('flutterMode') or 'debug'


def flavor(config):
    args = all_args(config)
    for n, arg in enumerate(args):
        if arg == '--flavor' and n + 1 < len(args):
            return args[n + 1]
        if arg.startswith('--flavor='):
            return arg.split('=', 1)[1]
    return None


def env_files(config):
    return [a[len(DEFINES_FILE):] for a in all_args(config) if a.startswith(DEFINES_FILE)]


def strange_variable(config, kind):
    """The first ${…} only VS Code fills in, in a field Run uses; None when there's none."""
    fields = FLUTTER_FIELDS if kind == 'flutter' else DOTNET_FIELDS
    texts = []
    for field in fields:
        value = config.get(field)
        texts += [str(v) for v in value] if isinstance(value, list) else [str(v) for v in value.values()] if isinstance(value, dict) else [str(value)] if value else []
    for text in texts:
        for name in VARIABLE.findall(text):
            if name not in KNOWN and not name.startswith('env:'):
                return '${' + name + '}'
    return None


def shown(configurations, platforms):
    """The configurations to offer, in the file's order: [{ name, kind, mode, flavor, envFile, off, config }]."""
    found = []
    for config in configurations or []:
        kind = kind_of(config, platforms)
        if not kind:
            continue
        strange = strange_variable(config, kind)
        files = env_files(config) if kind == 'flutter' else []
        found.append({'name': str(config['name']), 'kind': kind, 'mode': mode(config) if kind == 'flutter' else 'debug',
                      'flavor': flavor(config) if kind == 'flutter' else None, 'envFile': files[-1].rsplit('/', 1)[-1] if files else None,
                      'off': f'VS Code fills in {strange} when it starts' if strange else None, 'config': config})
    return found


def nothing(project, has_file, configurations):
    """Why there's nothing to run (rule 6), or None."""
    if not has_file:
        return f'{project} has no .vscode/launch.json, so there\'s nothing to run here.'
    if not configurations:
        return 'launch.json has no Flutter or .NET configuration.'
    return None


def flutter_args(config, fill):
    """(cwd, or None for the folder; the arguments after `flutter run`). fill(text) fills in the variables."""
    args = []
    for arg in map(fill, all_args(config)):
        if arg not in MODE_FLAGS:
            args.append(arg)
    program = fill(config.get('program') or 'lib/main.dart')
    return fill(config['cwd']) if config.get('cwd') else None, ['--' + mode(config), '--target', program, *args]


def overlay(config, mac):
    """A configuration with its `osx` part laid over it, as VS Code does on a Mac."""
    over = config.get('osx') if mac else None
    return {**config, **over} if isinstance(over, dict) else config
