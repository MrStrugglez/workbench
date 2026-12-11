#!/usr/bin/env python3
"""Stands in for adb, the Android emulator and xcrun (simctl and devicectl) in tests, by the name it's called with: no test lists, boots,
changes or photographs a real device. What there is lives in the JSON file $WORKBENCH_OFFLINE_DEVICES:

    {"android": [{"serial", "status", "model", "release", "serialno", "avd"}],     adb's devices; an emulator has its avd
     "avds": {"name": {"displayname", "api", "running"}},                          the emulators made
     "simulators": {"<runtime id>": [{"udid", "name", "state"}]},                  simctl's
     "runtimes": [...], "iphones": [...devicectl's devices...],
     "did": ["what was asked to change", ...]}

A change (an emulator started, a simulator booted) is written back to the file, and each one is added to "did"."""

import fcntl
import json
import os
import struct
import sys
import zlib

STATE = os.environ.get('WORKBENCH_OFFLINE_DEVICES', '')


def change(work):
    with open(STATE, 'r+', encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        state = json.load(file)
        answer = work(state)
        file.seek(0)
        file.truncate()
        json.dump(state, file)
        return answer


def read():
    with open(STATE, encoding='utf-8') as file:
        return json.load(file)


def png():
    """A small grey picture, 9 by 16."""
    rows = b''.join(b'\x00' + b'\x88\x88\x88' * 9 for _ in range(16))
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 9, 16, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def adb(args):
    state = read()
    phones = state.get('android', [])
    if args[:2] == ['devices', '-l']:
        print('List of devices attached')
        for each in phones:
            print(f"{each['serial']}\t{each['status']} usb:1-1 product:x model:{each.get('model', 'Phone').replace(' ', '_')} device:x transport_id:1")
        return 0
    if args[0] != '-s':
        return 1
    serial, rest = args[1], args[2:]
    phone = next((each for each in phones if each['serial'] == serial), None)
    if not phone:
        print(f"adb: device '{serial}' not found", file=sys.stderr)
        return 1
    if rest == ['shell', 'getprop']:
        print(f"[ro.product.model]: [{phone.get('model', '')}]\n[ro.build.version.release]: [{phone.get('release', '16')}]\n[ro.serialno]: [{phone.get('serialno', serial)}]\n[sys.boot_completed]: [1]")
    elif rest == ['shell', 'getprop', 'sys.boot_completed']:
        print('1')
    elif rest == ['emu', 'avd', 'name']:
        print(f"{phone.get('avd', '')}\nOK")
    elif rest == ['emu', 'kill']:
        def kill(now):
            now['android'] = [each for each in now['android'] if each['serial'] != serial]
            now['avds'].get(phone.get('avd'), {})['running'] = False
            now.setdefault('did', []).append(f'kill {serial}')
        change(kill)
    elif rest == ['exec-out', 'screencap', '-p']:
        sys.stdout.buffer.write(png())
    else:
        change(lambda now: now.setdefault('did', []).append(f"adb {serial} {' '.join(rest)}"))
    return 0


def emulator(args):
    state = read()
    if args == ['-list-avds']:
        print('\n'.join(state.get('avds', {})))
        return 0
    if args[:1] == ['-avd']:
        name = args[1]

        def start(now):
            now['avds'][name]['running'] = True
            port = 5554 + 2 * len([each for each in now['android'] if each.get('avd')])
            now['android'].append({'serial': f'emulator-{port}', 'status': 'device', 'model': 'sdk_gphone64_arm64', 'avd': name})
            now.setdefault('did', []).append(f"start {name} {' '.join(args[2:])}".strip())
        change(start)
        return 0
    return 1


def xcrun(args):
    state = read()
    if args[:4] == ['simctl', 'list', 'devices', 'available']:
        print(json.dumps({'devices': state.get('simulators', {})}))
    elif args[:3] == ['simctl', 'list', 'runtimes']:
        print(json.dumps({'runtimes': state.get('runtimes', [])}))
    elif args[:3] == ['devicectl', 'list', 'devices']:
        with open(args[args.index('--json-output') + 1], 'w', encoding='utf-8') as file:
            json.dump({'result': {'devices': state.get('iphones', [])}}, file)
    elif args[:3] == ['simctl', 'io', args[2]] and 'screenshot' in args:
        with open(args[-1], 'wb') as file:
            file.write(png())
    elif args[:2] in (['simctl', 'boot'], ['simctl', 'shutdown']):
        udid, booted = args[2], args[1] == 'boot'

        def flip(now):
            for sims in now['simulators'].values():
                for sim in sims:
                    if sim['udid'] == udid:
                        sim['state'] = 'Booted' if booted else 'Shutdown'
            now.setdefault('did', []).append(f'{args[1]} {udid}')
        change(flip)
    elif args[:2] == ['simctl', 'bootstatus']:
        pass
    else:
        change(lambda now: now.setdefault('did', []).append(' '.join(args)))
    return 0


if __name__ == '__main__':
    called = os.path.basename(sys.argv[0])
    sys.exit({'adb': adb, 'emulator': emulator, 'xcrun': xcrun}.get(called, lambda args: 2)(sys.argv[1:]))
