// Renders the home page hero terrain (src/site/art/chunks.svg) from a pregenerated world.
//
// 1. In a Glowberry checkout, pregenerate seed 42 with a two-chunk margin so decoration completes:
//      GLOWBERRY_SEED=42 GLOWBERRY_LEVEL_TYPE=normal GLOWBERRY_EULA=true GLOWBERRY_WORLD=world \
//      GLOWBERRY_DATA_DIR=<checkout>/data/generated target/release/glowberry pregen -7 -4 3 6
// 2. node scripts/hero-terrain.mjs <world>/dimensions/minecraft/overworld/region
//
// Columns become isometric tops and side runs in chunks.svg. Tree blocks go to trees.json,
// one packed word per block with a visible face, and src/site/decor.ts draws them on the
// chunk the reader lifts, so every block on screen is real generation.
import fs from 'node:fs'
import {readChunk, blocks} from './anvil.mjs'
import {relativeMoves} from './svg-path.mjs'

const [regionDir] = process.argv.slice(2)
if (!regionDir) throw new Error('Usage: node scripts/hero-terrain.mjs <region directory>')
const file = new URL('../src/site/art/chunks.svg', import.meta.url)
const treesFile = new URL('../src/site/art/trees.json', import.meta.url)
const keys = Object.keys(JSON.parse(fs.readFileSync(new URL('../src/site/art/heap.json', import.meta.url), 'utf8')))
const chunks = keys.map(key => key.split(', ').map(Number))

const tree = /_log$|_wood$|_leaves$|mushroom_block$|mushroom_stem$/
// Vegetation and other decoration sit on the surface rather than form it.
const decoration = /_log$|_wood$|_leaves$|mushroom|grass$|fern$|flower|tulip|poppy|dandelion|orchid|allium|bluet|daisy|cornflower|lily|leaf_litter|petals|bush$|sugar_cane|vine|seagrass|kelp|sapling|azalea|roots$|snow$|cactus|pumpkin|melon|berry|dripleaf|moss_carpet|lichen/
const SEA = 63

const loaded = new Map()
function at(x, y, z) {
  const key = (x >> 4) + ',' + (z >> 4)
  if (!loaded.has(key)) {
    const chunk = readChunk(regionDir, x >> 4, z >> 4)
    if (!chunk) throw new Error(`Chunk ${key} is missing; pregenerate a larger square`)
    loaded.set(key, blocks(chunk))
  }
  return loaded.get(key)(x, y, z).replace('minecraft:', '')
}
const surfaces = new Map()
function surface(x, z) {
  const key = x + ',' + z
  if (!surfaces.has(key)) {
    let y = 319
    for (let name; y > -64 && ((name = at(x, y, z)) === 'air' || decoration.test(name)); y--);
    surfaces.set(key, y)
  }
  return surfaces.get(key)
}
const solid = (x, y, z) => y <= surface(x, z) || tree.test(at(x, y, z))

// Screen position of the upper corner of the top face of block (x, y, z) in chunk (cx, cz).
function corner(cx, cz, x, y, z) {
  return [810 + (cx - cz + 2) * 192 + 12 * (x - z), 916 + 96 * (cx + cz) - 10 * y + 6 * (x + z)]
}
const visible = ([x, y]) => x > -24 && x < 1224 && y > -120 && y < 645
const top = ([x, y]) => `M${x} ${y}l12 6-12 6-12-6Z`
const right = ([x, y], h) => `M${x} ${y + 12}l12 -6v${h}l-12 6Z`
const left = ([x, y], h) => `M${x} ${y + 12}l-12 -6v${h}l12 6Z`

const rows = []
const trees = {}
for (const [cx, cz] of chunks) {
  const words = []
  for (let d = 0; d <= 30; d++) {
    const faces = {f0: [], f1: [], f2: [], f3: []}
    for (let x = Math.max(0, d - 15); x <= Math.min(15, d); x++) {
      const z = d - x
      const gx = cx * 16 + x
      const gz = cz * 16 + z
      const h = surface(gx, gz)
      const p = corner(cx, cz, x, h, z)
      if (!visible(p)) continue
      const east = h - surface(gx + 1, gz)
      const south = h - surface(gx, gz + 1)
      if (east > 0) faces.f0.push(right(p, 10 * east))
      if (south > 0) faces.f1.push(left(p, 10 * south))
      faces[h <= SEA ? 'f2' : 'f3'].push(top(p))
      // Tree blocks above this column, keeping those with a face that can be seen.
      // Word layout, low bits first: 3 face bits (east, south, up), leaf, 6 bits of height
      // above the surface, 9 bits of y + 64, 4 bits of z, 4 bits of x.
      for (let y = h + 1; y < h + 64; y++) {
        const name = at(gx, y, gz)
        if (!tree.test(name)) continue
        const mask = Number(!solid(gx + 1, y, gz)) | Number(!solid(gx, y, gz + 1)) << 1 | Number(!solid(gx, y + 1, gz)) << 2
        if (!mask) continue
        const leaf = Number(/leaves|mushroom_block/.test(name))
        words.push((mask | leaf << 3 | (y - h) << 4 | (y + 64) << 10 | z << 19 | x << 23) >>> 0)
      }
    }
    const paths = Object.entries(faces).filter(([, d]) => d.length).map(([c, d]) => `<path class="${c}" d="${relativeMoves(d.join(''))}"/>`)
    if (paths.length) rows.push({order: cx * 16 + cz * 16 + d, cx, svg: `<g data-chunk="${cx}, ${cz}" data-d="${d}">${paths.join('')}</g>`})
  }
  if (words.length) trees[`${cx}, ${cz}`] = Buffer.from(new Uint32Array(words).buffer).toString('base64')
}
rows.sort((a, b) => a.order - b.order || a.cx - b.cx)

const old = fs.readFileSync(file, 'utf8')
const start = old.indexOf('<g data-chunk=')
const end = old.indexOf('<g pointer-events="none">')
if (start < 0 || end < 0) throw new Error('Unexpected chunks.svg layout')
fs.writeFileSync(file, old.slice(0, start) + rows.map(row => row.svg).join('') + '\n' + old.slice(end))
fs.writeFileSync(treesFile, JSON.stringify(trees, null, 1) + '\n')
console.log(`Wrote ${rows.length} rows and trees for ${Object.keys(trees).length} of ${chunks.length} chunks`)
