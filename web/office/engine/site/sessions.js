// Every open chat runs its own copy of the mod and writes its people to its own file in the shared folder.
// This reads those files back (only the ones that changed since last time) and folds them into one office.
// A chat's file counts as open while it keeps writing; a chat that's gone quiet this long has closed.
const SESSION_TIMEOUT_MS = 3 * 60 * 1000;
const cache = new Map();
// This chat's own file is the one it last wrote, so it's taken as written rather than read back.
export async function readSessions($, folder, now, own) {
    const files = await $.fs.list(folder).catch(() => []);
    const sessions = [];
    for (const file of files) {
        if (!file.name.endsWith('.json'))
            continue;
        if (own && file.name === `${own.id}.json`) {
            if (now - own.at < SESSION_TIMEOUT_MS)
                sessions.push(own);
            continue;
        }
        const cached = cache.get(file.name);
        const session = cached && cached.modified === file.mtimeMs ? cached.session : await readSession($, `${folder}/${file.name}`);
        cache.set(file.name, { modified: file.mtimeMs, session });
        if (session && now - session.at < SESSION_TIMEOUT_MS)
            sessions.push(session);
    }
    return sessions;
}
async function readSession($, path) {
    try {
        return JSON.parse(String(await $.fs.read(path)));
    }
    catch {
        return undefined;
    }
}
// A chat that has no title yet (its first answer hasn't come back) is shown as a new chat, never by its project's
// name: every chat in a project would otherwise look the same.
export const UNTITLED_CHAT = 'New chat';
// Each chat's Claude keeps the name Claude, carries its chat's title for the hover card and log, and gets its own
// villain look from the chat's id. (Each chat also gives its Claude a small step aside of its own when it plans
// its walks; see `offset` on the worker.)
// The cat and the receptionist live in every chat's file, so only the first of each is kept.
// Every log line carries its chat's id and title, so the page can show one chat's Claude and agents on their own.
export function mergeSessions(sessions) {
    const ordered = [...sessions].sort((a, b) => a.id.localeCompare(b.id));
    const workers = [];
    const chats = [];
    let hasCat = false;
    let hasReceptionist = false;
    for (const session of ordered) {
        const chat = session.title || UNTITLED_CHAT;
        const look = hashOf(session.id);
        if (session.workers.some(w => w.kind === 'manager'))
            chats.push({ id: session.id, title: chat, project: session.project });
        for (const w of session.workers) {
            if (w.kind === 'cat') {
                if (!hasCat)
                    workers.push({ ...w, owner: session.id });
                hasCat = true;
                continue;
            }
            if (w.kind === 'receptionist') {
                if (!hasReceptionist)
                    workers.push({ ...w, owner: session.id });
                hasReceptionist = true;
                continue;
            }
            if (w.kind === 'manager') {
                workers.push({ ...w, id: `${session.id}:${w.id}`, look, chat, project: session.project, owner: session.id });
                continue;
            }
            workers.push({ ...w, id: `${session.id}:${w.id}`, chat, project: session.project });
        }
    }
    const log = ordered
        .flatMap(s => s.log.map(e => ({ ...e, chat: s.title || UNTITLED_CHAT, session: s.id })))
        .sort((a, b) => b.at - a.at)
        .slice(0, 240);
    const agents = workers.filter(w => w.kind === 'agent' && !w.isLeaving).length;
    return { workers, log, agents, chats };
}
function hashOf(text) {
    let h = 2166136261;
    for (const c of text)
        h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
}
