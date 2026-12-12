import { BufferGeometry, Color, Float32BufferAttribute } from 'three'
import type { Surface } from './region'

export const palette = [
  '#10121c', '#456586', '#779282', '#d8bd8f', '#dedede', '#997355',
  '#86848d', '#467455', '#ff8429', '#44434f', '#70553f', '#779282',
].map(c => new Color(c))
export const amber = new Color('#ffb957')

const row = 18
const plane = row * row
const directions = [1, row, -1, -row]
const solid = (id: number) => id !== 0 && id !== 11

/** A one-block border lets face and lighting tests see across chunk seams. */
function paddedVolume(chunk: Surface, voxels: NonNullable<Surface['voxels']>, world: Map<string, Surface>) {
  const { base, materials } = voxels
  const height = materials.length / 256
  const volume = new Uint8Array((height + 2) * plane)
  for (let y = 0; y < height; y++) {
    for (let z = 0; z < 16; z++) {
      const start = y * 256 + z * 16
      volume.set(materials.subarray(start, start + 16), (y + 1) * plane + (z + 1) * row + 1)
    }
  }
  function border(dx: number, dz: number, start: number, step: number, source: number, stride: number) {
    const next = world.get([chunk.x + dx, chunk.z + dz].join())
    if (!next) return
    for (let y = 0; y <= height; y++) {
      const neighbour = next.voxels
      const layer = neighbour ? (base + y - neighbour.base) * 256 : 0
      if (neighbour && (layer < 0 || layer >= neighbour.materials.length)) continue
      for (let column = 0; column < 16; column++) {
        const i = source + column * stride
        volume[(y + 1) * plane + start + column * step] = neighbour
          ? neighbour.materials[layer + i]
          : Number(base + y <= next.heights[i])
      }
    }
  }
  border(1, 0, row + 17, row, 0, 16)
  border(-1, 0, row, row, 15, 16)
  border(0, 1, 17 * row + 1, 1, 0, 1)
  border(0, -1, 1, 1, 240, 1)
  return volume
}

export function voxelGeometry(chunk: Surface, voxels: NonNullable<Surface['voxels']>, world: Map<string, Surface>, radius: number) {
  const volume = paddedVolume(chunk, voxels, world)
  const height = voxels.materials.length / 256
  const positions: number[] = [], colours: number[] = [], indices: number[] = []
  const originX = chunk.x * 16 - 8, originZ = chunk.z * 16 - 8
  const centre = chunk.x === 0 && chunk.z === 0
  let x = 0, z = 0

  function paint(colour: Color, light: number) {
    const n = colours.length / 3
    const r = colour.r * light, g = colour.g * light, b = colour.b * light
    for (let i = 0; i < 4; i++) colours.push(r, g, b)
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  function bottom(y: number, width: number, id: number, light: number) {
    positions.push(x,y,z, x+width,y,z, x+width,y,z+1, x,y,z+1)
    paint(palette[id], light)
  }

  const run = new Uint8Array(4), start = new Int16Array(4)
  for (let v = 0; v < 16; v++) {
    z = originZ + v
    for (let u = 0; u < 16; u++) {
      x = originX + u
      const column = (v + 1) * row + u + 1
      const distance = Math.hypot(x, z) / (radius * 16 + 8)
      const grain = 1 - ((Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & 15) / 100
      const daylight = grain * Math.max(.12, 1 - distance * .62)
      let openSky = true
      // The final air cell flushes side runs extending down to the slice floor.
      for (let h = height - 1; h >= -1; h--) {
        const at = (h + 1) * plane + column
        const id = volume[at], filled = solid(id)
        const y = voxels.base + h
        if (filled && !solid(volume[at + plane])) {
          let light = openSky ? daylight : daylight * .65
          for (const delta of directions) if (solid(volume[at + plane + delta])) light *= .83
          const highlight = centre && openSky && (id === 2 || id === 3 || id === 5 || id === 6)
          positions.push(x,y+1,z, x,y+1,z+1, x+1,y+1,z+1, x+1,y+1,z)
          paint(highlight ? amber : palette[id], id === 8 ? 1 : light)
        }
        if (filled) {
          openSky = false
          if (h > 0 && !solid(volume[at - plane])) bottom(y, 1, id, id === 8 ? .85 : daylight * .38)
        }
        for (let side = 0; side < 4; side++) {
          const exposed = filled && !solid(volume[at + directions[side]]) ? id : 0
          if (exposed === run[side]) continue
          if (run[side]) {
            const high = start[side], low = y + 1
            const x0 = side < 2 ? x + 1 : x, z0 = side === 1 || side === 2 ? z + 1 : z
            const x1 = side === 0 || side === 3 ? x + 1 : x, z1 = side < 2 ? z + 1 : z
            positions.push(x0,high,z0, x1,high,z1, x1,low,z1, x0,low,z0)
            paint(palette[run[side]], run[side] === 8 ? 1 : grain * (side % 2 ? .55 : .34))
          }
          run[side] = exposed
          start[side] = y + 1
        }
      }
    }
    // The clipped underside is usually solid stone. Join equal blocks across each row.
    for (let u = 0; u < 16;) {
      const at = plane + (v + 1) * row + u + 1
      const id = volume[at]
      let width = 1
      while (u + width < 16 && volume[at + width] === id) width++
      x = originX + u
      if (solid(id)) bottom(voxels.base, width, id, .34)
      u += width
    }
  }
  const result = new BufferGeometry()
  result.setAttribute('position', new Float32BufferAttribute(positions, 3))
  result.setAttribute('color', new Float32BufferAttribute(colours, 3))
  result.setIndex(indices)
  return result
}
