"""What the Run screen shows for a ticket (docs/ticket-revamp/specs/run.md, "Shows"): the configurations and the one chosen, the device chosen,
the Run button for each device with that configuration, the run of this ticket, and its screenshots. Every rule is the server's; the page only
draws the answer."""

import os

import wb_run_button as buttons
import wb_run_steps as steps_of
import wb_runs
import wb_tasks_json
from wb_launch_file import from_clone
from wb_run_choice import config_choice, device_choice, is_live
from wb_run_configs import flutter_args
from wb_shared import Conflict


def run_view(run, now):
    """A run as the page draws it: its facts, plus its chips, the slow words of its step, and the line under the buttons."""
    if not run:
        return None
    view = {key: value for key, value in run.items() if key not in ('pid', 'pidStart', 'title')}
    if run.get('kind') == 'app':
        view['chips'] = steps_of.chips(run.get('steps') or [], run.get('step'), run.get('state'), run.get('failedStep'))
        view['slow'] = steps_of.slow_words(run.get('step'), run.get('stepAt'), now) if run.get('state') == 'starting' else None
        view['noteNow'] = steps_of.note_now(run, now) if run.get('state') == 'running' else None
    return view


class Screen:
    def __init__(self, runner):
        self.runner = runner

    def runs(self, query):
        """{ runs }: every run kept, newest first, as the page draws them."""
        now = wb_runs.now_ms()
        return {'runs': [run_view(run, now) for run in self.runner.runs.all()]}

    def answer(self, query):
        runner = self.runner
        now = wb_runs.now_ms()
        key = f"{int(query.get('projectId'))}-{int(query.get('iid'))}"
        runs = runner.runs.all()
        mine = [run for run in runs if run.get('ticket') == key and run.get('kind') == 'app']
        answer = {'run': run_view(mine[0] if mine else None, now), 'shots': runner.shots.listed(key), 'configs': [], 'buttons': {}}
        try:
            ticket, key, folder, clone = runner.where(query.get('projectId'), query.get('iid'))
        except Conflict as refusal:
            return {**answer, 'why': str(refusal)}
        found = runner.options(folder)
        answer.update(folder=folder, why=None, platforms=found['platforms'], nothing=found['nothing'], error=found['error'],
                      configs=[{k: v for k, v in each.items() if k != 'config'} for each in found['configs']])
        if not found['configs']:
            return answer
        ticket_last, project_last = runner.choices.last(key, ticket['project'])
        live = mine[0] if mine and is_live(mine[0]) else None
        wanted = query.get('config') or (live or {}).get('config') or config_choice(found['configs'], ticket_last.get('config'), project_last.get('config'))
        config = next((each for each in found['configs'] if each['name'] == wanted), found['configs'][0])
        answer['config'] = config['name']
        last = mine[0] if mine else None
        if config['kind'] == 'dotnet':
            try:
                _, _, port = runner.api_place(config['config'], folder)
            except ValueError as error:
                return {**answer, 'error': str(error)}
            answer['api'] = {'port': port, 'button': buttons.api_button(config, key, port, runs, last), 'task': config['config'].get('preLaunchTask')}
            return answer
        listed = runner.devices().list(found['platforms'])
        devices = listed['devices']
        answer['device'] = device_choice(devices, found['platforms'], key, runs, ticket_last.get('device'), project_last.get('device'))
        line = self.env_line(config, folder, clone)
        answer['buttons'] = {device['id']: buttons.button(device, config, key, ticket['project'], runs, line, last) for device in devices}
        answer['noDevice'] = buttons.button(None, config, key, ticket['project'], runs)
        if not devices and listed['looking']:
            answer['noDevice'] = {**answer['noDevice'], 'line': 'Looking for devices.'}
        return answer

    @staticmethod
    def env_line(config, folder, clone):
        """"Reads env.local from your clone." only when the file is missing in the folder and read from the clone (rule 8)."""
        try:
            cwd, args = flutter_args(config['config'], lambda text: wb_tasks_json.expand(str(text), folder))
        except ValueError:
            return None
        _, borrowed = from_clone(args, os.path.join(folder, cwd) if cwd else folder, folder, clone)
        return f'Reads {os.path.basename(borrowed[-1])} from your clone.' if borrowed else None
