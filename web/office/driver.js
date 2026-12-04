// Moves the office's people from its own feed (/api/office, separate from the dashboard's), the way the agent-office mod moves them from Claude Code's
// events: each agent (a Workbench, VS Code or terminal chat) is one chat with its own Claude, its subagents walk in
// at reception and clock out when they finish, and the cat and Vera keep the office going in between.

import { ARRIVED, CAME_BACK, FINISHED, ON_BREAK, OVERSEEING, OVERSEEING_COUNCIL, describeActivity, nameFromSpawn } from './engine/office/activity.js';
import { moveWorker } from './engine/office/movement.js';
import {
  CAT_ID, MANAGER_ID, RECEPTIONIST_ID, brief, chooseStation, demo, ensureWorker, hasAgentsOut, markBusy, noteActivity,
  overseeingStation, pruneLeft, rest, setInTurn, setOffset, wander,
} from './engine/office/routine.js';
import { colourOf } from './engine/draw/people.js';
import { mergeSessions } from './engine/site/sessions.js';

const WINDOW_MS = 60 * 60 * 1000;
const FIRST_LOOK_BACK_MS = 60 * 1000;
const STILL_ABOUT_MS = 5 * 60 * 1000;
const LOG_LENGTH = 120;
const OFFICE_ID = '!office';

const chats = new Map();
const finished = new Set();
let since = Date.now() - FIRST_LOOK_BACK_MS;
let clearedAt = 0;

const claudeOffset = (id) => {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return ((h % 5) - 2) * 5;
};

function chatFor(id, now) {
  if (!chats.has(id)) chats.set(id, { id, at: now, project: '', title: '', workers: [], log: [], busy: new Set() });
  return chats.get(id);
}

const office = chatFor(OFFICE_ID, Date.now());
office.workers = ensureWorker(ensureWorker([], CAT_ID, 'Cat', 'cat', Date.now()), RECEPTIONIST_ID, 'Vera', 'receptionist', Date.now());

function withClaude(chat, list, now) {
  return setOffset(ensureWorker(list, MANAGER_ID, 'Claude', 'manager', now), MANAGER_ID, claudeOffset(chat.id));
}

function logEvent(chat, id, activity, at) {
  const worker = chat.workers.find((w) => w.id === id);
  if (!worker) return;
  const { image, ...words } = activity;
  chat.log = [{ at, name: worker.name, colour: colourOf(worker), ...words }, ...chat.log].slice(0, LOG_LENGTH);
}

// A tool call before this one has finished by now; its worker isn't busy with it any more.
function settle(chat, id, at) {
  if (!chat.busy.delete(id)) return;
  chat.workers = markBusy(chat.workers, id, -1, at);
}

// Applying the feed

function turnStarted(chat, at) {
  const before = chat.workers.find((w) => w.id === MANAGER_ID);
  const wasAway = !before || before.isLeaving;
  const ensured = setInTurn(markBusy(withClaude(chat, chat.workers, at), MANAGER_ID, 0, at), MANAGER_ID, true);
  chat.workers = wasAway ? rest(ensured, MANAGER_ID, at) : ensured;
  if (wasAway) logEvent(chat, MANAGER_ID, CAME_BACK, at);
}

function toolCalled(chat, id, kind, tool, input, at) {
  settle(chat, id, at);
  const activity = describeActivity(tool, input || {});
  const list = kind === 'manager' ? withClaude(chat, chat.workers, at) : chat.workers;
  if (!list.some((w) => w.id === id)) return;
  const station = chooseStation(list, id, tool, kind, String(input?.command ?? ''));
  chat.workers = noteActivity(markBusy(moveWorker(list, id, station, at), id, 1, at), id, `${activity.doing} ${activity.target}`.trim());
  chat.busy.add(id);
  logEvent(chat, id, activity, at);
}

function turnEnded(chat, at) {
  settle(chat, MANAGER_ID, at);
  if (!chat.workers.some((w) => w.id === MANAGER_ID)) return;
  const isOverseeing = hasAgentsOut(chat.workers);
  const isChairing = isOverseeing && overseeingStation(chat.workers) === 'boss-council';
  const done = setInTurn(chat.workers, MANAGER_ID, false);
  chat.workers = isOverseeing ? moveWorker(done, MANAGER_ID, overseeingStation(done), at) : rest(done, MANAGER_ID, at, true);
  logEvent(chat, MANAGER_ID, isChairing ? OVERSEEING_COUNCIL : isOverseeing ? OVERSEEING : ON_BREAK, at);
}

function subagentArrived(chat, subagent, at) {
  const id = `agent-${subagent.id}`;
  const name = nameFromSpawn(undefined, '', subagent.title || '', subagent.type || 'Agent') || 'Agent';
  const arrived = moveWorker(ensureWorker(chat.workers, id, name, 'agent', at), id, 'reception', at);
  chat.workers = setInTurn(brief(arrived, id, subagent.title || '', ''), id, true);
  logEvent(chat, id, ARRIVED, at);
}

function subagentFinished(chat, subagent, at) {
  const id = `agent-${subagent.id}`;
  finished.add(subagent.id);
  settle(chat, id, at);
  if (!chat.workers.some((w) => w.id === id)) return;
  chat.workers = moveWorker(setInTurn(chat.workers, id, false), id, 'exit', at, true);
  logEvent(chat, id, FINISHED, at);
}

// The feed's moments, in order, each applied at the time it happened (the drawing works out where everyone is by
// now from when they set off).
function follow(agent, now) {
  const isNew = !chats.has(agent.id);
  const isAbout = agent.state !== 'idle' || now - (agent.lastAt || 0) < STILL_ABOUT_MS;
  if (isNew && !isAbout) return;

  const chat = chatFor(agent.id, now);
  chat.at = now;
  chat.title = agent.title;
  chat.project = [(agent.cwd || '').split('/').pop(), agent.source].filter(Boolean).join(' · ');
  if (isNew) {
    chat.workers = rest(withClaude(chat, [], now), MANAGER_ID, now);
    if (agent.state === 'idle') chat.workers = chat.workers.map((w) => (w.id === MANAGER_ID ? { ...w, lastActiveAt: agent.lastAt || now } : w));
  }

  const moments = (agent.events || []).map(([at, kind, tool, input]) => ({ at, apply: () => {
    if (kind === 'start') turnStarted(chat, at);
    if (kind === 'tool') toolCalled(chat, MANAGER_ID, 'manager', tool, input, at);
    if (kind === 'end') turnEnded(chat, at);
  } }));
  for (const subagent of agent.subagents || []) {
    const id = `agent-${subagent.id}`;
    const isDone = subagent.state === 'done';
    if (finished.has(subagent.id)) continue;
    if (!chat.workers.some((w) => w.id === id)) {
      if (isDone) { finished.add(subagent.id); continue; }
      moments.push({ at: Math.max(subagent.startedAt || now, since), apply: () => subagentArrived(chat, subagent, Math.max(subagent.startedAt || now, since)) });
    }
    for (const [at, kind, tool, input] of subagent.events || []) {
      if (kind === 'tool') moments.push({ at, apply: () => toolCalled(chat, id, 'agent', tool, input, at) });
    }
    if (isDone) moments.push({ at: subagent.lastAt || now, apply: () => subagentFinished(chat, subagent, subagent.lastAt || now) });
  }
  moments.sort((a, b) => a.at - b.at).forEach((moment) => moment.apply());
}

export async function refresh() {
  const response = await fetch(`/api/office?window=${WINDOW_MS}&since=${since}`, { cache: 'no-store' });
  if (!response.ok) return;
  const { agents, now } = await response.json();
  for (const agent of agents) follow(agent, now);
  since = Math.max(since, ...agents.flatMap((a) => [a.lastAt || 0, ...(a.subagents || []).map((s) => s.lastAt || 0)]));
}

// Every couple of seconds: everyone carries on with their routine, and chats whose Claude has gone home close.
export function tick(now) {
  const others = [...chats.values()].filter((c) => c.id !== OFFICE_ID).flatMap((c) => c.workers.filter((w) => w.kind === 'agent'));
  const staff = wander([...pruneLeft(office.workers, now), ...others], now);
  office.workers = staff.filter((w) => w.kind === 'cat' || w.kind === 'receptionist');
  for (const chat of chats.values()) {
    if (chat.id === OFFICE_ID) continue;
    chat.workers = wander(pruneLeft(chat.workers, now), now);
    if (chat.workers.length === 0) chats.delete(chat.id);
  }
  office.at = now;
}

export function demoFor(chatId, what, now) {
  const chat = chats.get(chatId);
  if (!chat) return false;
  const [who, action] = what.split(':');
  const id = who === 'cat' ? CAT_ID : who === 'vera' ? RECEPTIONIST_ID : MANAGER_ID;
  chat.workers = demo(chat.workers, id, action, now);
  return true;
}

export function clearLog(now) {
  clearedAt = now;
}

// The office as the mod's page reads it: everyone in one list, and the activity feed.
export function snapshot() {
  const merged = mergeSessions([...chats.values()].map((chat) => ({ ...chat, log: chat.log.filter((e) => e.at > clearedAt) })));
  return { ...merged, log: merged.log.filter((e) => e.at > clearedAt) };
}
