// The office page. It shows the building as a fixed background and polls for three files the mod writes:
// office.svg (the people, redrawn only when someone moves), people.json (what each person's hover card says)
// and log.json (the activity feed).

const PAGE_VERSION = new URL(document.currentScript.src).searchParams.get('v')

const office = document.getElementById('office')

// Motion: Full plays every light, fire, fish and fan in the building; Lite shows the building as a still picture and
// drops people's glow, which keeps a phone smooth. Phones and tablets start in Lite. The choice is kept per device.
const MOTION_KEY = 'officeMotion'
const isTouchDevice = matchMedia('(pointer: coarse)').matches
const isLite = (localStorage.getItem(MOTION_KEY) || (isTouchDevice ? 'lite' : 'full')) === 'lite'
document.body.classList.toggle('lite', isLite)

// Zoom: the mouse wheel (or a trackpad pinch) zooms in and out around the pointer, dragging pans while zoomed in,
// and double-click or the 1:1 button goes back to the whole office. Panning stops at the office's edges.
// On a phone the office scrolls natively and two fingers pinch-zoom it (see pinchZoom); the browser's own page zoom
// is turned off there so the buttons stay at the screen's edges.
const stage = document.getElementById('stage')
const zoomReset = document.getElementById('zoom-reset')
const view = { zoom: 1, x: 0, y: 0 }
const MAX_ZOOM = 4
const phone = matchMedia('(max-width: 1100px)')
const isPhoneLayout = () => phone.matches

// On a phone the stage is sized to cover the screen (like background-size: cover), so the office always reaches every
// edge; the first time, the view starts centred on the middle of the office.
const OFFICE_W = 612
const OFFICE_H = 352
let isCentred = false
let phoneZoom = 1

function fitStage() {
  if (!phone.matches) { stage.style.width = ''; stage.style.height = ''; isCentred = false; return }
  const scale = Math.max(office.clientWidth / OFFICE_W, office.clientHeight / OFFICE_H) * phoneZoom
  stage.style.width = OFFICE_W * scale + 'px'
  stage.style.height = OFFICE_H * scale + 'px'
  if (isCentred) return
  office.scrollLeft = (stage.offsetWidth - office.clientWidth) / 2
  office.scrollTop = (stage.offsetHeight - office.clientHeight) / 2
  isCentred = true
}

// Pinching on a phone: the stage grows or shrinks around the point between the two fingers, and the browser's own
// scrolling pans it. The 1:1 button shows while zoomed in.
let pinch = null
const fingers = e => {
  const [a, b] = e.touches
  return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
}

function zoomPhoneAt(zoom, x, y) {
  const fx = (office.scrollLeft + x) / stage.offsetWidth
  const fy = (office.scrollTop + y) / stage.offsetHeight
  phoneZoom = Math.min(Math.max(zoom, 1), MAX_ZOOM)
  fitStage()
  office.scrollLeft = fx * stage.offsetWidth - x
  office.scrollTop = fy * stage.offsetHeight - y
  zoomReset.hidden = phoneZoom <= 1.01
}

// While the fingers move, the stage is only scaled as a picture (the graphics chip does that for free); it's resized
// and redrawn at the new size once, when they let go. Resizing it on every move redrew the whole office each time.
office.addEventListener('touchstart', e => {
  if (e.touches.length !== 2) return
  const start = fingers(e)
  const box = office.getBoundingClientRect()
  pinch = { ...start, zoom: phoneZoom, scale: 1, originX: office.scrollLeft + start.x - box.left, originY: office.scrollTop + start.y - box.top, left: box.left, top: box.top }
  stage.style.transformOrigin = pinch.originX + 'px ' + pinch.originY + 'px'
}, { passive: true })
office.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2 || !isPhoneLayout()) return
  e.preventDefault()
  const now = fingers(e)
  const zoom = Math.min(Math.max(pinch.zoom * now.distance / pinch.distance, 1), MAX_ZOOM)
  pinch.scale = zoom / pinch.zoom
  stage.style.transform = 'scale(' + pinch.scale + ')'
}, { passive: false })
office.addEventListener('touchend', e => {
  if (!pinch || e.touches.length >= 2) return
  const { zoom, scale, x, y, left, top } = pinch
  pinch = null
  stage.style.transform = ''
  stage.style.transformOrigin = ''
  if (scale !== 1) zoomPhoneAt(zoom * scale, x - left, y - top)
})
document.addEventListener('gesturestart', e => e.preventDefault())

fitStage()
addEventListener('resize', fitStage)
phone.addEventListener('change', fitStage)
if (window.visualViewport) visualViewport.addEventListener('resize', fitStage)

// Mice and trackpads can send events faster than the screen redraws: work done per event is put off to the next frame,
// once, so the page never lays out more often than it can show.
function oncePerFrame(work) {
  let isQueued = false
  return () => {
    if (isQueued) return
    isQueued = true
    requestAnimationFrame(() => { isQueued = false; work() })
  }
}

function clampView(width, height) {
  view.zoom = Math.min(Math.max(view.zoom, 1), MAX_ZOOM)
  view.x = Math.min(0, Math.max(width - width * view.zoom, view.x))
  view.y = Math.min(0, Math.max(height - height * view.zoom, view.y))
}

function applyView() {
  clampView(office.clientWidth, office.clientHeight)
  const isZoomed = view.zoom > 1.001
  stage.style.transform = isZoomed ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : ''
  office.classList.toggle('zoomed', isZoomed)
  if (zoomReset.hidden === isZoomed) zoomReset.hidden = !isZoomed
}

function zoomAt(box, clientX, clientY, factor) {
  const px = clientX - box.left
  const py = clientY - box.top
  const zoom = Math.min(Math.max(view.zoom * factor, 1), MAX_ZOOM)
  view.x = px - (px - view.x) * (zoom / view.zoom)
  view.y = py - (py - view.y) * (zoom / view.zoom)
  view.zoom = zoom
  clampView(office.clientWidth, office.clientHeight)
}

function resetView() {
  view.zoom = 1
  view.x = 0
  view.y = 0
  applyView()
}

// Each wheel step is kept and they're all applied in order on the next frame, so the zoom lands exactly where it
// would have stepping one event at a time.
const wheelSteps = []
const applyWheelSteps = oncePerFrame(() => {
  const box = office.getBoundingClientRect()
  for (const [x, y, factor] of wheelSteps.splice(0)) zoomAt(box, x, y, factor)
  applyView()
})

office.addEventListener('wheel', e => {
  if (isPhoneLayout()) return
  e.preventDefault()
  wheelSteps.push([e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))])
  applyWheelSteps()
}, { passive: false })

const applyViewSoon = oncePerFrame(applyView)

office.addEventListener('mousedown', e => {
  if (e.button !== 0 || view.zoom <= 1.001) return
  e.preventDefault()
  const start = { x: e.clientX, y: e.clientY, viewX: view.x, viewY: view.y }
  office.classList.add('panning')
  const move = ev => {
    view.x = start.viewX + ev.clientX - start.x
    view.y = start.viewY + ev.clientY - start.y
    applyViewSoon()
  }
  const stop = () => {
    office.classList.remove('panning')
    removeEventListener('mousemove', move)
    removeEventListener('mouseup', stop)
  }
  addEventListener('mousemove', move)
  addEventListener('mouseup', stop)
})

office.addEventListener('dblclick', resetView)
zoomReset.addEventListener('click', e => {
  e.stopPropagation()
  if (isPhoneLayout()) { zoomPhoneAt(1, office.clientWidth / 2, office.clientHeight / 2); isCentred = false; fitStage(); return }
  resetView()
})
addEventListener('resize', applyView)

// On narrow screens the activity panel is a drawer: the button opens and closes it, a tap on the office closes it.
const drawer = document.getElementById('drawer')
const setDrawer = isOpen => { document.body.classList.toggle('drawer-open', isOpen); setMenu(false) }
drawer.addEventListener('click', () => setDrawer(true))
document.getElementById('log-close').addEventListener('click', () => setDrawer(false))
office.addEventListener('click', () => setDrawer(false))

// The menu: motion, clearing the log and closing the office. It closes on a tap anywhere else or Esc.
const menu = document.getElementById('menu')
const menuButton = document.getElementById('menu-button')
function setMenu(isOpen) {
  menu.hidden = !isOpen
  menuButton.setAttribute('aria-expanded', String(isOpen))
}
menuButton.addEventListener('click', event => { event.stopPropagation(); setMenu(menu.hidden) })
document.addEventListener('click', event => { if (!menu.hidden && !menu.contains(event.target)) setMenu(false) })
document.addEventListener('keydown', event => { if (event.key === 'Escape') setMenu(false) })

document.getElementById('motion-label').textContent = isLite ? 'Motion: Lite (tap for Full)' : 'Motion: Full (tap for Lite)'
document.getElementById('motion-toggle').addEventListener('click', () => {
  localStorage.setItem(MOTION_KEY, isLite ? 'full' : 'lite')
  location.reload()
})

// Closing the office from here does what /close_office does: every chat stops serving and drawing it.
let isClosed = false
document.getElementById('close-office').addEventListener('click', async () => {
  setMenu(false)
  if (!confirm('Close the office for every chat? /open_office in any chat opens it again.')) return
  const response = await fetch('api/close-office', { method: 'POST' }).catch(() => null)
  if (response && response.status === 401) { location.href = 'login'; return }
  if (!response || !response.ok) { alert('Could not reach the office.'); return }
  isClosed = true
  document.getElementById('closed').hidden = false
})
let last = ''
let lastLog = ''
let lastPeople = ''
let mouse = null
let entries = []
const card = document.getElementById('card')
const list = document.getElementById('entries')
const panel = document.getElementById('log')
const grip = document.getElementById('grip')

// Dragging the panel's left edge sets its width, which the browser remembers for next time.
const setPanelWidth = width => { panel.style.width = Math.min(Math.max(width, 300), innerWidth * 0.6) + 'px' }
setPanelWidth(Number(localStorage.getItem('officeLogWidth')) || 400)
grip.addEventListener('mousedown', e => {
  e.preventDefault()
  grip.classList.add('dragging')
  document.body.classList.add('resizing')
  let x = null
  const resize = oncePerFrame(() => setPanelWidth(innerWidth - x))
  const move = ev => { x = ev.clientX; resize() }
  const stop = () => {
    if (x !== null) setPanelWidth(innerWidth - x)
    grip.classList.remove('dragging')
    document.body.classList.remove('resizing')
    localStorage.setItem('officeLogWidth', parseInt(panel.style.width))
    removeEventListener('mousemove', move)
    removeEventListener('mouseup', stop)
  }
  addEventListener('mousemove', move)
  addEventListener('mouseup', stop)
})

function ago(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  return s < 5 ? 'now' : s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : Math.floor(s / 3600) + 'h'
}

// Each kind of action has a colour for its badge; the chips at the top filter the feed to one kind.
const KINDS = {
  read: { colour: '#5fa8ff', label: '📖 Reading' },
  edit: { colour: '#f0b429', label: '✏️ Editing' },
  search: { colour: '#8fb8ff', label: '🔍 Searching' },
  run: { colour: '#3dd68c', label: '⚙️ Commands' },
  web: { colour: '#3fc6d9', label: '🌐 Web' },
  agent: { colour: '#b48cff', label: '📨 Agents' },
  plan: { colour: '#2ec4b6', label: '✅ Planning' },
  talk: { colour: '#ff7eb6', label: '💬 Talking' },
  other: { colour: '#a59f94', label: '' },
  arrive: { colour: '#9fd8a8', label: '🚪 Comings & goings' },
  leave: { colour: '#a59f94', label: '' },
  rest: { colour: '#c9b8ff', label: '' },
}
const CODE_TARGETS = new Set(['read', 'edit', 'run', 'search'])
const seen = new Set()
let only = null

const filters = document.getElementById('filters')
for (const [kind, { colour, label }] of Object.entries(KINDS)) {
  if (!label) continue
  const chip = document.createElement('button')
  chip.className = 'chip'
  chip.textContent = label
  chip.style.setProperty('--k', colour)
  chip.addEventListener('click', () => {
    only = only === kind ? null : kind
    for (const c of filters.children) c.classList.toggle('on', c === chip && only !== null)
    renderLog()
  })
  filters.append(chip)
}

const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node }
const matchesKind = e => !only || e.category === only || (only === 'arrive' && (e.category === 'leave' || e.category === 'rest'))
const matches = e => matchesKind(e) && (tab === ALL || tab === NEW || e.session === tab)
// Writing the same text again still costs a style and layout pass, so unchanged text is left alone.
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text }
const keyOf = e => e.at + e.name + (e.did || e.text) + e.target

// Puts exactly these nodes in parent, in order, moving only the ones out of place: nodes already in the right spot
// stay untouched, so they don't repaint or restart their animations.
function setChildren(parent, nodes) {
  let at = parent.firstChild
  for (const node of nodes) {
    if (node === at) { at = at.nextSibling; continue }
    parent.insertBefore(node, at)
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next }
}

// The feed: consecutive actions by the same person within a few minutes share one card under their name,
// each action a line with its emoji badge, what they did, the thing they did it to in bold, and how long ago.
// Something new unfolds into the list from the top: a new line opens up inside its person's card, and a whole card
// only does so when that person has just started a new run. Nothing animates on the first load.
// Lines and cards are kept between renders and only what changed is touched; the times tick in place.
let isFirstRender = true
let areToastsMuted = false
const lineNodes = new Map()
const placedKeys = new Set()
const emptyNote = el('div', 'empty')
let clocks = []

function renderLog() {
  const keep = list.scrollTop
  const shown = entries.filter(matches)
  clocks = []
  placedKeys.clear()
  const cards = runsOf(shown).map(placeRun)
  if (shown.length === 0) {
    setText(emptyNote, only ? 'Nothing of that kind yet.' : tab !== ALL ? 'Nothing from this chat yet.' : 'Nothing has happened yet.')
    cards.push(emptyNote)
  }
  setChildren(list, cards)
  forgetGone()
  isFirstRender = false
  list.scrollTop = keep
  refreshTimes()
}

function runsOf(shown) {
  const runs = []
  let run = null
  for (const e of shown) {
    const oldest = run && run[run.length - 1]
    const sameRun = oldest && oldest.name === e.name && (oldest.session || '') === (e.session || '') && oldest.at - e.at < 180000
    if (!sameRun) runs.push(run = [])
    run.push(e)
  }
  return runs
}

// A card is known by its oldest line, which stays put while newer lines join the run above it.
let groupCards = new Map()
let nextGroupCards = new Map()

function placeRun(run) {
  const newest = run[0]
  const groupKey = keyOf(run[run.length - 1])
  const isTwin = nextGroupCards.has(groupKey)
  const group = (!isTwin && groupCards.get(groupKey)) || personCard(newest)
  if (!isTwin) nextGroupCards.set(groupKey, group)
  if (group.card.style.getPropertyValue('--c') !== newest.colour) group.card.style.setProperty('--c', newest.colour)
  clocks.push([group.when, newest.at])

  const lines = run.map(lineFor)
  setChildren(group.card, [group.head, ...lines.map(l => l.line)])
  if (!isFirstRender) {
    if (!areToastsMuted) for (const l of lines) if (l.isNew && l.imp) toast(l.e, l.imp)
    if (lines.every(l => l.isNew)) markNew(group.card)
    else lines.filter(l => l.isNew).forEach(l => markNew(l.line))
  }
  return group.card
}

function lineFor(e) {
  const key = keyOf(e)
  const json = JSON.stringify(e)
  let kept = lineNodes.get(key)
  // Two identical entries each need their own line, as one node can only be in one place.
  const isTwin = kept && placedKeys.has(key)
  placedKeys.add(key)
  if (!kept || kept.json !== json || isTwin) {
    const line = actionLine(e)
    kept = { line, json, time: line.querySelector('.t') }
    if (!isTwin) lineNodes.set(key, kept)
  } else if (!kept.line.isConnected) {
    kept.line.classList.remove('new')
  }
  clocks.push([kept.time, e.at])
  const isNew = !seen.has(key)
  seen.add(key)
  return { line: kept.line, isNew, e, imp: importance(e) }
}

// The unfold (and a big line's ping) plays once; the class comes off afterwards so moving the node later doesn't
// play it again.
function markNew(node) {
  node.classList.add('new')
  node.addEventListener('animationend', function done(event) {
    if (event.target !== node || node.getAnimations().some(a => a.playState === 'running')) return
    node.classList.remove('new')
    node.removeEventListener('animationend', done)
  })
}

// Only entries still in the log are remembered, so nothing grows over a long session.
function forgetGone() {
  const current = new Set(entries.map(keyOf))
  for (const key of seen) if (!current.has(key)) seen.delete(key)
  for (const key of lineNodes.keys()) if (!current.has(key)) lineNodes.delete(key)
  groupCards = nextGroupCards
  nextGroupCards = new Map()
}

function refreshTimes() {
  for (const [node, at] of clocks) setText(node, ago(at))
}

function personCard(e) {
  const card = el('div', 'group')
  const head = el('div', 'head')
  const person = el('div', 'person')
  person.append(el('div', 'who-name', e.name))
  if (e.chat) person.append(el('div', 'chat', e.chat))
  const when = el('div', 'when', ago(e.at))
  head.append(el('div', 'avatar', e.name.charAt(0).toUpperCase()), person, when)
  return { card, head, when }
}

// The moments worth noticing: someone arriving or leaving, a break, a job handed in, a new agent, a question for
// you, your own messages and demos. They get a bold, tinted line with a tag in the log, and a notice over the office.
function importance(e) {
  const c = e.category
  if (e.icon === '🎬') return { tag: 'DEMO', tone: '#ffcf3a' }
  if (e.icon === '⚠️') return { tag: 'FAILED', tone: '#ff5a5a' }
  if (c === 'arrive') return { tag: e.did === 'Came back' ? 'BACK' : 'CLOCKED IN', tone: '#3dd68c' }
  if (c === 'leave') return { tag: e.icon === '🏠' ? 'SENT HOME' : 'CLOCKED OUT', tone: '#ff8a7a' }
  if (c === 'rest') return { tag: e.icon === '👑' ? 'ON THE THRONE' : e.icon === '📜' ? 'AT THE COUNCIL' : 'ON A BREAK', tone: '#c9b8ff' }
  if (e.did === 'Handed in') return { tag: 'DONE ✓', tone: '#3dd68c' }
  if (c === 'agent') return { tag: 'NEW AGENT', tone: '#b48cff' }
  if (e.did === 'Asked') return { tag: 'NEEDS YOU', tone: '#ff7eb6' }
  if (e.did === 'Got a message from you:' || e.did === 'Ran your command') return { tag: 'FROM YOU', tone: '#ffcf3a' }
  return null
}

const toasts = document.getElementById('toasts')

function toast(e, imp) {
  const box = el('div', 'toast')
  box.style.setProperty('--tone', imp.tone)
  const words = el('div', 'words')
  words.append(el('b', '', e.name + ' '), (e.did || '') + ' ', el('b', '', e.target || ''))
  box.append(el('span', 'em', e.icon || '•'), words, el('span', 'tag', imp.tag))
  toasts.prepend(box)
  while (toasts.children.length > 4) toasts.lastChild.remove()
  setTimeout(() => { box.classList.add('out'); setTimeout(() => box.remove(), 450) }, 6000)
}

function actionLine(e) {
  const category = e.category || e.kind || 'other'
  const kind = KINDS[category] || KINDS.other
  const line = el('div', 'line ' + category)
  const imp = importance(e)
  const badge = el('div', 'badge', e.icon || '•')
  badge.style.setProperty('--k', kind.colour)
  const what = el('div', 'what', (e.did || e.text || '') + ' ')
  if (e.target) what.append(el('b', CODE_TARGETS.has(category) ? 'code' : '', e.target))
  if (imp) {
    line.classList.add('big')
    line.style.setProperty('--tone', imp.tone)
    what.prepend(el('span', 'tag', imp.tag))
    line.append(badge, what, el('div', 't', ago(e.at)))
  } else {
    line.append(badge, what, el('div', 't', ago(e.at)))
  }
  if (e.image) {
    line.classList.add('has-image')
    line.title = 'Click to view the image'
    line.append(thumbnail(e.image))
    line.addEventListener('click', () => showImage(e.image))
  }
  return line
}

// Images a Claude read or made: a thumbnail on the log line (the line is kept between renders, so it doesn't
// reload), and a full-screen viewer on click. Clicking the picture swaps between fitting the screen and its real size.
const imageUrl = path => 'api/image?path=' + encodeURIComponent(path)

function thumbnail(path) {
  const img = el('img', 'thumb')
  img.loading = 'lazy'
  img.alt = ''
  img.src = imageUrl(path)
  img.onerror = () => img.classList.add('gone')
  return img
}

const viewer = document.getElementById('viewer')
const viewerImage = document.getElementById('viewer-image')

function showImage(path) {
  viewerImage.src = imageUrl(path)
  viewer.classList.remove('actual')
  document.getElementById('viewer-name').textContent = path.split('/').pop()
  document.getElementById('viewer-open').href = imageUrl(path)
  viewer.showModal()
}

viewerImage.addEventListener('click', () => viewer.classList.toggle('actual'))
document.getElementById('viewer-close').addEventListener('click', () => viewer.close())
viewer.addEventListener('click', event => { if (event.target === viewer || event.target.id === 'viewer-frame') viewer.close() })

let people = {}

// Polls step every so often while the page is on screen. A hidden tab polls nothing; it picks up again the moment
// it's shown. A step that returns false stops for good (the page is going away).
function poll(step, every) {
  const run = async () => {
    if (isClosed) return
    if (document.hidden) { document.addEventListener('visibilitychange', run, { once: true }); return }
    let isGoingOn = true
    try { isGoingOn = await step() !== false } catch {}
    if (isGoingOn) setTimeout(run, every)
  }
  run()
}

// The polled files come with no-store, so the browser never revalidates them itself. When the server tags them
// (ETag), the tag is sent back and an unchanged file returns as an empty 304 instead of the whole file again.
const polledTags = new Map()

async function fetchPolled(url) {
  const known = polledTags.get(url)
  const response = await fetch(url, { cache: 'no-store', headers: known ? { 'If-None-Match': known.tag } : {} })
  if (response.status === 304 && known) return { response, text: known.text }
  const text = await response.text()
  const tag = response.ok && response.headers.get('ETag')
  if (tag) polledTags.set(url, { tag, text })
  else polledTags.delete(url)
  return { response, text }
}

const fetchText = url => fetchPolled(url).then(({ text }) => text, () => null)

async function tickLog() {
  const [peopleText, logText] = await Promise.all([fetchText('people.json'), fetchText('log.json')])
  if (peopleText !== null && peopleText !== lastPeople) {
    try {
      people = JSON.parse(peopleText)
      lastPeople = peopleText
    } catch {}
  }
  let isLogChanged = false
  if (logText !== null && logText !== lastLog) {
    try {
      const data = JSON.parse(logText)
      lastLog = logText
      entries = data.entries
      openChats = data.chats || []
      setText(document.getElementById('count'), data.agents === 0 ? 'Quiet in here' : data.agents === 1 ? '1 agent at work' : data.agents + ' agents at work')
      isLogChanged = true
    } catch {}
  }
  if (isLogChanged || isFirstRender) renderLog()
  else refreshTimes()
  if (!document.hidden) areToastsMuted = false
  renderTabs()
  renderClaudes()
}
poll(tickLog, 1000)

// Tabs: All shows everyone; a chat's tab shows only that chat's Claude and the agents it started, with its
// controls underneath; New starts a chat. Open chats come with the log; background chats started from here (which
// stay listed once finished, so a message can pick them up again) come from api/chats.
const TAB_KEY = 'officeTab'
const ALL = ''
const NEW = 'new'
let tab = localStorage.getItem(TAB_KEY) || ALL
let openChats = []
let headless = []
let projects = []
let hasChatList = false
const tabsBar = document.getElementById('tabs')
const newChatForm = document.getElementById('new-chat')
const tabNodes = new Map()

function knownChats() {
  const chats = new Map(openChats.map(c => [c.id, { ...c, isOpen: true }]))
  for (const h of headless) if (!chats.has(h.id)) chats.set(h.id, { id: h.id, title: h.title, project: h.project, isOpen: false, isRunning: h.isRunning })
  return [...chats.values()]
}

const claudeCards = () => new Map(Object.entries(people).filter(([, p]) => p.isClaude).map(([id, p]) => [id.split(':')[0], p]))

// What a chat is up to, for its tab's dot and its row: working, resting (with when it leaves), or out of the office.
function chatState(chat, card) {
  if (card) {
    if (card.isWorking) return { text: 'Working', dot: 'working' }
    const left = card.leaves ? Math.max(0, Math.round((card.leaves - (Date.now() + (clockOffset || 0))) / 1000)) : null
    return { text: left !== null ? 'Resting · ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : 'Resting', dot: '' }
  }
  const background = headless.find(h => h.id === chat)
  if (background && background.isRunning) return { text: 'Starting…', dot: 'working' }
  if (background) return { text: 'Finished · a message picks it up', dot: 'finished' }
  return { text: 'Gone home · a message brings it back', dot: 'finished' }
}

function tabButton(id, cls) {
  const button = el('button', 'tab ' + cls)
  button.type = 'button'
  button.setAttribute('role', 'tab')
  button.addEventListener('click', () => setTab(id))
  return button
}

function renderTabs() {
  const cards = claudeCards()
  const chats = knownChats()
  if (hasChatList && tab !== ALL && tab !== NEW && !chats.some(c => c.id === tab)) { setTab(ALL); return }
  const nodes = []
  const all = tabNodes.get(ALL) || tabButton(ALL, 'all')
  setText(all, '🏢 All')
  nodes.push(all)
  tabNodes.set(ALL, all)
  for (const chat of chats) {
    let node = tabNodes.get(chat.id)
    if (!node) {
      node = tabButton(chat.id, 'chat')
      node.append(el('span', 'dot'), el('span', 'words'))
      node.lastChild.append(el('span', 'name'), el('span', 'project'))
      tabNodes.set(chat.id, node)
    }
    const state = chatState(chat.id, cards.get(chat.id))
    const dot = node.querySelector('.dot')
    if (dot.className !== 'dot ' + state.dot) dot.className = ('dot ' + state.dot).trim()
    setText(node.querySelector('.name'), chat.title)
    setText(node.querySelector('.project'), chat.project)
    node.title = chat.title + ' · ' + chat.project
    nodes.push(node)
  }
  const fresh = tabNodes.get(NEW) || tabButton(NEW, 'new')
  setText(fresh, '＋ New chat')
  tabNodes.set(NEW, fresh)
  nodes.push(fresh)
  for (const [id, node] of tabNodes) {
    if (!nodes.includes(node)) tabNodes.delete(id)
    node.classList.toggle('on', id === tab)
    node.setAttribute('aria-selected', String(id === tab))
  }
  setChildren(tabsBar, nodes)
}

let lastChatTab = tab

function setTab(id) {
  const isChanged = id !== tab
  if (tab !== ALL && tab !== NEW) lastChatTab = tab
  tab = id
  localStorage.setItem(TAB_KEY, id)
  panel.classList.toggle('one-chat', id !== ALL && id !== NEW)
  list.hidden = id === NEW
  newChatForm.hidden = id !== NEW
  if (id === NEW) fillProjects()
  renderTabs()
  if (isChanged) { renderLog(); list.scrollTop = 0 }
  renderClaudes()
  if (isChanged) tabNodes.get(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

// Your Claudes: on All, one row per chat that opens its tab; on a chat's tab, that chat's controls. Rows are kept
// and only their state is updated, so a half-typed message is never wiped.
const claudeList = document.getElementById('claude-list')
const claudeRows = new Map()

function renderClaudes() {
  const cards = claudeCards()
  const chats = knownChats()
  const section = document.getElementById('claudes')
  const isShown = tab !== NEW && chats.length > 0
  if (section.hidden === isShown) section.hidden = !isShown
  setText(document.getElementById('claudes-title'), tab === ALL ? 'YOUR CLAUDES · TAP ONE TO FOLLOW IT' : 'THIS CHAT')
  const known = new Set()
  for (const chat of chats) {
    known.add(chat.id)
    if (!claudeRows.has(chat.id)) claudeRows.set(chat.id, claudeRow(chat.id))
    const row = claudeRows.get(chat.id)
    const card = cards.get(chat.id)
    const state = chatState(chat.id, card)
    setText(row.title, chat.title)
    setText(row.project, chat.project)
    setText(row.state, state.text)
    row.state.classList.toggle('working', state.dot === 'working')
    row.home.hidden = !card
    showRow(row, chat.id)
  }
  // A chat that has left keeps its row while something is typed in its box: a message brings it back.
  for (const [chat, row] of claudeRows) {
    if (known.has(chat)) continue
    if (row.input.value.trim() || document.activeElement === row.input) {
      setText(row.state, 'Gone home · a message brings it back')
      row.state.classList.remove('working')
      showRow(row, chat)
      continue
    }
    row.element.remove()
    claudeRows.delete(chat)
  }
}

function showRow(row, chat) {
  const isCompact = tab === ALL
  if (row.element.classList.contains('compact') !== isCompact) row.element.classList.toggle('compact', isCompact)
  const isHidden = tab !== ALL && tab !== chat
  if (row.element.hidden !== isHidden) row.element.hidden = isHidden
  if (!row.element.isConnected) claudeList.append(row.element)
}

// Built-in commands Claude Code only runs when typed in the chat, never when a plugin sends them.
const TYPED_ONLY = new Set(['reload-plugins'])

function claudeRow(chat) {
  const element = el('div', 'claude')
  const top = el('div', 'top')
  const words = el('div', 'words')
  const title = el('div', 'title')
  const project = el('div', 'project')
  words.append(title, project)
  const state = el('div', 'state')
  top.append(words, state)

  const body = el('div', 'body')
  const actions = el('div', 'actions')
  const home = el('button', 'home', '🏠 Send home')
  home.type = 'button'
  const vscode = el('button', '', '🖥️ Open in VS Code')
  vscode.type = 'button'
  vscode.title = 'Opens this chat in VS Code on the Mac'
  actions.append(home, vscode)

  const form = el('form')
  const input = el('textarea')
  input.rows = 1
  input.placeholder = 'Message this Claude…'
  input.title = 'Slash commands run in that chat. A few built-ins, like /reload-plugins, only work typed in the chat itself.'
  input.maxLength = 2000
  const send = el('button', '', 'Send')
  send.type = 'submit'
  form.append(input, send)
  const sent = el('div', 'sent')
  body.append(actions, form, sent)
  element.append(top, body)

  element.addEventListener('click', () => { if (element.classList.contains('compact')) setTab(chat) })
  home.addEventListener('click', async () => {
    if (!confirm('Send this Claude home? It stops whatever it is doing.')) return
    await command({ chat, action: 'home' }, sent, 'Sent home 🏠')
  })
  vscode.addEventListener('click', () => post('api/open-in-vscode', { chat }, sent, 'Opened in VS Code on the Mac'))
  // The box grows with what's typed, up to a limit; Enter sends and Shift+Enter starts a new line.
  const fit = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 180) + 'px' }
  // Drafts are saved as you type, so a reload or the Claude leaving never loses them.
  const draftKey = 'office-draft:' + chat
  input.value = localStorage.getItem(draftKey) || ''
  input.addEventListener('input', () => {
    if (input.value) localStorage.setItem(draftKey, input.value)
    else localStorage.removeItem(draftKey)
  })
  input.addEventListener('input', fit)
  requestAnimationFrame(fit)
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isTouchDevice) { e.preventDefault(); form.requestSubmit() }
  })
  form.addEventListener('submit', async e => {
    e.preventDefault()
    const text = input.value.trim()
    if (!text) return
    const name = (/^\/(\S+)/.exec(text) || [])[1]
    if (TYPED_ONLY.has(name)) { sent.textContent = '/' + name + ' only works typed in the chat itself.'; setTimeout(() => { sent.textContent = '' }, 5000); return }
    if (await command({ chat, action: 'prompt', text }, sent, text.startsWith('/') ? 'Command sent ✓' : 'Sent ✓')) { input.value = ''; localStorage.removeItem(draftKey); fit(); refreshChats() }
  })

  return { element, title, project, state, home, input }
}

// The background chats and the projects a new chat can start in, checked every few seconds.
async function refreshChats() {
  const response = await fetch('api/chats', { cache: 'no-store' }).catch(() => null)
  if (!response || !response.ok) return
  try {
    const data = await response.json()
    headless = data.headless || []
    projects = data.projects || []
    hasChatList = true
  } catch {}
  renderTabs()
  renderClaudes()
}
poll(refreshChats, 5000)

function fillProjects() {
  const select = document.getElementById('new-project')
  const chosen = select.value || (knownChats().find(c => c.id === lastChatTab) || openChats[0] || {}).project
  select.replaceChildren(...projects.map(name => { const option = el('option', '', name); option.value = name; return option }))
  if (projects.includes(chosen)) select.value = chosen
}

newChatForm.addEventListener('submit', async e => {
  e.preventDefault()
  const note = document.getElementById('new-note')
  const textBox = document.getElementById('new-text')
  const button = newChatForm.querySelector('button')
  const text = textBox.value.trim()
  const project = document.getElementById('new-project').value
  if (!text || !project) return
  button.disabled = true
  note.className = 'note'
  note.textContent = 'Starting…'
  try {
    const response = await fetch('api/new-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project, text }) })
    if (response.status === 401) { location.href = 'login'; return }
    if (!response.ok) { note.className = 'note bad'; note.textContent = await response.text(); return }
    const { id } = await response.json()
    textBox.value = ''
    note.textContent = ''
    await refreshChats()
    setTab(id)
  } catch {
    note.className = 'note bad'
    note.textContent = 'Could not reach the office.'
  } finally {
    button.disabled = false
  }
})

async function post(url, body, note, done) {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (response.status === 401) { location.href = 'login'; return false }
    note.textContent = response.ok ? done : 'Could not do that.'
    setTimeout(() => { note.textContent = '' }, 3000)
    return response.ok
  } catch {
    note.textContent = 'Could not reach the office.'
    return false
  }
}

async function command(body, note, done) {
  try {
    const response = await fetch('api/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (response.status === 401) { location.href = 'login'; return false }
    note.textContent = response.ok ? done : 'Could not send that.'
    setTimeout(() => { note.textContent = '' }, 3000)
    return response.ok
  } catch {
    note.textContent = 'Could not reach the office.'
    return false
  }
}

function cardRows(d) {
  const rows = []
  const add = (cls, text) => rows.push([cls, text])
  const recent = d.recent || []
  add('name', d.name)
  if (d.project) add('project', '📁 ' + d.project + (d.chatName ? ' · ' + d.chatName : ''))
  if (d.leaves) {
    const left = Math.max(0, Math.round((d.leaves - (Date.now() + clockOffset)) / 1000))
    add(left <= 60 ? 'leaves soon' : 'leaves', 'Leaves in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'))
  }
  if (d.task) { add('label', 'Task'); add('', d.task) }
  if (d.brief) add('earlier', d.brief)
  // The cat's line is where it's heading until it gets there, then what it's doing there.
  const isOnItsWay = d.arrivesAt && Date.now() + (clockOffset || 0) < d.arrivesAt
  const now = isOnItsWay ? d.heading : recent[0]
  if (now) { add('label', 'Now'); add('', now) }
  if (d.thought) { add('label', 'Thinking'); add('thought', d.thought) }
  if (recent.length > 1) { add('label', 'Before that'); recent.slice(1).forEach(r => add('earlier', '• ' + r)) }
  return rows
}

// What the card shows ('' while hidden) and its size, so a pointer moving over the same person only moves the card,
// with no rebuild and no measuring.
let cardShows = ''
let cardSize = null
// The element a mouse event landed on: the browser already hit-tested it, so there's no need to ask again.
let pointedAt = null

function showCard() {
  const target = pointedAt || (mouse && document.elementFromPoint(mouse.x, mouse.y))
  pointedAt = null
  const who = target && target.closest && target.closest('.who')
  const d = who && people[who.dataset.id]
  if (!d) { hideCard(); return }
  const rows = cardRows(d)
  const shows = JSON.stringify(rows)
  if (shows !== cardShows) {
    card.replaceChildren(...rows.map(([cls, text]) => el('div', cls, text)))
    card.style.left = '0px'
    card.style.top = '0px'
    card.style.display = 'block'
    cardShows = shows
    cardSize = { width: card.offsetWidth, height: card.offsetHeight }
  }
  const x = mouse.x + 16 + cardSize.width > innerWidth ? mouse.x - cardSize.width - 12 : mouse.x + 16
  const y = mouse.y + 16 + cardSize.height > innerHeight ? innerHeight - cardSize.height - 8 : mouse.y + 16
  card.style.left = x + 'px'
  card.style.top = y + 'px'
}

function hideCard() {
  if (!cardShows) return
  card.style.display = 'none'
  cardShows = ''
}

const showCardSoon = oncePerFrame(showCard)

document.addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY }; pointedAt = e.target; showCardSoon() })
document.addEventListener('mouseleave', () => { mouse = null; pointedAt = null; showCard() })
// Phones can't hover: a tap on someone shows their card, a tap anywhere else hides it.
document.addEventListener('touchstart', e => { const t = e.touches[0]; mouse = { x: t.clientX, y: t.clientY }; pointedAt = null; showCard() }, { passive: true })
// Keeps an open card's countdown ticking, and hides it when its person walks out from under the pointer.
setInterval(() => { if (cardShows) showCard() }, 1000)

// How far the Mac's clock is ahead of this device's. The server's Date header only counts whole seconds, so it can
// only ever read low; taking the highest reading seen homes in on the true gap within a few fetches.
let clockOffset = null

function learnClock(response) {
  const macSecond = Date.parse(response.headers.get('Date') || '')
  if (!macSecond) return
  const reading = macSecond - Date.now()
  clockOffset = clockOffset === null ? reading : Math.max(clockOffset, reading)
}

const live = document.getElementById('live')

// The moment the drawing on screen has reached on its own timeline. A tab left in the background has its
// animations paused, so its timeline falls behind; then the Mac's clock wins.
function presentFor(old) {
  const byClock = Date.now() + (clockOffset || 0)
  const byTimeline = old ? Number(old.dataset.at) + old.getCurrentTime() * 1000 : byClock
  return Math.abs(byTimeline - byClock) > 3000 ? byClock : byTimeline
}

async function tick() {
  try {
    const { response, text } = await fetchPolled('office.svg')
    // Signed out (the sign-in ran out, or the password changed): go back to the sign-in page.
    if (response.redirected && response.url.endsWith('/login')) { location.href = 'login'; return false }
    learnClock(response)
    if (text !== last) {
      last = text
      // The new drawing is built off-page and swapped in whole. It carries on from the old drawing's own timeline
      // (the moment the old one has reached), not a clock guess, so a swap never moves anyone. Only the very first
      // drawing has to be placed by the Mac's clock.
      const holder = document.createElement('div')
      holder.innerHTML = text
      const svg = holder.querySelector('svg')
      // A drawing from a newer version of the mod means this page is out of date: reload it.
      if (svg.dataset.version !== PAGE_VERSION) { location.reload(); return false }
      const present = presentFor(live.querySelector('svg'))
      if (isLite) holdEffectsStill(svg)
      live.replaceChildren(svg)
      svg.setCurrentTime(Math.max(0, (present - Number(svg.dataset.at)) / 1000))
      pointedAt = null
      showCardSoon()
    }
  } catch {}
}
poll(tick, 250)

// In Lite motion only people move: the live drawing's other animations (screens, lights, sparks; four in five of
// them) stand still. Measured on a phone, that layer playing was nearly all of the page's work.
const MOVING = 'animate, animateTransform, animateMotion, set'
function holdEffectsStill(svg) {
  for (const animation of [...svg.querySelectorAll(MOVING)]) if (!animation.closest('.who')) animation.remove()
}

// Coming back to the tab: a drawing whose animations were paused while hidden is put back in step with the clock
// straight away, rather than waiting for the next redraw. While hidden nothing is polled, so what happened
// meanwhile arrives at once on return and gets no notices: they'd all be old news.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { areToastsMuted = true; return }
  const svg = live.querySelector('svg')
  if (!svg) return
  const present = presentFor(svg)
  const reached = Number(svg.dataset.at) + svg.getCurrentTime() * 1000
  if (present !== reached) svg.setCurrentTime(Math.max(0, (present - Number(svg.dataset.at)) / 1000))
})

// The room guide: shown while Ctrl (⌘ on a Mac) is held, or while the Rooms button is pressed on a phone.
const guide = document.getElementById('guide')
const roomsButton = document.getElementById('rooms-button')
const isGuideKey = event => event.key === 'Control' || event.key === 'Meta'
const showGuide = isShown => guide.classList.toggle('shown', isShown)

window.addEventListener('keydown', event => { if (isGuideKey(event)) showGuide(true) })
window.addEventListener('keyup', event => { if (isGuideKey(event)) showGuide(false) })
window.addEventListener('blur', () => showGuide(false))
roomsButton.addEventListener('pointerdown', event => { event.preventDefault(); showGuide(true) })
for (const done of ['pointerup', 'pointercancel', 'pointerleave']) roomsButton.addEventListener(done, () => showGuide(false))

// Clicking Claude, Vera or the cat opens their panel: a big live preview on the left, their last five activities on
// the right, and buttons that send them off to do one particular thing (to watch a behaviour on demand).
const DEMOS = {
  manager: [['throne', '😈 Throne'], ['command', '🖥️ Command desk'], ['console', '⚙️ Doom console'], ['archive', '📖 Archive'], ['wartable', '📝 War table'],
    ['desk', '⌨️ Desk'], ['council', '🚪 Grand door to the council'], ['tea', '🍵 Tea in the garden'], ['games', '🎮 Game room'], ['home', '🏠 Go home']],
  cat: [['eat', '🍗 Eat'], ['drink', '💧 Drink'], ['post', '🪵 Scratching post'], ['desk', '😼 Scratch a desk'], ['door', '🚪 Meow at the door'],
    ['nap', '😴 Nap in a bed'], ['garden', '🌴 Nap in the garden'], ['wander', '🐾 Wander off']],
  receptionist: [['desk', '⌨️ Type'], ['phone', '📞 Take a call'], ['stamp', '🗂️ Stamp passes'], ['coffee', '☕ Coffee'], ['water', '🪴 Water plants'],
    ['tidy', '🧹 Tidy up'], ['feed', '🐱 Feed the cat'], ['post', '✉️ Deliver post'], ['files', '📁 Filing'], ['smoke', '🚬 Smoke break']],
}
const DEMO_WHO = { manager: 'claude', cat: 'cat', receptionist: 'vera' }
const whoDialog = document.getElementById('who')
const whoPreview = document.getElementById('who-preview')
let whoId = null
let shownFrom = null

function openWho(id) {
  const d = people[id]
  if (!d || !DEMOS[d.kind]) return
  whoId = id
  shownFrom = null
  document.getElementById('who-name').textContent = d.name
  const buttons = document.getElementById('who-buttons')
  buttons.replaceChildren()
  for (const [what, label] of DEMOS[d.kind]) {
    const button = el('button', '', label)
    button.type = 'button'
    button.addEventListener('click', () => {
      const card = people[whoId]
      const chat = card && (card.owner || whoId.split(':')[0])
      if (chat) command({ chat, action: 'demo', text: DEMO_WHO[card.kind] + ':' + what }, document.getElementById('who-note'), 'On it: ' + label)
    })
    buttons.append(button)
  }
  whoDialog.showModal()
  refreshWho()
  clearInterval(whoTimer)
  whoTimer = setInterval(refreshWho, 1000)
}

let whoTimer = null
let whoRecentShows = null

// The preview is a copy of the character from the live drawing, standing in place of walking across the office.
function refreshWho() {
  if (!whoId || !whoDialog.open) return
  const d = people[whoId]
  const isOnItsWay = d && d.arrivesAt && Date.now() + (clockOffset || 0) < d.arrivesAt
  setText(document.getElementById('who-now'), d ? (isOnItsWay ? d.heading : '') || '' : 'Gone for now')
  const recent = ((d && d.recent) || []).slice(0, 5)
  const recentShows = JSON.stringify(recent)
  if (recentShows !== whoRecentShows) {
    whoRecentShows = recentShows
    document.getElementById('who-recent').replaceChildren(...recent.map(line => el('li', '', line)))
  }
  if (!d) return

  const source = document.querySelector('#live .who[data-id="' + CSS.escape(whoId) + '"]')
  if (!source || source === shownFrom) return
  shownFrom = source
  const copy = source.cloneNode(true)
  copy.removeAttribute('transform')
  copy.removeAttribute('class')
  for (const child of [...copy.children]) if (child.tagName === 'animateMotion') child.remove()
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '-15 -34 30 38')
  svg.append(copy)
  whoPreview.replaceChildren(svg)
}

document.getElementById('who-close').addEventListener('click', () => whoDialog.close())
whoDialog.addEventListener('click', event => { if (event.target === whoDialog) whoDialog.close() })
// Closing lets go of the old drawing the preview was copied from, and stops the refresh.
whoDialog.addEventListener('close', () => {
  whoId = null
  shownFrom = null
  whoRecentShows = null
  clearInterval(whoTimer)
  whoPreview.replaceChildren()
})

// A click on a character (not a drag to pan) opens their panel.
let pressedAt = null
office.addEventListener('pointerdown', e => { pressedAt = { x: e.clientX, y: e.clientY } })
office.addEventListener('click', e => {
  if (pressedAt && Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > 5) return
  const who = e.target.closest && e.target.closest('.who')
  if (who) openWho(who.dataset.id)
})

// Clearing the activity log, for every chat and every device: the server empties the feed and the chats drop their
// older lines, so the next poll comes back empty.
document.getElementById('clear-log').addEventListener('click', async () => {
  setMenu(false)
  if (!confirm('Clear the activity log for everyone?')) return
  const response = await fetch('api/clear-log', { method: 'POST' }).catch(() => null)
  if (response && response.status === 401) location.href = 'login'
})

// The building is split in two on load: a still picture of everything that never moves, which the browser paints
// once, and a light layer with only the moving parts (lights, fires, water, fish, fans) drawn over it. Painting the
// whole building again every frame, just because a few small things move, was most of the page's work.
// In Lite motion the moving parts are left standing still and there is only the one picture.
async function splitScene() {
  const img = document.getElementById('scene')
  try {
    const text = await (await fetch(img.src)).text()
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    const svg = doc.documentElement
    if (svg.nodeName !== 'svg') return

    const ANIMATION = 'animate, animateTransform, animateMotion, set'
    const url = node => URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(node)], { type: 'image/svg+xml' }))
    if (isLite) {
      for (const animation of [...svg.querySelectorAll(ANIMATION)]) animation.remove()
      img.src = url(svg)
      return
    }

    const byId = new Map([...svg.querySelectorAll('[id]')].map(node => [node.id, node]))
    const movingDefs = new Set([...byId.values()].filter(node => node.querySelector(ANIMATION)))
    const isMovingUse = node => node.nodeName === 'use' && movingDefs.has(byId.get((node.getAttribute('href') || node.getAttribute('xlink:href') || '').slice(1)))
    const inDefs = node => !!node.closest('defs, clipPath, pattern, linearGradient, radialGradient, filter, symbol, mask')
    const moving = new Set()
    for (const animation of svg.querySelectorAll(ANIMATION)) if (!inDefs(animation)) moving.add(animation.parentElement)
    for (const use of svg.querySelectorAll('use')) if (!inDefs(use) && isMovingUse(use)) moving.add(use)
    if (moving.size === 0) return

    const still = svg.cloneNode(true)
    const live = svg.cloneNode(true)
    const mark = (root, from) => { const all = [...from.querySelectorAll('*')]; return new Map([...root.querySelectorAll('*')].map((node, i) => [all[i], node])) }
    const inStill = mark(still, svg)
    const inLive = mark(live, svg)

    for (const node of moving) {
      const copy = inStill.get(node)
      if (copy && !inDefs(node)) copy.remove()
    }
    const keep = new Set()
    for (const node of moving) for (let up = node; up && up !== svg; up = up.parentElement) keep.add(up)
    for (const node of [...svg.querySelectorAll('*')].reverse()) {
      if (inDefs(node) || node.nodeName === 'defs' || keep.has(node)) continue
      if ([...moving].some(m => m.contains(node))) continue
      inLive.get(node)?.remove()
    }

    const layer = img.cloneNode()
    layer.id = 'scene-moving'
    layer.alt = ''
    layer.src = url(live)
    img.src = url(still)
    img.after(layer)
  } catch {}
}

splitScene()

setTab(tab)
