"""A strict reader of JSON with comments, as VS Code's own jsonc parser reads tasks.json, written apart from Workbench's reader so a test can
check a saved file with something that didn't write it: // and /* */ comments, and trailing commas (counted, so a save can be checked not to
add any). Everything else JSON doesn't allow is refused: single quotes, names without quotes, NaN, a comma alone, text after the end.

    value, trailing = strict(text)"""

import json

WHITE = ' \t\r\n'
ESCAPES = {'"': '"', '\\': '\\', '/': '/', 'b': '\b', 'f': '\f', 'n': '\n', 'r': '\r', 't': '\t'}


class Strict:
    def __init__(self, text):
        self.text, self.at, self.trailing = text[1:] if text.startswith('﻿') else text, 0, 0

    def fail(self, what):
        raise ValueError(f'{what} at {self.at}')

    def gap(self):
        while self.at < len(self.text):
            if self.text[self.at] in WHITE:
                self.at += 1
            elif self.text.startswith('//', self.at):
                while self.at < len(self.text) and self.text[self.at] != '\n':
                    self.at += 1
            elif self.text.startswith('/*', self.at):
                end = self.text.find('*/', self.at + 2)
                if end < 0:
                    self.fail('open comment')
                self.at = end + 2
            else:
                break

    def take(self, char):
        self.gap()
        if self.text[self.at:self.at + 1] != char:
            self.fail(f'expected {char}')
        self.at += 1

    def value(self):
        self.gap()
        char = self.text[self.at:self.at + 1]
        if char == '{':
            return self.many('}', self.pair, dict)
        if char == '[':
            return self.many(']', self.value, list)
        if char == '"':
            return self.string()
        for word, value in (('true', True), ('false', False), ('null', None)):
            if self.text.startswith(word, self.at):
                self.at += len(word)
                return value
        start = self.at
        if char == '-':
            self.at += 1
        digits = self.at
        while self.at < len(self.text) and self.text[self.at] in '0123456789.eE+-':
            self.at += 1
        if self.at == digits:
            self.fail('not a value')
        return json.loads(self.text[start:self.at])

    def string(self):
        self.at += 1
        out = []
        while True:
            if self.at >= len(self.text):
                self.fail('open string')
            char = self.text[self.at]
            if char == '"':
                self.at += 1
                return ''.join(out)
            if ord(char) < 0x20:
                self.fail('control character in a string')
            if char == '\\':
                code = self.text[self.at + 1:self.at + 2]
                if code == 'u':
                    out.append(chr(int(self.text[self.at + 2:self.at + 6], 16)))
                    self.at += 6
                    continue
                if code not in ESCAPES:
                    self.fail('bad escape')
                out.append(ESCAPES[code])
                self.at += 2
                continue
            out.append(char)
            self.at += 1

    def pair(self):
        self.gap()
        if self.text[self.at:self.at + 1] != '"':
            self.fail('a name must be in double quotes')
        key = self.string()
        self.take(':')
        return key, self.value()

    def many(self, close, one, kind):
        self.at += 1
        found = []
        while True:
            self.gap()
            if self.text[self.at:self.at + 1] == close:
                self.at += 1
                return dict(found) if kind is dict else found
            found.append(one())
            self.gap()
            if self.text[self.at:self.at + 1] == ',':
                self.at += 1
                self.gap()
                if self.text[self.at:self.at + 1] == close:
                    self.trailing += 1
            elif self.text[self.at:self.at + 1] != close:
                self.fail(f'expected , or {close}')


def strict(text):
    reader = Strict(text)
    value = reader.value()
    reader.gap()
    if reader.at != len(reader.text):
        reader.fail('text after the end')
    return value, reader.trailing
