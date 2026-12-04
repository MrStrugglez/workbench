// Runs the agent-office mod's page inside Workbench. The page asks a server for its drawing files (office.svg,
// people.json, log.json) and a few commands; here they're answered in the page itself, from driver.js, so nothing
// runs while the Office view is closed. Controls that only make sense in the mod (new chats, sending a Claude home,
// closing the office) are hidden by host.css.

import { drawOffice, drawingKey, hoverCards } from './engine/draw/office.js';
import { drawRoomGuide } from './engine/draw/guide.js';
import { drawScene } from './engine/draw/scene.js';
import { VERSION } from './engine/version.js';
import { clearLog, demoFor, refresh, snapshot, tick } from './driver.js';

const REFRESH_MS = 2000;
const TICK_MS = 2000;
const LIGHT_STEP_MS = 10 * 60 * 1000;

const files = new Map();
let lastDrawingKey = '';

function publish(path, text) {
  const known = files.get(path);
  if (known && known.text === text) return;
  files.set(path, { text, tag: `"${(known ? Number(known.tag.slice(1, -1)) : 0) + 1}"` });
}

function redraw() {
  const now = Date.now();
  const office = snapshot();
  publish('people.json', JSON.stringify(hoverCards(office.workers, now)));
  publish('log.json', JSON.stringify({ agents: office.agents, chats: office.chats, entries: office.log }));
  const key = `${Math.floor(now / LIGHT_STEP_MS)}:${drawingKey(office.workers)}`;
  if (key === lastDrawingKey) return;
  lastDrawingKey = key;
  publish('office.svg', drawOffice(office.workers, now, VERSION));
}

// What the page fetches, answered from the files above.

const realFetch = window.fetch.bind(window);
const ok = (body, type = 'application/json') => new Response(body, { status: 200, headers: { 'Content-Type': type, Date: new Date().toUTCString() } });

window.fetch = async (input, options = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const name = url.replace(/^.*\/office\//, '').replace(/^\.\//, '').split('?')[0];
  const file = files.get(name);
  if (file) {
    const sent = new Headers(options.headers || {}).get('If-None-Match');
    if (sent === file.tag) return new Response(null, { status: 304, headers: { Date: new Date().toUTCString() } });
    const response = ok(file.text, name.endsWith('.svg') ? 'image/svg+xml' : 'application/json');
    response.headers.set('ETag', file.tag);
    return response;
  }
  if (name === 'api/chats') return ok(JSON.stringify({ headless: [], projects: [] }));
  if (name === 'api/command') {
    const body = JSON.parse(options.body || '{}');
    const isDone = body.action === 'demo' && demoFor(body.chat, body.text, Date.now());
    if (isDone) redraw();
    return isDone ? ok('{}') : new Response('', { status: 400 });
  }
  if (name === 'api/clear-log') {
    clearLog(Date.now());
    redraw();
    return ok('{}');
  }
  if (name.startsWith('api/')) return new Response('', { status: 404 });
  return realFetch(input, options);
};

// The building and its room guide are drawn once.
const asPicture = (svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
document.getElementById('scene').src = asPicture(drawScene());
document.getElementById('guide').src = asPicture(drawRoomGuide());

async function follow() {
  try {
    await refresh();
    redraw();
  } catch {
  }
}

await follow();
setInterval(follow, REFRESH_MS);
setInterval(() => { tick(Date.now()); redraw(); }, TICK_MS);

const page = document.createElement('script');
page.src = `mod-office.js?v=${VERSION}`;
document.body.append(page);
