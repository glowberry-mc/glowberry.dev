import { eye, halfWidth } from './grid'
import {
  BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial,
  OrthographicCamera, Scene, Vector3, WebGLRenderer, Points, PointsMaterial,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { CaveTile, MobStats } from './caves'
import type { Stats } from './server'
import type { Surface } from './region'
import { amber, palette, voxelGeometry } from './voxel'

const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const

const faces = ['east', 'south', 'west', 'north'] as const
type Layers = Map<string, Map<string, Uint8Array>>
function offset(depth: number) { return depth === 320 ? 0 : 72 - depth }

function heightmapGeometry(chunk: Surface, world: Map<string, Surface>, radius: number, layers: Layers, depth: number) {
  const positions: number[] = []
  const colours: number[] = []
  const indices: number[] = []
  const baseX = chunk.x * 16 - 8
  const baseZ = chunk.z * 16 - 8
  const tiles = layers.get([chunk.x, chunk.z].join())
  const slice = tiles?.get('horizontal' + depth)
  const base = depth === 320 ? (radius > 3 ? 16 : 40) : Math.max(-64, depth - 32)
  const shift = offset(depth)
  const centre = !slice && chunk.x === 0 && chunk.z === 0
  const neighbours = directions.map(([dx, dz]) => world.get([chunk.x + dx, chunk.z + dz].join()))
  const shade = new Color(), topColour = new Color()
  function quad(points: number[], factor: number) {
    const n = positions.length / 3
    positions.push(...points)
    for (let i = 0; i < 4; i++) colours.push(shade.r * factor, shade.g * factor, shade.b * factor)
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  for (let i = 0; i < 256; i++) {
    const u = i % 16, v = i >> 4
    const x = baseX + u, z = baseZ + v
    const top = Math.max(base, Math.min(depth, chunk.heights[i]))
    const y = top + shift
    const id = slice && top === depth ? slice[i] : chunk.materials[i]
    const distance = Math.hypot(x, z) / (radius * 16 + 8)
    const variation = ((Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & 15) / 100
    shade.copy(centre ? amber : palette[id])
    shade.multiplyScalar((1 - variation) * Math.max(0.12, 1 - distance * .62))
    topColour.copy(shade)
    let ambient = 1
    for (const [side, [dx, dz]] of directions.entries()) {
      const a = u + dx, b = v + dz
      const next = a < 0 || a >= 16 || b < 0 || b >= 16 ? neighbours[side] : chunk
      const low = next ? Math.max(base, Math.min(depth, next.heights[(b & 15) * 16 + (a & 15)])) + shift : base + shift - 1
      if (low > y) ambient *= .83
      if (low >= y) continue
      const x0 = x + (dx + dz + 1) / 2, z0 = z + (dz - dx + 1) / 2
      const x1 = x0 - dz, z1 = z0 + dx
      if (!next && tiles) {
        // Merge vertical runs of the same material on the four outer walls.
        const face = faces[side]
        const column = dx ? v : u
        let high = y
        let previous = -1
        for (let row = top; row >= base - 1; row--) {
          const tile = tiles.get(face + (row - (row & 15)))
          const current = row < base ? -1 : tile?.[(row & 15) * 16 + column] ?? 6
          if (previous === current) continue
          if (previous !== -1) {
            const bottom = row + shift
            shade.copy(palette[previous])
            quad([x0,high,z0, x1,high,z1, x1,bottom,z1, x0,bottom,z0],
              previous === 8 ? 1 : (dx ? .32 : .54) * (1 - variation))
            high = bottom
          }
          previous = current
        }
        shade.copy(topColour)
      } else {
        quad([x0,y,z0, x1,y,z1, x1,low,z1, x0,low,z0], dx ? .22 : .46)
      }
    }
    quad([x,y,z, x,y,z+1, x+1,y,z+1, x+1,y,z], ambient)
  }
  const result = new BufferGeometry()
  result.setAttribute('position', new Float32BufferAttribute(positions, 3))
  result.setAttribute('color', new Float32BufferAttribute(colours, 3))
  result.setIndex(indices)
  return result
}

export function createView(canvas: HTMLCanvasElement, radius: number, onOrbit?: () => void, flat = false) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 1200)
  camera.position.set(eye.x, 65 + eye.y, eye.z)
  const controls = new OrbitControls(camera, canvas)
  controls.target.set(0, 65, 0)
  controls.maxPolarAngle = Math.PI * .46
  controls.minZoom = .65
  controls.maxZoom = 8
  controls.update()
  controls.saveState()
  const world = new Map<string, Surface>()
  const dirty = new Set<string>()
  const layers: Layers = new Map()
  let depth = 320
  const meshes = new Map<string, Mesh>()
  const material = new MeshBasicMaterial({ vertexColors: true })
  const markers = new BufferGeometry()
  const dots = new PointsMaterial({ vertexColors: true, size: 6, sizeAttenuation: false, depthTest: false, depthWrite: false })
  const mobs = new Points(markers, dots)
  markers.setDrawRange(0, 0)
  mobs.frustumCulled = false
  mobs.renderOrder = 1
  scene.add(mobs)
  const label = canvas.parentElement?.querySelector<HTMLElement>('#mob')
  const friendly = new Color('#ffcd76'), hostile = new Color('#ff7966')
  let visible: { mob: MobStats; position: Vector3 }[] = []
  let following: string | undefined
  let pointer: {x:number; y:number} | undefined
  function project(position: Vector3) {
    const p = position.clone().project(camera)
    return { x: (1 + p.x) * canvas.clientWidth / 2, y: (1 - p.y) * canvas.clientHeight / 2 }
  }
  function nearest() {
    if (!pointer) return
    let hit, distance = 11
    for (const marker of visible) {
      const p = project(marker.position)
      const d = Math.hypot(p.x - pointer.x, p.y - pointer.y)
      if (d < distance) { hit = marker; distance = d }
    }
    return hit
  }
  function inspect() {
    if (!label) return
    const hovered = nearest()
    canvas.style.cursor = hovered ? 'pointer' : ''
    const marker = hovered ?? visible.find(({mob}) => mob[4] === following)
    label.hidden = !marker
    if (!marker) return
    const [id,x,y,z,uuid,hp,max] = marker.mob
    const p = project(marker.position)
    const name = id.replace('minecraft:', '').replaceAll('_', ' ')
    label.querySelector('strong')!.textContent = name[0].toUpperCase() + name.slice(1)
    label.querySelector('i')!.textContent = Math.ceil(hp) + '/' + Math.ceil(max) + ' HP'
    label.querySelector('small')!.textContent = (following === uuid ? 'Following · ' : '') + [x,y,z].map(Math.floor).join(', ')
    label.style.left = Math.max(0, Math.min(canvas.clientWidth - label.offsetWidth, p.x + 10)) + 'px'
    label.style.top = Math.max(0, Math.min(canvas.clientHeight - label.offsetHeight, p.y - label.offsetHeight - 8)) + 'px'
  }
  const events = new AbortController()
  const options = { signal: events.signal }
  let down: [number,number] | undefined
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY] }, options)
  canvas.addEventListener('pointermove', e => {
    pointer = e.buttons ? undefined : {x:e.offsetX, y:e.offsetY}
    inspect()
  }, options)
  canvas.addEventListener('pointerleave', () => { pointer = undefined; inspect() }, options)
  canvas.addEventListener('click', e => {
    if (down && Math.hypot(down[0]-e.clientX,down[1]-e.clientY) > 5) return
    pointer = {x:e.offsetX, y:e.offsetY}
    const id = nearest()?.mob[4]
    following = following === id ? undefined : id
    pointer = undefined
    inspect()
  }, options)
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { following = undefined; pointer = undefined; inspect() }
  }, options)
  let lastPoints: number[] = []
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const rising = new Map<Mesh, number>()
  let frame = 0
  function refreshDirty(deadline: number) {
    for (const key of dirty) {
      dirty.delete(key)
      refresh(key)
      if (performance.now() >= deadline) break
    }
  }
  function redraw() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0
      refreshDirty(performance.now() + 7)
      const now = performance.now()
      for (const [mesh, start] of rising) {
        const remaining = motion.matches ? 0 : Math.max(0, 1 - (now - start) / 280)
        mesh.position.y = -14 * remaining ** 3
        if (!remaining) rising.delete(mesh)
      }
      if (rising.size || dirty.size) redraw()
      renderer.render(scene, camera)
      inspect()
    })
  }
  if (onOrbit) controls.addEventListener('start', onOrbit)
  controls.addEventListener('change', redraw)
  const observer = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    renderer.setSize(width, height, false)
    const half = halfWidth(radius, width / height)
    camera.left = -half
    camera.right = half
    camera.top = half * height / width
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    redraw()
  })
  observer.observe(canvas)

  function refresh(key: string) {
    const surface = world.get(key)
    if (!surface) return
    const geo = depth === 320 && surface.voxels
      ? voxelGeometry(surface, surface.voxels, world, radius)
      : heightmapGeometry(surface, world, radius, layers, depth)
    if (flat && depth === 320) geo.translate(0, 125, 0)
    const mesh = meshes.get(key)
    if (mesh) {
      mesh.geometry.dispose()
      mesh.geometry = geo
    } else {
      const addition = new Mesh(geo, material)
      if (!motion.matches) rising.set(addition, performance.now())
      scene.add(addition)
      meshes.set(key, addition)
    }
  }
  return {
    section(y: number, tiles: CaveTile[]) {
      const changedDepth = depth !== y
      const affected = new Set(layers.keys())
      depth = y
      canvas.dataset.depth = String(y)
      layers.clear()
      for (const tile of tiles) {
        const key = [tile.x, tile.z].join()
        affected.add(key)
        if (!layers.has(key)) layers.set(key, new Map())
        layers.get(key)!.set(tile.face + tile.y, tile.materials)
      }
      for (const key of changedDepth ? world.keys() : affected) {
        if (changedDepth || y !== 320 || !world.get(key)?.voxels) dirty.add(key)
      }
      redraw()
    },
    add(surface: Surface) {
      const { x, z } = surface
      world.set([x,z].join(), surface)
      dirty.add([x,z].join())
      for (const [dx,dz] of directions) {
        const neighbour = [x+dx,z+dz].join()
        if (world.has(neighbour)) dirty.add(neighbour)
      }
      redraw()
    },
    observe(stats: Stats) {
      const colour = new Color().setRGB(
        1 - stats.darken * .064 - stats.rain * .11,
        1 - stats.darken * .057 - stats.rain * .09,
        1 - stats.darken * .025 - stats.rain * .05,
      )
      if (!material.color.equals(colour)) {
        material.color.copy(colour)
        redraw()
      }
      const positions: number[] = []
      const colours: number[] = []
      visible = []
      for (const mob of stats.mobs) {
        const [, x, y, z, uuid, , , monster] = mob
        const chunk = world.get([Math.floor(x / 16), Math.floor(z / 16)].join())
        if (!chunk) continue
        const top = chunk.heights[(Math.floor(z) & 15) * 16 + (Math.floor(x) & 15)]
        // Project animals under the canopy onto the map, keeping cave mobs hidden.
        const canopy = chunk.materials[(Math.floor(z) & 15) * 16 + (Math.floor(x) & 15)] === 7
        const surface = depth === 320
        if (surface ? y < top - (canopy ? 12 : 1) : y > depth + 1 || y < depth - 12) continue
        const height = (surface ? Math.max(top, y) + (flat ? 125 : 0) : Math.min(top, depth) + offset(depth)) + 1.4
        const position = new Vector3(x - 8, height, z - 8)
        visible.push({ mob, position })
        positions.push(position.x, height, position.z)
        const c = monster ? hostile : friendly
        colours.push(c.r,c.g,c.b)
        if (uuid === following) {
          camera.position.add(position.clone().sub(controls.target))
          controls.target.copy(position)
          controls.update()
        }
      }
      if (following && !visible.some(({mob}) => mob[4] === following)) following = undefined
      inspect()
      const values = positions.concat(colours)
      if (values.length === lastPoints.length && values.every((n,i) => n === lastPoints[i])) return
      lastPoints = values
      const attr = markers.getAttribute('position')
      if (!attr || attr.count < positions.length / 3) {
        markers.dispose()
        markers.setAttribute('color', new Float32BufferAttribute(new Float32Array(Math.max(768, positions.length)), 3))
        markers.setAttribute('position', new Float32BufferAttribute(new Float32Array(Math.max(768, positions.length)), 3))
      }
      const points = markers.getAttribute('position')
      const rgb = markers.getAttribute('color')
      rgb.array.set(colours)
      rgb.needsUpdate = true
      points.array.set(positions)
      points.needsUpdate = true
      markers.setDrawRange(0, positions.length / 3)
      redraw()
    },
    reset() { following = undefined; controls.reset(); inspect() },
    snapshot() {
      refreshDirty(Infinity)
      renderer.render(scene, camera)
      return canvas.toDataURL("image/png")
    },
    dispose() {
      markers.dispose()
      events.abort()
      if (label) label.hidden = true
      dots.dispose()
      observer.disconnect()
      controls.removeEventListener('change', redraw)
      if (onOrbit) controls.removeEventListener('start', onOrbit)
      rising.clear()
      controls.dispose()
      cancelAnimationFrame(frame)
      for (const mesh of meshes.values()) mesh.geometry.dispose()
      material.dispose()
      renderer.dispose()
      meshes.clear()
      world.clear()
      scene.clear()
    },
  }
}
