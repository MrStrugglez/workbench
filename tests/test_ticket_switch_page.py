"""The new ticket page opens by default, and whoever chose the old page keeps it (docs/ticket-revamp/plan.md, phase 9):
the choice is kept in the browser as workbench.tickets.new-page; '0' is the old page, anything else (or nothing) the new."""

import shutil
import unittest

from tests.test_page import build_page_check
from tests.ticket_page import TicketServer, look

# Each look is a new browser; a frame of the same page shares its storage, so it loads the app again as a later visit would.
VISIT = """
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function visit(kept) {
  if (kept === null) localStorage.removeItem('workbench.tickets.new-page'); else localStorage.setItem('workbench.tickets.new-page', kept);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1280px;height:800px';
  frame.src = '/#t/101/355';
  document.body.append(frame);
  for (let n = 0; n < 200; n += 1) {
    await wait(100);
    const page = frame.contentDocument;
    const layout = page && page.querySelector('.layout.view-pane');
    if (layout) {
      const seen = { new: layout.classList.contains('tf-layout'), kept: localStorage.getItem('workbench.tickets.new-page') };
      frame.remove();
      return seen;
    }
  }
  frame.remove();
  return 'never loaded';
}
return { first: document.querySelector('.layout.view-pane').classList.contains('tf-layout'),
         chosenOld: await visit('0'), nothing: await visit(null), chosenNew: await visit('1') };
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class SwitchPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()

    def test_new_page_unless_you_chose_the_old(self):
        with TicketServer() as server:
            report = look(server, '#t/101/355', f'(async () => {{ {VISIT} }})()', '1512x945', seconds='1', new_page=False, timeout=120)
        self.assertEqual(report['errors'], [], report)
        seen = report['probe']
        self.assertIsInstance(seen, dict, report)
        self.assertFalse(seen['first'], 'the address chose the old page')
        self.assertEqual(seen['chosenOld'], {'new': False, 'kept': '0'}, 'chose the old page before, keeps it')
        self.assertEqual(seen['nothing'], {'new': True, 'kept': None}, 'never chose: the new page')
        self.assertEqual(seen['chosenNew'], {'new': True, 'kept': '1'})


if __name__ == '__main__':
    unittest.main()
