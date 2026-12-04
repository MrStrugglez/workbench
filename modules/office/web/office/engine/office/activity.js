// Turns a tool call into plain words for the hover card and the activity log, with an emoji and a category.
export function nameFromSpawn(name, prompt, description, type) {
    return name ?? /You are ([A-Z][a-z]+)/.exec(prompt)?.[1] ?? description.split(' ')[0] ?? type;
}
export const fileName = (path) => (typeof path === 'string' ? (path.split('/').pop() ?? path) : 'a file');
export const clip = (value, length = 70) => {
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    return text.length > length ? `${text.slice(0, length)}…` : text;
};
export const act = (icon, category, doing, did, target = '') => ({ icon, category, doing, did, target });
const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
const IMAGE_IN_COMMAND = /(?:^|[\s='"])(\/[^\s'"=]+\.(?:png|jpe?g|gif|webp|svg))(?=$|[\s'"])/gi;
// The image a tool call looked at or made, as a full path, so the log can show it: the file read or written, or
// the last image path a shell command names (where a screenshot or render is usually written).
function imageOf(tool, input) {
    if (typeof input.file_path === 'string' && IMAGE.test(input.file_path) && input.file_path.startsWith('/'))
        return input.file_path;
    if ((tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string')
        return [...input.command.matchAll(IMAGE_IN_COMMAND)].pop()?.[1];
    return undefined;
}
export function describeActivity(tool, input) {
    const activity = describe(tool, input);
    const image = imageOf(tool, input);
    return image ? { ...activity, image } : activity;
}
// What a tool call amounts to, in plain words: an emoji and category for the log's badge, "Reading"/"Read" for the
// hover card and the log, and the thing it acted on, shown in bold.
function describe(tool, input) {
    switch (tool) {
        case 'Read': return act('📖', 'read', 'Reading', 'Read', fileName(input.file_path));
        case 'Edit': return act('✏️', 'edit', 'Editing', 'Edited', fileName(input.file_path));
        case 'Write': return act('📝', 'edit', 'Writing', 'Wrote', fileName(input.file_path));
        case 'NotebookEdit': return act('✏️', 'edit', 'Editing', 'Edited', fileName(input.notebook_path));
        case 'Grep': return act('🔍', 'search', 'Searching the code for', 'Searched the code for', `"${clip(input.pattern, 40)}"`);
        case 'Glob': return act('🗂️', 'search', 'Looking for files', 'Looked for files', clip(input.pattern, 40));
        case 'Bash': return shellActivity(input);
        case 'PowerShell': return shellActivity(input);
        case 'SubagentHandback': return act('📜', 'plan', 'Handing in', 'Handed in', 'its report');
        case 'StructuredOutput': return act('📜', 'plan', 'Handing in', 'Handed in', 'its findings');
        case 'WebSearch': return act('🌐', 'web', 'Searching the web for', 'Searched the web for', clip(input.query));
        case 'WebFetch': return act('🔗', 'web', 'Reading', 'Read', clip(typeof input.url === 'string' ? input.url.replace(/^https?:\/\//, '') : '', 50));
        case 'Agent': return act('📨', 'agent', 'Sending an agent to', 'Sent an agent to', clip(input.description));
        case 'Workflow': return act('👥', 'agent', 'Starting', 'Started', 'a team workflow');
        case 'SendMessage': return act('💬', 'talk', 'Messaging', 'Messaged', clip(input.to, 30) || 'an agent');
        case 'AskUserQuestion': return act('❓', 'talk', 'Asking', 'Asked', 'you a question');
        case 'TodoWrite': return act('✅', 'plan', 'Updating', 'Updated', 'the plan');
        case 'Skill': return act('🧰', 'plan', 'Using', 'Used', `the ${clip(input.skill, 30)} skill`);
        case 'ToolSearch': return act('🧩', 'other', 'Loading', 'Loaded', 'more tools');
        default:
            if (tool.startsWith('Task'))
                return act('📋', 'plan', 'Updating', 'Updated', 'the task list');
            return act('🛠️', 'other', 'Using', 'Used', tool.replace(/^mcp__/, '').replace(/__/g, ' '));
    }
}
// The comings and goings the log shows alongside tool calls.
export const ARRIVED = { icon: '🚪', category: 'arrive', doing: 'Clocking in', did: 'Clocked in', target: 'at reception' };
export const CAME_BACK = { icon: '🚪', category: 'arrive', doing: 'Coming back', did: 'Came back', target: 'to the office' };
export const FINISHED = { icon: '👋', category: 'leave', doing: 'Clocking out', did: 'Finished up and', target: 'clocked out' };
export const ON_BREAK = { icon: '🍵', category: 'rest', doing: 'Taking tea', did: 'Took tea', target: 'in the garden' };
export const OVERSEEING = { icon: '👑', category: 'rest', doing: 'Watching', did: 'Took the throne', target: 'to watch the agents' };
export const OVERSEEING_COUNCIL = { icon: '📜', category: 'rest', doing: 'Chairing', did: 'Took the head of the council table', target: 'with the agents' };
export const SENT_HOME = { icon: '🏠', category: 'leave', doing: 'Heading home', did: 'Was sent home', target: 'by you' };
export const demoActivity = (what) => ({ icon: '🎬', category: 'rest', doing: 'Showing off', did: 'Was sent to show off:', target: what });
// What a command from the page came to: its output, or why it couldn't run.
export const commandOutcome = (name, text, isDone) => {
    const said = text.replace(/\s+/g, ' ').trim();
    return {
        icon: isDone ? '📟' : '⚠️',
        category: 'talk',
        doing: isDone ? 'Running' : 'Trying to run',
        did: isDone ? `/${name} said:` : `Couldn't run /${name}:`,
        target: said.length > 140 ? `${said.slice(0, 140)}…` : said,
    };
};
export const commandFromYou = (text) => ({ icon: '⌨️', category: 'talk', doing: 'Running your command', did: 'Ran your command', target: text.length > 90 ? `${text.slice(0, 90)}…` : text });
export const messageFromYou = (text) => ({ icon: '✉️', category: 'talk', doing: 'Reading your message', did: 'Got a message from you:', target: text.length > 90 ? `${text.slice(0, 90)}…` : text });
const READERS = new Set(['cat', 'head', 'tail', 'sed', 'wc', 'nl', 'less', 'more', 'awk', 'jq', 'diff', 'stat', 'file']);
const SEARCHERS = new Set(['grep', 'rg', 'ag', 'find', 'fd', 'ls', 'tree', 'which']);
const NETWORK = new Set(['curl', 'wget', 'gh', 'glab', 'ssh', 'scp']);
const GIT_READING = new Set(['diff', 'log', 'show', 'status', 'blame', 'branch', 'rev-parse', 'merge-base', 'ls-files', 'grep', 'shortlog', 'describe']);
export function shellKind(command) {
    const text = command.trim().replace(/^(cd\s+[^;&]+(&&|;)\s*)+/, '');
    if (/\bsed\s+-i\b|<<\s*'?EOF|\bcat\s*>|\btee\b|(^|[^2&])>\s*[\w./~$]/.test(text))
        return 'edit';
    const words = text.split(/\s+/);
    const first = (words[0] ?? '').replace(/^.*\//, '');
    if (first === 'git') {
        const sub = words.slice(1).find(w => !w.startsWith('-') && !w.startsWith('/') && !w.startsWith('~')) ?? '';
        return GIT_READING.has(sub) ? 'read' : 'edit';
    }
    if (READERS.has(first))
        return 'read';
    if (SEARCHERS.has(first))
        return 'search';
    if (NETWORK.has(first))
        return 'web';
    return 'run';
}
function shellActivity(input) {
    const what = clip(input.description || input.command);
    switch (shellKind(String(input.command ?? ''))) {
        case 'read': return act('📖', 'read', 'Reading', 'Read', what);
        case 'search': return act('🔍', 'search', 'Searching', 'Searched', what);
        case 'edit': return act('✏️', 'edit', 'Changing files:', 'Changed files:', what);
        case 'web': return act('🌐', 'web', 'Reaching out:', 'Reached out:', what);
        case 'run': return act('⚙️', 'run', 'Running', 'Ran', what);
    }
}
