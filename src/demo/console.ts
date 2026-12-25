import { propertiesEditor } from './properties'
import { drawGrid } from './grid'
import { launch, type Event, type Stats } from './server'
import type { createView } from './view'

function get<T extends Element = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error('Missing console element ' + selector)
  return element
}

const file = propertiesEditor(get)
const log = get('.log')
const status = get('#status')
const gate = get<HTMLFormElement>('#gate')
const consent = get<HTMLInputElement>('#consent')
// Bump this revision when the linked Minecraft EULA changes.
const eulaKey = 'glowberry.minecraft.eula'
const eulaRevision = '1'
consent.checked = false
try {
  consent.checked = localStorage.getItem(eulaKey) === eulaRevision
} catch { /* Require explicit acceptance if storage is unavailable. */ }
consent.onchange = () => {
  if (!consent.checked) {
    try { localStorage.removeItem(eulaKey) } catch { /* Storage is optional. */ }
  }
}
const command = get<HTMLInputElement>('#input')
const save = get<HTMLButtonElement>('#download')
const stop = get<HTMLButtonElement>('#halt')
const canvas = get<HTMLCanvasElement>('canvas')
const grid = get<SVGSVGElement>('#grid')
const controls = get('.controls')
const freeze = get('#freeze')
const expand = get('#expand-map')
const map = get('.map')
const depth = get<HTMLInputElement>('#depth')
const surface = get('#surface'), caves = get('#caves'), slice = get('#slice')
let caveY = 24
let requestedY = 320
const lower = get<HTMLButtonElement>('#lower')
const higher = get<HTMLButtonElement>('#higher')
function selectDepth(y: number) {
  const top = y === 320
  if (!top) caveY = y
  depth.valueAsNumber = caveY
  lower.disabled = caveY === -64
  higher.disabled = caveY === 319
  surface.setAttribute('aria-pressed', String(top))
  caves.setAttribute('aria-pressed', String(!top))
  slice.hidden = top
  if (requestedY === y) return
  requestedY = y
  host?.depth(y)
}
function commitDepth() {
  if (!depth.value || !depth.validity.valid) depth.valueAsNumber = caveY
  else selectDepth(depth.valueAsNumber)
}
depth.onchange = commitDepth
depth.onkeydown = event => {
  if (event.key === 'Enter') { event.preventDefault(); commitDepth(); depth.blur() }
  if (event.key === 'Escape') { event.stopPropagation(); depth.valueAsNumber = caveY; depth.blur() }
}
lower.onclick = () => selectDepth(Math.max(-64, caveY - 1))
higher.onclick = () => selectDepth(Math.min(319, caveY + 1))
surface.onclick = () => selectDepth(320)
caves.onclick = () => selectDepth(caveY)
let view: ReturnType<typeof createView> | undefined
let host: ReturnType<typeof launch> | undefined
let snapshot: Stats | undefined
const tickCosts: number[] = []
let run = 0
let seed: bigint | undefined
let radius = 7
let finishing: (() => void) | undefined
let heapUsed = 0
let heapPeak = 0
let paused = false
let elapsed = 0
const times: number[] = []

const resizeLog = new ResizeObserver(() => {
  if (!paused) log.scrollTop = log.scrollHeight
})
resizeLog.observe(log)

function write(message: string, level: 'INFO' | 'ERROR' | 'INPUT' = 'INFO') {
  const line = document.createElement('div')
  const time = document.createElement('time')
  time.textContent = new Date().toTimeString().slice(0, 8)
  const content = document.createElement('span')
  content.textContent = message
  line.className = level.toLowerCase()
  line.append(time, content)
  log.append(line)
  if (log.childElementCount > 200) log.firstElementChild?.remove()
  if (!paused) log.scrollTop = log.scrollHeight
}

function state(value: 'loading' | 'ready' | 'stopped' | 'error', text: string) {
  status.textContent = text
  status.dataset.state = value
  stop.disabled = value === 'stopped' || value === 'error'
}

function metrics() {
  const samples = snapshot ? tickCosts : times
  get('#chart-label').textContent = snapshot ? 'Time per tick' : 'Time per chunk'
  get('#memory').textContent = heapUsed ? (heapUsed / 1048576).toFixed(1) + ' MiB' : 'N/A'
  get('#peak').textContent = heapPeak ? 'Peak ' + (heapPeak / 1048576).toFixed(1) + ' MiB' : ''
  get('#chunks').textContent = String(times.length)
  if (!snapshot) {
    get('#rate-label').textContent = 'Generation'
    get('#elapsed').textContent = (elapsed / 1000).toFixed(2) + ' s'
    get('#population').textContent = 'Chunk 0, 0'
  }
  get('#average').textContent = samples.length ? (samples.reduce((a,b) => a+b, 0) / samples.length).toFixed(2) + ' ms' : 'N/A'
  const max = Math.max(1, ...samples)
  const points = samples.map((t, i) => (448 * i / Math.max(1, samples.length - 1)).toFixed(1) + ' ' + (80 - 76 * t / max).toFixed(1))
  const line = points.length > 1 ? 'M' + points.join(' ') : ''
  get('#line').setAttribute('d', line)
  get('#area').setAttribute('d', line ? line + 'V80H0Z' : '')
}

const resizeGrid = new ResizeObserver(() => drawGrid(grid, radius))
resizeGrid.observe(grid)
updateRegion()
function updateRegion() {
  drawGrid(grid, radius)
  get('#seed').textContent = seed === undefined ? '' : 'Seed ' + seed
  const side = 16 * (2 * radius + 1)
  get('#size').textContent = side + ' × ' + side + ' blocks'
}

function finish() {
  if (!host || !snapshot) return Promise.resolve()
  return new Promise<void>(resolve => {
    write('Saving the world locally.')
    finishing = resolve
    host?.checkpoint(true)
  })
}

function release() {
  finishing?.()
  finishing = undefined
  run++
  host?.stop()
  host = undefined
  file.stopped()
  snapshot = undefined
  view?.dispose()
  view = undefined
  save.disabled = true
  get('#home').hidden = true
  selectDepth(320)
  slice.hidden = surface.hidden = caves.hidden = true
  canvas.hidden = true
  grid.removeAttribute('hidden')
  grid.style.opacity = ''
  get('#population').textContent = 'Chunk 0, 0'
  updateRegion()
}

function failed(error: unknown) {
  release()
  state('error', 'Failed')
  write(String(error), 'ERROR')
  write('Check your connection and WebGL support, then restart.')
}

function receive(event: Exclude<Event, {type: 'region'}>) {
  if (event.type === 'section') {
    if (event.depth !== requestedY) return
    surface.hidden = caves.hidden = false
    view?.section(event.depth, event.tiles)
    if (snapshot) view?.observe(snapshot)
    return
  }
  if (event.type === 'saved') {
    if (event.error) write('Save failed. ' + event.error, 'ERROR')
    else write('World saved in this browser.')
    finishing?.()
    finishing = undefined
    return
  }
  if (event.type === 'error') return failed(event.message)
  if (event.type === 'log') return write(event.message)
  if (event.type === 'surface') return view?.add(event.surface)
  if (event.type === 'stats') {
    heapUsed = event.heapUsed
    heapPeak = event.heapPeak
    const next = event.stats
    if (!next.connected) {
      stop.click()
      return
    }
    if (!snapshot) state('ready', 'Running')
    if (snapshot && next.ticks !== snapshot.ticks && event.mspt > 0) {
      tickCosts.push(event.mspt)
      if (tickCosts.length > 120) tickCosts.shift()
    }
    snapshot = next
    get('#rate-label').textContent = 'Tick rate'
    get('#elapsed').textContent = !event.tps ? 'Measuring' : event.tps.toFixed(1) + ' TPS'
    get('#population').textContent = next.mobs.length + ' mobs'
    get('#size').textContent = 'Tick ' + next.ticks
    get('#size').title = 'Time ' + next.time % 24000 + (next.thunder > 0 ? ' · Thunder' : next.rain > 0 ? ' · Rain' : ' · Clear')
    view?.observe(next)
    metrics()
    return
  }
  heapUsed = event.heapUsed
  heapPeak = event.heapPeak
  if (!times.length) {
    canvas.hidden = false
    get('#home').hidden = false
    save.disabled = false
  }
  view?.add(event.surface)
  if (event.chunksPerSecond !== null) {
    get('#chunk-rate').textContent = event.chunksPerSecond.toFixed(1) + ' chunks/s'
  }
  elapsed += event.generationMs
  times.push(event.generationMs)
  metrics()
  const total = (2 * radius + 1) ** 2
  const percent = Math.floor(times.length * 100 / total)
  if (times.length === total) grid.setAttribute('hidden', '')
  else grid.style.opacity = String(1 - (times.length / total) ** 2)
  if (!snapshot) status.textContent = (event.restored ? 'Loading ' : 'Generating ') + percent + '%'

  if (!event.restored && (times.length === 1 || times.length === total || times.length === 25 || times.length === 121)) {
    write(times.length === 1 ? 'First chunk ready.' : times.length + ' of ' + total + ' chunks ready (' + percent + '%).')
  }
}

async function start() {
  if (finishing) return
  if (!gate.hidden || !consent.checked) {
    write('Accept the Minecraft EULA and select Start demo first.')
    return
  }
  await finish()
  release()
  const current = run
  get('#chunk-rate').textContent = ''
  elapsed = heapUsed = heapPeak = times.length = tickCosts.length = 0
  metrics()
  updateRegion()
  state('loading', 'Loading')
  try {
    const loading = import('./view')
    // Awaited below. This stops an early failure from also being reported as unhandled.
    loading.catch(() => {})
    write('Loading Minecraft 26.4 server resources.')
    const properties = await file.read()
    if (current !== run) return
    file.console()
    // The server starts before the view has loaded, so hold its events until then.
    const early: Event[] = []
    let handle = (event: Event) => { early.push(event) }
    host = launch(consent.checked, properties, event => handle(event))
    const { createView } = await loading
    if (current !== run) return
    handle = event => {
      if (current !== run) return
      try {
        if (event.type !== 'region') return receive(event)
        seed = event.region.seed
        radius = event.region.radius
        file.loaded(event.name, seed, event.configured, event.flat, event.requestedFlat)
        updateRegion()
        caveY = event.flat ? -62 : 24
        view = createView(canvas, radius, () => grid.setAttribute('hidden', ''), event.flat)
      } catch (error) { failed(error) }
    }
    for (const event of early.splice(0)) handle(event)
  } catch (error) {
    if (current === run) failed(error)
  }
}

gate.onsubmit = event => {
  event.preventDefault()
  if (!consent.checked) return
  try { localStorage.setItem(eulaKey, eulaRevision) } catch { /* Accepted for this session. */ }
  gate.hidden = true
  controls.hidden = false
  void start()
}

get('#restart').onclick = () => start()
stop.onclick = async () => {
  if (finishing) return
  await finish()
  release()
  state('stopped', 'Stopped')
  write('Stopped. Last run measurements retained.')
}
get('#home').onclick = () => view?.reset()
save.onclick = () => {
  if (!view) return
  const link = document.createElement('a')
  link.href = view.snapshot()
  link.download = 'glowberry-' + seed + '.png'
  link.click()
}
expand.onclick = () => {
  const open = map.classList.toggle('expanded')
  expand.setAttribute('aria-pressed', String(open))
  expand.title = open ? 'Close expanded map' : 'Expand map'
  expand.setAttribute('aria-label', expand.title)
  for (const node of document.querySelectorAll<HTMLElement>('nav,header,.stats,#gate,.term,footer')) node.inert = open
  expand.focus({ preventScroll: true })
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && map.classList.contains('expanded')) expand.click()
})
get('#clear').onclick = () => log.replaceChildren()
freeze.onclick = () => {
  paused = !paused
  freeze.setAttribute('aria-pressed', String(paused))
  freeze.title = paused ? 'Resume scroll' : 'Pause scroll'
  freeze.setAttribute('aria-label', freeze.title)
  if (!paused) log.scrollTop = log.scrollHeight
}

const history: string[] = []
let cursor = 0
command.onkeydown = event => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  cursor = Math.max(0, Math.min(history.length, cursor + (event.key === 'ArrowUp' ? -1 : 1)))
  command.value = history[cursor] ?? ''
}
get('#command').onsubmit = event => {
  event.preventDefault()
  const text = command.value.trim()
  if (!text) return
  if (history.length === 50) history.shift()
  history.push(text)
  cursor = history.length
  command.value = ''
  write('› ' + text, 'INPUT')
  if (!snapshot || !host || finishing) return write('Wait for the server to start.')
  host.command(text)
}

write('Glowberry · Local Overworld simulation. Type help for server commands.')
document.addEventListener('visibilitychange', () => {
  if (document.hidden && snapshot && !finishing) host?.checkpoint()
})
window.addEventListener('pagehide', async () => {
  if (map.classList.contains('expanded')) expand.click()
  if (gate.hidden) {
    if (!finishing) await finish()
    release()
    state('stopped', 'Stopped')
  }
})
