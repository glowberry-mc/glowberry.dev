import { readCaveTile, type CaveTile } from './caves'
import { loadWorld, saveWorld, withWorldLock } from './storage'
import { loadJar, openResources, storeBaked } from './resources'
import { serverRuntime } from './threads'
import { fromCentre, type Surface } from './region'
import type { Event, Request, Stats } from './server'

const worker = self as unknown as DedicatedWorkerGlobalScope
function post(event: Event) {
  const buffers = 'surface' in event ? [event.surface.heights.buffer, event.surface.materials.buffer] : []
  if ('surface' in event && event.surface.voxels) buffers.push(event.surface.voxels.materials.buffer)
  worker.postMessage(event, buffers)
}
const log = (message: string) => post({ type: 'log', message })
function fail(error: unknown) {
  post({ type: 'error', message: String(error) })
  worker.close()
}

function classify(name: string) {
  if (name === 'air' || name.endsWith('_air')) return 0
  if (name === 'lava') return 8
  if (name.includes('deepslate') || name === 'bedrock') return 9
  if (name === 'water' || name.includes('seagrass') || name.includes('kelp')) return 1
  if (name.endsWith('_log') || name.endsWith('_wood') || name === 'mushroom_stem') return 10
  if (name === 'short_grass' || name === 'tall_grass' || name.includes('fern') || name.endsWith('_carpet') ||
      name.endsWith('_bush') || name.endsWith('_flower') || name === 'poppy' || name === 'dandelion') return 11
  if (name.includes('grass') || name.includes('moss')) return 2
  if (name.includes('sand')) return 3
  if (name.includes('snow') || name.includes('ice')) return 4
  if (name.includes('dirt') || name.includes('terracotta')) return 5
  if (name.endsWith('_leaves') || name === 'vine') return 7
  return 6
}

type Runtime = Awaited<ReturnType<typeof serverRuntime>>
type Resources = Partial<ReturnType<typeof openResources>>

// Loads the server data and returns the runtime that holds it. A rejected baked image needs a new runtime.
async function initialise(runtime: Runtime, resources: Resources, properties: string, seed: bigint) {
  const cached = await resources.baked
  if (cached) {
    try {
      runtime.initialise(cached, seed, true)
      log('Loaded baked server data from this browser.')
      return runtime
    } catch {
      // A rejected image can leave a partially initialised WASM instance.
      runtime = await serverRuntime()
      runtime.configure(properties)
    }
  }
  log('Preparing server data from the Minecraft JAR.')
  runtime.initialise(await resources.jar ?? await loadJar(), seed, false)
  void storeBaked(runtime.takeBaked())
  return runtime
}

async function start({ properties }: Extract<Request, {type:'start'}>) {
  // Load the data while the server module compiles.
  let resources: Resources = openResources()
  let runtime = await serverRuntime()
  const {name, radius, seed: configured, flat: requestedFlat} = runtime.configure(properties)
  await withWorldLock(name, async () => {
    const initialSeed = configured === null ? crypto.getRandomValues(new BigInt64Array(1))[0] : BigInt(configured)
    const saved = await loadWorld(name, initialSeed)
    const seed = saved?.seed ?? initialSeed
    runtime = await initialise(runtime, resources, properties, seed)
    // This callback never returns, and a settled promise keeps its value. Drop both,
    // or the 27 MB JAR stays in memory until the server stops.
    resources = {}
    await runWorld(runtime, name, radius, configured, requestedFlat, saved, seed)
    // The owner terminates this worker on stop, error or restart.
    await new Promise<never>(() => {})
  })
}

async function runWorld(runtime: Runtime, name: string,
  radius: number, configured: string | null, requestedFlat: boolean,
  saved: Awaited<ReturnType<typeof loadWorld>>, seed: bigint) {
  const { server, output } = runtime
  if (saved) {
    runtime.restore(saved.bytes)
    log('Restoring “' + name + '” with seed ' + seed + '.')
    if (configured !== null && BigInt(configured) !== seed) {
      log('To use seed ' + configured + ', choose an unused level-name in server.properties and restart.')
    }
  } else log('Content ready. Generating the Overworld.')
  const flat = Boolean(server.is_flat())
  post({type: 'region', name, configured, flat, requestedFlat, region: {seed, radius}})
  if (flat !== requestedFlat) log('This save uses ' + (flat ? 'flat' : 'normal') + ' terrain. Choose a new level-name to change level-type.')
  const storedRadius = saved?.radius ?? -1
  if (!flat && storedRadius < radius) {
    const count = 'startPool' in runtime ? await runtime.startPool() : 0
    log(count ? `Generating terrain on ${count} workers.` : 'Generating terrain on the server worker.')
  }
  const palette = new Uint8Array(65536).fill(255)
  const chunks = [...fromCentre(radius)]
  const base = flat ? -64 : radius > 3 ? 16 : 40
  function sample(index: number, ptr: number): Surface {
    const { x, z } = chunks[index]
    // Copy before the next export reuses the surface buffer or grows memory.
    const data = new Uint16Array(server.memory.buffer, ptr, 512).slice()
    const heights = new Int16Array(256)
    const materials = new Uint8Array(256)
    for (let i = 0; i < 256; i++) {
      heights[i] = data[i * 2]
      materials[i] = materialForState(data[i * 2 + 1])
    }
    const top = Math.max(base, ...heights)
    const start = server.voxels(x, z, base, top)
    if (!start) throw new Error('Missing resident chunk')
    const states = new Uint16Array(server.memory.buffer, start, (top - base + 1) * 256)
    const copy = states.slice()
    const volume = new Uint8Array(copy.length)
    for (let i = 0; i < volume.length; i++) volume[i] = materialForState(copy[i])
    return { x, z, heights, materials, voxels: {base, materials: volume} }
  }

  function materialForState(id: number) {
    if (palette[id] === 255) palette[id] = classify(output(server.block_name(id)).replace(/^minecraft:/, ''))
    return palette[id]
  }
  let loaded = 0
  let highest = 0
  let activeDepth = 320
  function section(depth: number) {
    activeDepth = depth
    const tiles: CaveTile[] = []
    const ceiling = Math.min(depth, highest)
    for (const { x, z } of chunks) {
      function read(face: CaveTile['face'], y: number) {
        const tile = readCaveTile(server, {x, z, face, y}, materialForState)
        if (tile) tiles.push(tile)
      }
      if (depth < 320) read('horizontal', depth)
      const base = depth === 320 ? 16 : Math.max(-64, depth - 40)
      for (let y = Math.floor(base / 16) * 16; y <= ceiling && y < 320; y += 16) {
        if (z === -radius) read('north', y)
        if (z === radius) read('south', y)
        if (x === -radius) read('west', y)
        if (x === radius) read('east', y)
      }
    }
    worker.postMessage({type: 'section', tiles, depth} satisfies Event, tiles.map(t => t.materials.buffer))
  }
  let generationStart: number | undefined
  let generated = 0
  function loadChunk() {
    const index = loaded++
    const {x,z} = chunks[index]
    const restored = Math.max(Math.abs(x), Math.abs(z)) <= storedRadius
    const began = performance.now()
    const ptr = index < 25 ? server.generate(x, z) : server.expand(x, z)
    const generationMs = performance.now() - began
    const surface = sample(index, ptr)
    highest = Math.max(highest, ...surface.heights)
    // Measure delivered chunks across the whole generation pass, including tick breaks.
    let chunksPerSecond = null
    if (!restored) {
      generationStart ??= began
      generated++
      const duration = performance.now() - generationStart
      if (duration > 0) chunksPerSecond = generated * 1000 / duration
    }
    post({ type: 'chunk', chunksPerSecond, heapUsed: server.heap_used(), heapPeak: server.heap_peak(), restored, surface, generationMs, memoryBytes: server.memory.buffer.byteLength })
  }
  while (loaded < 25) loadChunk()
  server.start_game()
  log('Demo joined the Overworld. Type help for server commands.')
  // Serialise writes so an older autosave can never replace the final snapshot.
  let saving: Promise<void> = Promise.resolve()
  let pending = false
  let closing = false
  function checkpoint(final = false) {
    if (closing || (!final && (pending || loaded < chunks.length))) return
    if (final) {
      closing = true
      worker.clearTimeout(timer)
    }
    pending = true
    saving = saving.then(async () => {
      const completeRadius = Math.floor((Math.sqrt(loaded) - 1) / 2)
      await saveWorld(name, seed, Math.max(storedRadius, completeRadius), runtime.save())
      if (final) post({type: 'saved'})
    }).catch(error => {
      if (final) post({type: 'saved', error: String(error)})
      else log('Autosave failed. ' + String(error))
    }).finally(() => { pending = false })
  }
  let commandSave = 0
  let timer: number | undefined
  let deadline = performance.now()
  let revision = -1
  let nextScan = 0
  let tickCount = 0
  let busy = 0
  let samples = 0
  let lastReport = deadline
  let tps = 0
  function report() {
    const mspt = samples ? busy / samples : 0
    busy = samples = 0
    const now = performance.now()
    if (now - lastReport >= 1000) {
      tps = tickCount * 1000 / (now - lastReport)
      lastReport = now
      tickCount = 0
    }
    const stats: Stats = JSON.parse(output(server.stats()))
    post({ type: 'stats', stats, heapUsed: server.heap_used(), heapPeak: server.heap_peak(), mspt, tps })
    // Check for surface changes once per second or after a command.
    if (revision !== stats.revision && stats.ticks >= nextScan) {
      nextScan = stats.ticks + 20
      revision = stats.revision
      for (const [index, {x,z}] of chunks.entries()) {
        if (index >= loaded) break
        if (!server.take_change(x,z)) continue
        const surface = sample(index, server.surface(x,z))
        highest = Math.max(highest, ...surface.heights)
        post({ type: 'surface', surface })
      }
      if (activeDepth !== 320) section(activeDepth)
    }
  }
  function tick() {
    const began = performance.now()
    server.step()
    busy += performance.now() - began
    tickCount++
    if (++samples >= 5) report()
  }
  function startClock() {
    lastReport = performance.now()
    deadline = lastReport + 50
    tickCount = busy = samples = tps = 0
    timer = worker.setTimeout(advance, 50)
  }
  function advance() {
    try {
      tick()
      // Drop missed deadlines instead of racing through ticks after a suspended tab.
      deadline = Math.max(deadline + 50, performance.now())
      timer = worker.setTimeout(advance, deadline - performance.now())
    } catch (error) { fail(error) }
  }
  worker.onmessage = ({ data }: MessageEvent<Request>) => {
    if (data.type === 'depth' && !closing) return section(data.depth)
    if (data.type === 'checkpoint') return checkpoint(data.final)
    if (closing || data.type !== 'command') return
    try {
      const response = runtime.command(data.command)
      for (const line of response.split('\n')) if (line) log(line)
      worker.clearTimeout(commandSave)
      commandSave = worker.setTimeout(() => checkpoint(), 1000)
      nextScan = 0
      report()
    } catch (error) { fail(error) }
  }
  report()
  startClock()
  // Let timers and console commands run between expensive generation calls.
  // A normal message lets due ticks run too. scheduler.yield() can take
  // priority over timers, and nested setTimeout calls add a 4 ms delay.
  const {port1, port2} = new MessageChannel()
  while (!closing && loaded < chunks.length) {
    const until = performance.now() + 12
    do { loadChunk() } while (loaded < chunks.length && performance.now() < until)
    await new Promise<void>(resolve => {
      port1.onmessage = () => resolve()
      port2.postMessage(null)
    })
  }
  port1.close()
  port2.close()
  server.terrain_workers?.(0)
  if (closing) return
  const restored = (Math.min(radius, storedRadius) * 2 + 1) ** 2
  if (saved) log('Loaded ' + restored + ' chunks from local storage.')
  section(320)
  if (!saved || storedRadius < radius) checkpoint()
  worker.setInterval(() => checkpoint(), 30000)
}

worker.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'start') start(data).catch(fail)
}
