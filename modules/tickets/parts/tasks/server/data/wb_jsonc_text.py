"""JSON with comments read the way VS Code reads tasks.json and launch.json (comments, trailing commas), keeping where each value is, so a save
can replace exactly that text and leave every other character as it was (docs/ticket-revamp/specs/tasks.md, rule 18).

    root = parse(text)        a Node; ValueError with the line and what's wrong
    node.start, node.end      where its text is; node.value its plain value
    node.members              an object's [Member(key, key_start, node, comma)]; node.items an array's [Node], node.commas the comma after each"""

import json
import re

NUMBER = re.compile(r'-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?')
STRING = re.compile(r'"(?:[^"\\\x00-\x1f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"')
LITERALS = {'true': True, 'false': False, 'null': None}


class Node:
    def __init__(self, kind, start, end=None, value=None):
        self.kind, self.start, self.end, self.value = kind, start, end, value
        self.members, self.items, self.commas = [], [], []

    def member(self, key):
        return next((each for each in self.members if each.key == key), None)

    def get(self, key):
        found = self.member(key)
        return found.node if found else None


class Member:
    def __init__(self, key, key_start, node, comma=None):
        self.key, self.key_start, self.node, self.comma = key, key_start, node, comma


class Reader:
    def __init__(self, text):
        self.text, self.at = text, 0

    def fail(self, what):
        line = self.text.count('\n', 0, self.at) + 1
        raise ValueError(f'line {line}: {what}')

    def skip(self):
        text = self.text
        while self.at < len(text):
            char = text[self.at]
            if char in ' \t\r\n﻿':
                self.at += 1
            elif text.startswith('//', self.at):
                end = text.find('\n', self.at)
                self.at = len(text) if end < 0 else end
            elif text.startswith('/*', self.at):
                end = text.find('*/', self.at + 2)
                if end < 0:
                    self.fail('a comment never ends')
                self.at = end + 2
            else:
                return

    def peek(self):
        self.skip()
        return self.text[self.at] if self.at < len(self.text) else ''

    def value(self):
        char = self.peek()
        if char == '{':
            return self.object()
        if char == '[':
            return self.array()
        if char == '"':
            return self.string()
        found = NUMBER.match(self.text, self.at)
        if found and found.group(0):
            node = Node('number', self.at, found.end(), json.loads(found.group(0)))
            self.at = found.end()
            return node
        for word, value in LITERALS.items():
            if self.text.startswith(word, self.at):
                node = Node('literal', self.at, self.at + len(word), value)
                self.at += len(word)
                return node
        self.fail(f'unexpected {char!r}' if char else 'the file ends too soon')

    def string(self):
        found = STRING.match(self.text, self.at)
        if not found:
            self.fail('a string that never ends, or a character a string may not have')
        node = Node('string', self.at, found.end(), json.loads(found.group(0)))
        self.at = found.end()
        return node

    def object(self):
        node = Node('object', self.at, value={})
        self.at += 1
        while True:
            char = self.peek()
            if char == '}':
                break
            if char != '"':
                self.fail('expected a name in double quotes')
            key = self.string()
            if self.peek() != ':':
                self.fail('expected ":"')
            self.at += 1
            child = self.value()
            member = Member(key.value, key.start, child)
            node.members.append(member)
            node.value[key.value] = child.value
            if self.peek() == ',':
                member.comma = self.at
                self.at += 1
            elif self.peek() != '}':
                self.fail('expected "," or "}"')
        self.at += 1
        node.end = self.at
        return node

    def array(self):
        node = Node('array', self.at, value=[])
        self.at += 1
        while True:
            if self.peek() == ']':
                break
            child = self.value()
            node.items.append(child)
            node.value.append(child.value)
            if self.peek() == ',':
                node.commas.append(self.at)
                self.at += 1
            elif self.peek() != ']':
                self.fail('expected "," or "]"')
            else:
                node.commas.append(None)
        self.at += 1
        node.end = self.at
        return node


def parse(text):
    reader = Reader(text)
    root = reader.value()
    if reader.peek():
        reader.fail('more after the end')
    return root


def tasks_of(root):
    """The tasks array's nodes, or an empty list."""
    tasks = root.get('tasks') if root.kind == 'object' else None
    return tasks.items if tasks is not None and tasks.kind == 'array' else []
