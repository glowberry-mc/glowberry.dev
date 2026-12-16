import heap from './art/heap.json'
import {plant} from './decor'

const sizes: Record<string, number> = heap
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const map = document.querySelector<HTMLElement>('.terrain')!
const svg = map.querySelector('svg')!
const overlay = svg.querySelector('g[pointer-events="none"]')!
const light = svg.querySelector('ellipse')!
const pin = map.querySelector<HTMLElement>('.pin')!
const meter = document.querySelector<HTMLElement>('.meter')!
const hud = document.querySelector<HTMLElement>('.hud')!
const debugKey = document.querySelector<HTMLButtonElement>('.debugKey')!
const groups = new Map<string, SVGGElement[]>()
for (const part of svg.querySelectorAll<SVGGElement>('g[data-chunk]')) {
  const key = part.dataset.chunk!
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key)!.push(part)
}

let active = '-1, 1'
let selection: string | undefined
let level = map.closest<HTMLElement>('[data-y]')!
const memory = () => (sizes[active] / 1024).toFixed(1) + ' KiB'
function debug() {
  hud.querySelector('pre')!.textContent = [
    'Glowberry · Java 26.4', 'Seed 42 / Overworld', 'Chunk ' + active,
    'Heap ≈ ' + memory(), 'Y ' + level.dataset.y,
  ].join('\n')
  debugKey.setAttribute('aria-expanded', String(!hud.hidden))
}
function toggle() {
  hud.hidden = !hud.hidden
  debug()
}
// The level crossing the middle of the viewport is the reader's depth. It lights its
// stretch of the shaft and feeds the debug overlay.
function descend(to: HTMLElement) {
  level.classList.remove('here')
  level = to
  level.classList.add('here')
  debug()
}
const depth = new IntersectionObserver(entries => {
  const entry = entries.find(entry => entry.isIntersecting)
  if (entry?.target instanceof HTMLElement) descend(entry.target)
}, {rootMargin: '-50% 0px -50% 0px'})
for (const stop of document.querySelectorAll('[data-y]')) depth.observe(stop)
descend(level)
debugKey.onclick = toggle
hud.querySelector('button')!.onclick = toggle
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { hud.hidden = true; debug() }
  if ((e.key === 'F3' || e.key.toLowerCase() === 'd' && e.shiftKey) &&
      !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault()
    toggle()
  }
})

function centre(key: string) {
  const [x,z] = key.split(',').map(Number)
  return [810 + (x-z+2)*192, 350 + (x+z)*96]
}
function show(key: string) {
  for (const row of groups.get(active)!) row.classList.remove('hot')
  active = key
  for (const row of groups.get(active)!) row.classList.add('hot')
  const [x,y] = centre(key)
  const elevation = selection === key ? 85 : 0
  light.setAttribute('cx', String(x))
  light.setAttribute('cy', String(y - elevation))
  pin.hidden = false
  pin.textContent = 'CHUNK ' + key
  const box = map.getBoundingClientRect()
  const pad = pin.offsetWidth / 2 + 10
  const edge = map.parentElement!.getBoundingClientRect()
  const left = Math.max(edge.left + pad, Math.min(edge.right - pad, box.left + box.width * x / 1200))
  pin.style.setProperty('--x', left - box.left + 'px')
  pin.style.setProperty('--y', Math.max(12, Math.min(68, (y - elevation + 103) / 6.25)) + '%')
  meter.textContent = key + '  heap≈' + memory()
  debug()
}

// SVG rows are interleaved for depth sorting. Animate a single group above them.
// The originals stay in place, hidden and ignoring the pointer, so clicks reach the chunks
// that show through the gap.
const lifts = new Map<string, {layer: SVGGElement; motion: Animation; trees?: SVGGElement[]}>()
function lift(key: string, up: boolean) {
  const rows = groups.get(key)!
  let item = lifts.get(key)
  if (!item) {
    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    layer.classList.add('moving')
    const [x,y] = centre(key)
    const guide = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    guide.setAttribute('class', 'guide')
    guide.setAttribute('d', 'M' + (x-192) + ' ' + y + 'v85m192 11v85m192 -181v85')
    layer.append(guide)
    for (const row of rows) {
      const copy = row.cloneNode(true) as SVGGElement
      copy.classList.remove('hot')
      layer.append(copy)
      row.style.opacity = '0'
      row.style.pointerEvents = 'none'
    }
    overlay.after(layer)
    // Establish the resting colour before the highlight fades in.
    layer.getBoundingClientRect()
    const motion = layer.animate([{transform:'translateY(0)'},{transform:'translateY(-85px)'}],
      {duration:540, easing:'cubic-bezier(.35,.04,.18,1)', fill:'both'})
    item = {layer, motion}
    lifts.set(key, item)
    motion.onfinish = () => {
      if (selection === key) return
      layer.remove()
      for (const row of rows) {
        row.style.opacity = ''
        row.style.pointerEvents = ''
      }
      lifts.delete(key)
    }
  }
  // Only the selected chunk carries its trees. They grow in as it rises and fade as it drops.
  if (up && !item.trees) {
    item.trees = plant(key, [...item.layer.querySelectorAll<SVGGElement>('g[data-d]')], !reduced.matches)
  } else if (!up && item.trees) {
    const trees = item.trees
    item.trees = undefined
    for (const tree of trees) {
      if (reduced.matches) tree.remove()
      else tree.animate([{opacity: 1}, {opacity: 0}], {duration: 220, fill: 'forwards'}).onfinish = () => tree.remove()
    }
  }
  item.layer.classList.toggle('hot', up || !selection)
  item.layer.style.pointerEvents = up ? 'auto' : 'none'
  if (!up && item.motion.currentTime === 0) item.motion.currentTime = 1
  item.motion.playbackRate = up ? 1 : -1
  item.motion.play()
  if (reduced.matches) item.motion.finish()
}
function reveal(key: string) {
  const previous = selection
  selection = previous === key ? undefined : key
  if (previous) lift(previous, false)
  if (selection) lift(selection, true)
  show(key)
}
function hit(event: Event) {
  return event.target instanceof Element ? event.target.closest<SVGGElement>('[data-chunk]')?.dataset.chunk : undefined
}
map.onpointerover = event => {
  const key = hit(event)
  if (key && key !== active && !selection) show(key)
}
map.onclick = event => {
  const key = hit(event) ?? selection
  if (key) reveal(key)
}
map.onkeydown = e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    if (!e.repeat) reveal(active)
    return
  }
  if (e.key === 'Escape' && selection) { reveal(selection); return }
  const directions: Record<string, number[]> = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]}
  const delta = directions[e.key]
  if (!delta) return
  e.preventDefault()
  const [x,z] = active.split(',').map(Number)
  const to = [x + delta[0], z + delta[1]].join(', ')
  if (groups.has(to)) selection ? reveal(to) : show(to)
}
reduced.onchange = () => {
  if (reduced.matches) for (const {motion} of lifts.values()) motion.finish()
}
reveal(active)
new ResizeObserver(() => show(active)).observe(map)
