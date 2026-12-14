// Real trees for a lifted hero chunk. scripts/hero-terrain.mjs packs every tree block with
// a visible face from a pregenerated seed 42 world into trees.json; this draws one chunk's
// blocks into its lifted copy, in the same diagonal rows as the terrain so depth holds.
import trees from './art/trees.json'

const packed: Partial<Record<string, string>> = trees
const NS = 'http://www.w3.org/2000/svg'

type Block = {x: number; y: number; z: number; level: number; leaf: boolean; faces: number}

function unpack(key: string): Block[] {
  const data = packed[key]
  if (!data) return []
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  return Array.from(new Uint32Array(bytes.buffer), word => ({
    faces: word & 7,
    leaf: Boolean(word >> 3 & 1),
    level: word >> 4 & 63,
    y: (word >> 10 & 511) - 64,
    z: word >> 19 & 15,
    x: word >> 23 & 15,
  }))
}

/**
 * Adds the chunk's trees to its lifted copy and returns the new groups. Rows are the copied
 * `g[data-d]` diagonals; each block lands in its own diagonal, grouped by height so the
 * trees can grow from the ground up.
 */
export function plant(key: string, rows: SVGGElement[], animate: boolean): SVGGElement[] {
  const [cx, cz] = key.split(',').map(Number)
  const byRow = new Map(rows.map(row => [Number(row.dataset.d), row]))
  const groups = new Map<string, {row: SVGGElement; level: number; paths: Map<string, string>}>()
  for (const block of unpack(key)) {
    const row = byRow.get(block.x + block.z)
    if (!row) continue
    const sx = 810 + (cx - cz + 2) * 192 + 12 * (block.x - block.z)
    const sy = 916 + 96 * (cx + cz) - 10 * block.y + 6 * (block.x + block.z)
    const id = block.x + block.z + ':' + block.level
    let group = groups.get(id)
    if (!group) groups.set(id, group = {row, level: block.level, paths: new Map()})
    const kind = block.leaf ? 'canopy' : 'trunk'
    const add = (face: string, d: string) => {
      const name = kind + ' ' + face
      group.paths.set(name, (group.paths.get(name) ?? '') + d)
    }
    if (block.faces & 1) add('r', `M${sx} ${sy + 12}l12 -6v10l-12 6Z`)
    if (block.faces & 2) add('l', `M${sx} ${sy + 12}l-12 -6v10l12 6Z`)
    if (block.faces & 4) add('t', `M${sx} ${sy}l12 6-12 6-12-6Z`)
  }
  const out: SVGGElement[] = []
  for (const {row, level, paths} of [...groups.values()].sort((a, b) => a.level - b.level)) {
    const g = document.createElementNS(NS, 'g')
    g.classList.add('tree')
    for (const [name, d] of paths) {
      const path = document.createElementNS(NS, 'path')
      path.setAttribute('class', name)
      path.setAttribute('d', d)
      g.append(path)
    }
    row.append(g)
    out.push(g)
    if (animate) {
      g.animate([{opacity: 0, transform: 'translateY(8px)'}, {opacity: 1, transform: 'none'}],
        {duration: 320, delay: 300 + level * 55, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards'})
    }
  }
  return out
}
