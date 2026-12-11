"""The chat log of a long chat: it draws its latest entries, and a tool that never got a result spins only while its turn goes on."""

import unittest

from tests.ticket_page import TicketServer, look

# Fills the open chat's log by hand: 700 tool calls, the last without a result.
LONG = """(async () => { const P = WB.chatPanel, wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const tool = (n, done) => ({ kind: 'tool', key: `t${n}`, event: { name: 'Bash', toolUseId: `t${n}`, input: { command: `echo ${n}` } }, result: done ? { text: `${n}` } : null });
  const list = [{ kind: 'user', key: 'u', event: { text: 'Go' } }, ...Array.from({ length: 700 }, (_, n) => tool(n, n < 699))];
  WB.ui.batch(() => { P.log.shown.value = 'log'; P.log.entries.value = list; P.state.value = 'working'; }); await wait(400);
  const seen = () => [document.querySelectorAll('#chat-log .tool').length, document.querySelectorAll('#chat-log .spinner').length];
  const working = seen(); P.state.value = 'idle'; await wait(300); const idle = seen();
  [...document.querySelectorAll('#chat-log button')].find((each) => /^Show 300 earlier of 401$/.test(each.textContent)).click(); await wait(400);
  const more = [...seen(), document.querySelector('#chat-log .notice button')?.textContent];
  WB.ui.batch(() => { P.log.entries.value = [...list.slice(0, 5), { kind: 'permission', key: 'q', event: { id: 'q' }, answered: false }, ...list.slice(5)]; }); await wait(400);
  return { working, idle, more, question: document.querySelectorAll('#chat-log .tool').length }; })()"""


class ChatLogPageTest(unittest.TestCase):
    def test_a_long_chat_draws_its_end_and_a_tool_without_result_stops_spinning(self):
        with TicketServer() as server:
            found = look(server, '#t/101/355', LONG, frames=True)['probe']
        self.assertEqual(found['working'], [300, 1])
        self.assertEqual(found['idle'], [300, 0])
        self.assertEqual(found['more'], [600, 0, 'Show 101 earlier of 101'])
        self.assertGreaterEqual(found['question'], 696)


if __name__ == '__main__':
    unittest.main()
