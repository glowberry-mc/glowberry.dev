// Decorations for a lifted hero chunk: firs, a canopy glow and glowberry specks.
// They sit on top faces that nothing drawn in front of them covers, and the layout is
// seeded by the chunk key, so a chunk grows the same grove every time it is lifted.

type Point = readonly [number, number]
type Face = {top: boolean; points: Point[]}
type Grove = {firs: {at: Point; scale: number}[]; specks: Point[]; glow: Point}

const NS = 'http://www.w3.org/2000/svg'
const groves = new Map<string, Grove>()

// The terrain art only uses absolute moves, relative lines and vertical lines.
function faces(row: SVGGElement): Face[] {
  const out: Face[] = []
  for (const path of row.querySelectorAll('path')) {
    const top = path.classList.contains('f2') || path.classList.contains('f3')
    let points: Point[] = []
    let x = 0
    let y = 0
    for (const [, command, args] of path.getAttribute('d')!.matchAll(/([MlvZ])([^MlvZ]*)/g)) {
      const n = args.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
      if (command === 'M') {
        [x, y] = n
        points = [[x, y]]
      } else if (command === 'l') {
        for (let i = 0; i < n.length; i += 2) points.push([x += n[i], y += n[i + 1]])
      } else if (command === 'v') {
        for (const dy of n) points.push([x, y += dy])
      } else out.push({top, points})
    }
  }
  return out
}

function inside([x, y]: Point, polygon: Point[]) {
  let hit = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

function seeded(key: string) {
  let h = 2166136261
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = h + 0x6d2b79f5 | 0
    let t = Math.imul(h ^ h >>> 15, 1 | h)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function plan(key: string, rows: SVGGElement[]): Grove {
  const all = rows.flatMap(faces)
  // A top diamond starts at its upper corner, so its centre is 6 units below.
  const open = all.flatMap((face, i): Point[] => {
    if (!face.top) return []
    const [x, y] = face.points[0]
    const centre: Point = [x, y + 6]
    return all.slice(i + 1).some(later => inside(centre, later.points)) ? [] : [centre]
  })
  const random = seeded(key)
  const pick = () => open[Math.floor(random() * open.length)]
  const firs: Grove['firs'] = []
  const count = 3 + Math.floor(random() * 3)
  for (let tries = 0; firs.length < count && tries < 60; tries++) {
    const at = pick()
    if (firs.every(fir => Math.hypot(fir.at[0] - at[0], 2 * (fir.at[1] - at[1])) > 72)) {
      firs.push({at, scale: .3 + random() * .42})
    }
  }
  firs.sort((a, b) => a.at[1] - b.at[1])
  const specks = Array.from({length: 9}, (): Point => {
    const [x, y] = pick()
    return [x + (random() - .5) * 20, y - 14 - random() * 70]
  })
  const glow: Point = firs.length
    ? [firs.reduce((sum, fir) => sum + fir.at[0], 0) / firs.length, Math.min(...firs.map(fir => fir.at[1])) - 30]
    : [0, 0]
  return {firs, specks, glow}
}

/** Builds the decoration layer for a chunk; `animate` grows it in once. */
export function decorate(key: string, rows: SVGGElement[], animate: boolean): SVGGElement {
  let grove = groves.get(key)
  if (!grove) groves.set(key, grove = plan(key, rows))
  const layer = document.createElementNS(NS, 'g')
  layer.classList.add('decor')
  layer.setAttribute('pointer-events', 'none')

  const glow = document.createElementNS(NS, 'circle')
  glow.setAttribute('fill', 'url(#canopy)')
  glow.setAttribute('cx', String(grove.glow[0]))
  glow.setAttribute('cy', String(grove.glow[1]))
  glow.setAttribute('r', '160')
  layer.append(glow)
  if (animate) glow.animate([{opacity: 0}, {opacity: 1}], {duration: 700, delay: 200, fill: 'backwards'})

  grove.firs.forEach(({at, scale}, i) => {
    const place = document.createElementNS(NS, 'g')
    place.setAttribute('transform', `translate(${at[0]} ${at[1]}) scale(${scale.toFixed(2)})`)
    const fir = document.createElementNS(NS, 'use')
    fir.setAttribute('href', '#fir')
    place.append(fir)
    layer.append(place)
    if (animate) {
      fir.style.transformOrigin = '0 0'
      fir.animate(
        [{transform: 'scale(0, .2)'}, {transform: 'scale(.9, 1.08)', offset: .65}, {transform: 'scale(1)'}],
        {duration: 640, delay: 260 + i * 110, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'backwards'},
      )
    }
  })

  const specks = document.createElementNS(NS, 'path')
  specks.setAttribute('fill', '#ffdf84')
  specks.setAttribute('d', grove.specks.map(([x, y]) => `M${x.toFixed(0)} ${y.toFixed(0)}h3v3h-3z`).join(''))
  layer.append(specks)
  if (animate) {
    specks.animate([{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}],
      {duration: 600, delay: 520 + grove.firs.length * 110, easing: 'ease-out', fill: 'backwards'})
  }
  return layer
}
