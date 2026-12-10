// Checks of the page's state pieces (docs/state.md), run in a real WebKit page by tests/test_state_core.py.
// An expression answering { failed: [{ name, why }], passed: [name] }.
(async () => {
  const { html, render, useState, Loaded, ActButton, Ago } = WB.ui;
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  const results = { passed: [], failed: [] };
  let unique = 0;
  const key = (name) => `test ${name} ${unique += 1}`;

  async function check(name, body) {
    try {
      await body();
      results.passed.push(name);
    } catch (error) {
      results.failed.push({ name, why: String(error?.message || error) });
    }
  }
  const expect = (value, what) => { if (!value) throw new Error(what); };
  const same = (got, wanted, what) => {
    if (JSON.stringify(got) !== JSON.stringify(wanted)) throw new Error(`${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(wanted)}`);
  };
  const box = () => document.body.appendChild(document.createElement('div'));

  await check('a resource asks once at a time', async () => {
    let calls = 0;
    const r = WB.resource(key('once'), { load: async () => { calls += 1; await wait(20); return { n: calls }; } });
    const [a, b] = await Promise.all([r.load(), r.load()]);
    same(calls, 1, 'calls');
    same(a, b, 'both answers');
    same(r.get().status, 'ready', 'status');
  });

  await check('an answer overtaken by a write is dropped', async () => {
    const r = WB.resource(key('overtaken'), { load: async () => { await wait(30); return 'old'; } });
    const asking = r.load().catch(() => undefined);
    r.set('written');
    await asking;
    await wait(40);
    same(r.get().data, 'written', 'data');
  });

  await check('watchers hear only changes', async () => {
    let answer = { a: 1 };
    const r = WB.resource(key('changes'), { load: async () => answer });
    const heard = [];
    const stop = r.watch((state) => heard.push(state.status));
    await wait(10);
    await r.reload();
    await r.reload();
    answer = { a: 2 };
    await r.reload();
    stop();
    same(heard, ['waiting', 'ready', 'ready'], 'heard');
  });

  await check('a failed refresh keeps the data, stale', async () => {
    let fail = false;
    const r = WB.resource(key('stale'), { load: async () => { if (fail) throw Object.assign(new Error('nope'), { kind: 'broken' }); return [1]; } });
    await r.load();
    fail = true;
    await r.reload().catch(() => undefined);
    same(r.get().data, [1], 'data');
    expect(r.get().stale && r.get().error.message === 'nope', 'stale with its error');
    fail = false;
    await r.reload();
    expect(!r.get().stale && !r.get().error, 'fresh again');
  });

  await check('a first load that fails is failed', async () => {
    const r = WB.resource(key('failed'), { load: async () => { throw new Error('down'); } });
    await r.load().catch(() => undefined);
    same(r.get().status, 'failed', 'status');
  });

  await check('polling carries on after failures', async () => {
    // The checking window is off screen, so the page counts as hidden, where polls rest: shown, for this check.
    Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
    let calls = 0;
    const r = WB.resource(key('poll'), { every: 10, load: async () => { calls += 1; if (calls < 3) throw new Error('blip'); return calls; } });
    const stop = r.watch(() => undefined);
    await wait(250);
    stop();
    expect(calls >= 3 && r.get().status === 'ready', `asked ${calls} times, ${r.get().status}, hidden ${document.hidden}`);
    const after = calls;
    await wait(60);
    same(calls, after, 'no polling once unwatched');
    delete document.hidden;
  });

  await check('change() is undone', async () => {
    const r = WB.resource(key('undo'), { load: async () => [1] });
    await r.load();
    const undo = r.change((list) => [...list, 2]);
    same(r.get().data, [1, 2], 'changed');
    undo();
    same(r.get().data, [1], 'undone');
  });

  await check('WB.api says what kind of failure', async () => {
    const missing = await WB.api('/api/no-such-route').catch((error) => error);
    same(missing.kind, 'notfound', 'kind of a 404');
    const offline = await WB.api('http://127.0.0.1:9/', undefined, { timeout: 2000 }).catch((error) => error);
    expect(offline.kind === 'offline' || offline.kind === 'timeout', `kind when unreachable: ${offline.kind}`);
  });

  await check('Loaded draws waiting, result, empty and failed', async () => {
    const element = box();
    let answer = null;
    let fail = false;
    const r = WB.resource(key('loaded'), { load: async () => { await wait(250); if (fail) throw new Error('broke'); return answer; } });
    answer = ['x'];
    render(html`<${Loaded} resource=${r} empty=${(list) => !list.length && 'Nothing here.'}>${(list) => html`<p class="got">${list.join()}</p>`}<//>`, element);
    await wait(60);
    expect(!element.querySelector('.skeleton'), 'no skeleton before 150 ms');
    await wait(150);
    expect(element.querySelector('.skeleton'), 'a skeleton while waiting');
    await wait(150);
    same(element.querySelector('.got')?.textContent, 'x', 'the result');
    answer = [];
    await r.reload();
    await wait(0);
    same(element.querySelector('.empty')?.textContent, 'Nothing here.', 'the empty sentence');
    fail = true;
    await r.reload().catch(() => undefined);
    await wait(0);
    expect(element.querySelector('.stale-note') && element.querySelector('.empty'), 'stale note over kept data');
    r.forget();
    await wait(300);
    expect(element.querySelector('.error-panel'), 'the error panel once nothing is kept');
    render(null, element);
    element.remove();
  });

  await check('a redraw keeps focus, typed text and the same nodes', async () => {
    const element = box();
    let setItems;
    function List() {
      const [items, set] = useState(['a', 'b']);
      setItems = set;
      return html`<ul>${items.map((item) => html`<li key=${item}>${item} <input data-item=${item} /></li>`)}</ul>`;
    }
    render(html`<${List} />`, element);
    const input = element.querySelector('[data-item="b"]');
    input.focus();
    input.value = 'typed';
    setItems(['z', 'a', 'b']);
    await wait(30);
    expect(element.querySelector('[data-item="b"]') === input, 'same node');
    expect(document.activeElement === input && input.value === 'typed', 'focus and text kept');
    render(null, element);
    element.remove();
  });

  await check('an ActButton runs once however often pressed', async () => {
    const element = box();
    let runs = 0;
    const r = WB.resource(key('act'), { load: async () => runs });
    render(html`<${ActButton} task=${async () => { runs += 1; await wait(50); }} then=${[r]} busy="Working…">Go<//>`, element);
    const button = element.querySelector('button');
    button.click();
    await wait(5);
    button.click();
    expect(button.getAttribute('aria-busy') === 'true' && button.disabled && button.textContent.includes('Working…'), 'busy while it runs');
    await wait(120);
    same(runs, 1, 'runs');
    same(r.get().data, 1, 'what it changed, asked again');
    expect(!button.disabled && button.textContent.includes('Go'), 'back once done');
    render(null, element);
    element.remove();
  });

  await check('Ago draws a time', async () => {
    const element = box();
    render(html`<${Ago} at=${Date.now() - 120000} />`, element);
    same(element.textContent, '2 minutes ago', 'text');
    render(null, element);
    element.remove();
  });

  await check('a component fill that throws fails alone', async () => {
    const slot = key('slot');
    WB.fill(slot, { id: 'bad', order: 1, component: () => { throw new Error('boom'); } });
    WB.fill(slot, { id: 'good', order: 2, component: ({ word }) => html`<b>${word}</b>` });
    const element = box();
    render(html`<${WB.ui.Slot} name=${slot} props=${{ word: 'fine' }} />`, element);
    await wait(30);
    expect(element.querySelector('.part-failed'), 'the bad one says so');
    same(element.querySelector('b')?.textContent, 'fine', 'the good one draws');
    render(null, element);
    element.remove();
  });

  return results;
})()
