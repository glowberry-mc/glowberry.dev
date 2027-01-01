import {startup} from './benchmarks'

const {join} = startup.fresh
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const tracks = document.querySelectorAll<HTMLElement>('#timings .track i')
document.querySelector('#play')?.addEventListener('click', () => {
  if (reduced.matches) return
  tracks.forEach((track, i) => {
    track.getAnimations().forEach(animation => animation.cancel())
    track.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}], (i ? join.vanilla : join.glowberry) * 1000)
  })
})

for (const board of document.querySelectorAll<HTMLElement>('.board')) {
  const label = board.parentElement!.querySelector<HTMLElement>('.detail')!
  function show(target: EventTarget | null) {
    const chip = target instanceof Element ? target.closest('button') : null
    label.textContent = chip?.dataset.detail ?? ''
  }
  board.addEventListener('pointerover', event => show(event.target))
  board.addEventListener('focusin', event => show(event.target))
  board.addEventListener('click', event => show(event.target))
  board.addEventListener('pointerleave', () => show(board.contains(document.activeElement) ? document.activeElement : null))
  board.addEventListener('focusout', () => show(null))
}

const quarry = document.querySelector<SVGSVGElement>('.quarry')!
const glow = quarry.querySelector<SVGEllipseElement>('[data-light]')!
const blocks = [...quarry.querySelectorAll<SVGGElement>('[data-block]')]
const cells = [...document.querySelectorAll<SVGRectElement>('#player [data-cell]')]

// Only measure after layout changes. The blocks and cells share the same scroll offset.
function measure() {
  const scale = quarry.getBoundingClientRect().width / quarry.viewBox.baseVal.width
  const lane = document.querySelector('.ram')!.getBoundingClientRect()
  const paths = blocks.map((block, i) => {
    const source = block.getBoundingClientRect()
    const dest = cells[i].getBoundingClientRect()
    const centre = source.x + source.width / 2
    return {
      block, cell: cells[i], size: dest.width / scale / 22,
      edge: (lane.left * .55 - centre) / scale,
      gap: (lane.top - source.y) / scale,
      x: (dest.x + dest.width / 2 - centre) / scale,
      y: (dest.y + dest.height / 2 - source.y) / scale - 5.5,
    }
  })
  const start = blocks[0].getBoundingClientRect().top + scrollY
  const end = cells[0].getBoundingClientRect().top + scrollY
  const from = Math.max(0, start - innerHeight * .45)
  return { paths, from, range: Math.max(200, end - innerHeight * .61 - from) }
}

function ease(value: number) {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

let layout: ReturnType<typeof measure>
let frame = 0
let last = -1
function paint() {
  frame = 0
  const {paths, from, range} = layout
  const target = Math.min(1, Math.max(0, (scrollY - from) / range))
  if (last === target) return
  // Soften wheel steps and stop requesting frames once the blocks settle.
  const progress = last < 0 || Math.abs(target - last) < .001 ? target : last + (target - last) * .25
  if (progress !== target) requestPaint()
  last = progress
  glow.style.opacity = String(1 - progress)
  // Cross the divider first, then descend beside the labels and turn into the chip.
  paths.forEach(({block, cell, x, y, size, edge, gap}, i) => {
    const t = Math.min(1, Math.max(0, progress * 1.24 - .24 * i / (paths.length - 1)))
    const dx = edge * ease((t - .16) / .51) + (x - edge) * ease((t - .86) / .14)
    const dy = gap * ease(t / .61) - 52 * Math.sin(Math.PI * Math.min(1, t / .4))
      + (y - gap) * ease((t - .59) / .41)
    const width = 1 + (size - 1) * ease(t)
    const fade = ease((t - .96) / .04)
    block.setAttribute('transform', `translate(${dx} ${dy}) scale(${width} ${width * (1 - .6 * ease((t - .78) / .22))})`)
    block.style.opacity = String(1 - fade)
    cell.style.opacity = String(.65 + .35 * fade)
  })
}
function requestPaint() {
  if (!frame && !reduced.matches) frame = requestAnimationFrame(paint)
}
function resize() {
  cancelAnimationFrame(frame)
  frame = 0
  last = -1
  for (const block of blocks) {
    block.removeAttribute('transform')
    block.style.opacity = ''
  }
  for (const cell of cells) cell.style.opacity = ''
  glow.style.opacity = ''
  if (reduced.matches) {
    tracks.forEach(track => track.getAnimations().forEach(animation => animation.cancel()))
    return
  }
  layout = measure()
  paint()
}
const observer = new ResizeObserver(resize)
observer.observe(document.querySelector('.guide')!)
window.addEventListener('resize', resize)
window.addEventListener('scroll', requestPaint, { passive: true })
reduced.addEventListener('change', resize)
resize()
